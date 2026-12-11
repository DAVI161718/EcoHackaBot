"""Pruebas unitarias para optimización ABC×VED, SS/ROP/EOQ, sobrestock, impacto y What-If."""
from __future__ import annotations

from datetime import date

from app.services.forecasting import run_forecast_and_backtest
from app.services.optimizer import (
    assign_abc_classes,
    evaluate_movement_impact,
    normalize_ved,
    optimize_material,
)


def test_abc_and_ved_normalization():
    assert normalize_ved("Alta") == "Vital"
    assert normalize_ved("Vital") == "Vital"
    assert normalize_ved("Media") == "Esencial"
    assert normalize_ved("Baja") == "Deseable"

    abc = assign_abc_classes(
        [
            {"material_id": "SKU-1", "monthly_demand": 5, "unit_cost": 20_000_000},
            {"material_id": "SKU-2", "monthly_demand": 2, "unit_cost": 4_000_000},
            {"material_id": "SKU-3", "monthly_demand": 1, "unit_cost": 100_000},
        ]
    )
    assert abc["SKU-1"] == "A"
    assert abc["SKU-3"] in ("B", "C")


def test_critical_vital_material_and_what_if_delay():
    fc = run_forecast_and_backtest([2, 0, 2, 1, 2, 1, 2, 0, 2, 1, 2, 1])
    mat = {
        "material_id": "VAL-CR-408",
        "stock_actual": 3,
        "lead_time_dias": 35,
        "costo_unitario": 14_200_000,
        "criticidad": "Vital",
        "area_operativa": "Unidad Cracking",
    }
    res_nom = optimize_material(mat, fc, abc_class="A", today=date(2026, 12, 11))
    assert res_nom.status == "critical"
    assert res_nom.safety_stock >= 1
    assert res_nom.rop > res_nom.safety_stock
    assert res_nom.order_qty >= 1
    assert res_nom.risk_index >= 50

    res_delay = optimize_material(
        mat, fc, abc_class="A", today=date(2026, 12, 11), delay_days=20
    )
    assert res_delay.rop >= res_nom.rop
    assert res_delay.safety_stock >= res_nom.safety_stock


def test_overstock_detection_and_capital():
    # Serie con ceros en los últimos 8 meses
    fc = run_forecast_and_backtest([1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    mat = {
        "material_id": "FIL-HY-112",
        "stock_actual": 140,
        "lead_time_dias": 10,
        "costo_unitario": 600_000,
        "criticidad": "Deseable",
        "area_operativa": "Lubricación",
    }
    res = optimize_material(mat, fc, abc_class="C", today=date(2026, 12, 11))
    assert res.status == "overstock"
    assert res.order_qty == 0
    assert res.excess_units > 0
    assert res.immobilized_capital > 0


def test_evaluate_movement_impact_before_checkout():
    mat = {
        "material_id": "VAL-CR-408",
        "stock_actual": 5,
        "safety_stock": 4,
        "rop": 6,
        "lead_time_dias": 35,
        "daily_demand": 0.1,
        "eoq": 4,
        "ved_class": "Vital",
        "ubicacion": "PAS-C · FIL-04 · EST-02",
    }
    impact_out = evaluate_movement_impact(mat, mode="out", qty=2)
    assert impact_out.stock_after == 3
    assert impact_out.breaches_safety is True
    assert impact_out.severity == "danger"
    assert impact_out.will_trigger_order is True
    assert impact_out.recommended_order_qty >= 4

    impact_in = evaluate_movement_impact(mat, mode="in", qty=3)
    assert impact_in.stock_after == 8
    assert impact_in.severity == "ok"


def test_discrete_compound_quantile_and_insurance_spare():
    from app.services.optimizer import discrete_compound_quantile

    q_poisson = discrete_compound_quantile(mean=2.0, variance=2.0, target_service_level=0.95)
    q_nb = discrete_compound_quantile(mean=2.0, variance=10.0, target_service_level=0.95)
    assert q_poisson >= 4
    assert q_nb > q_poisson

    fc_obs = run_forecast_and_backtest([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    mat_vital_obs = {
        "material_id": "ECP-INS-OBS",
        "stock_actual": 0,
        "stock_transito": 0,
        "lead_time_dias": 60,
        "costo_unitario": 5_000_000,
        "criticidad": "Vital",
        "area_operativa": "Torre Principal",
    }
    res = optimize_material(mat_vital_obs, fc_obs, abc_class="A", today=date(2026, 12, 11))
    assert res.rop == 1
    assert res.safety_stock == 1
    assert res.status == "critical"


def test_in_transit_hidden_stockout_and_knapsack_budget():
    from app.services.optimizer import apply_knapsack_budget

    fc_lumpy = run_forecast_and_backtest([0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0])
    mat_hidden = {
        "material_id": "ECP-TUR-1004",
        "stock_actual": 1,
        "stock_transito": 0,
        "lead_time_dias": 110,
        "costo_unitario": 11_400,
        "costo_parada_dia": 165_000,
        "criticidad": "Vital",
        "area_operativa": "K-301 Compresor Gas",
    }
    res_hidden = optimize_material(
        mat_hidden, fc_lumpy, abc_class="A", today=date(2026, 12, 11), currency="USD"
    )
    assert res_hidden.static_erp_vulnerability == "QUIEBRE_OCULTO"
    assert res_hidden.rop > res_hidden.static_erp_rop
    assert res_hidden.expected_downtime_risk_avoided > 0

    mat_with_transit = {**mat_hidden, "stock_actual": 0, "stock_transito": 5}
    res_transit = optimize_material(
        mat_with_transit, fc_lumpy, abc_class="A", today=date(2026, 12, 11), currency="USD"
    )
    assert res_transit.net_position == 5

    knapsack_items = [
        {
            "material_id": "SKU-VITAL",
            "ved_class": "Vital",
            "sim_status": "critical",
            "sim_order_qty": 2,
            "sim_order_cost": 10000.0,
            "unit_cost": 5000.0,
            "sim_risk_index": 95,
            "expected_downtime_risk_avoided": 80000.0,
            "risk_per_dollar_ratio": 8.0,
        },
        {
            "material_id": "SKU-DES",
            "ved_class": "Deseable",
            "sim_status": "warning",
            "sim_order_qty": 4,
            "sim_order_cost": 8000.0,
            "unit_cost": 2000.0,
            "sim_risk_index": 30,
            "expected_downtime_risk_avoided": 4000.0,
            "risk_per_dollar_ratio": 0.5,
        },
    ]
    budgeted, meta = apply_knapsack_budget(knapsack_items, budget_cap=12000.0)
    by_id = {x["material_id"]: x for x in budgeted}
    assert by_id["SKU-VITAL"]["budget_approved_qty"] == 2
    assert by_id["SKU-DES"]["budget_approved_qty"] == 1
    assert by_id["SKU-DES"]["budget_cut"] is True
    assert meta["approved_total"] == 12000.0
