"""Motor de optimización de inventarios ABC-XYZ × VED, cuantiles discretos, benchmark ERP y Knapsack MRO."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
import math
from typing import Any, Literal

from app.services.forecasting import ForecastResult


def inverse_normal_cdf(p: float) -> float:
    """Aproximación racional de Acklam para Phi^-1(p), precisión < 1.15e-9 sin scipy."""
    prob = min(0.9999, max(0.0001, float(p)))
    a = (
        -3.969683028665376e1,
        2.209460984245205e2,
        -2.759285104469687e2,
        1.38357751867269e2,
        -3.066479806614716e1,
        2.506628277459239,
    )
    b = (
        -5.447609879822406e1,
        1.615858368580409e2,
        -1.556989798598866e2,
        6.680131188771972e1,
        -1.328068155288572e1,
    )
    c = (
        -7.784894002430293e-3,
        -3.223964580411365e-1,
        -2.400758277161838,
        -2.549732539343734,
        4.374664141464968,
        2.938163982698783,
    )
    d = (
        7.784695709041462e-3,
        3.224671290700398e-1,
        2.445134137142996,
        3.754408661907416,
    )
    p_low = 0.02425
    p_high = 1.0 - p_low
    if prob < p_low:
        q = math.sqrt(-2.0 * math.log(prob))
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / (
            (((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0
        )
    if prob <= p_high:
        q = prob - 0.5
        r = q * q
        return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (
            ((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1.0
        )
    q = math.sqrt(-2.0 * math.log(1.0 - prob))
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / (
        (((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0
    )

DAYS_PER_MONTH = 30.4375

SERVICE_LEVEL_MATRIX: dict[tuple[str, str], tuple[float, float]] = {
    ("Vital", "A"): (0.995, 2.58),
    ("Vital", "B"): (0.99, 2.33),
    ("Vital", "C"): (0.98, 2.05),
    ("Esencial", "A"): (0.96, 1.75),
    ("Esencial", "B"): (0.95, 1.64),
    ("Esencial", "C"): (0.92, 1.41),
    ("Deseable", "A"): (0.90, 1.28),
    ("Deseable", "B"): (0.85, 1.04),
    ("Deseable", "C"): (0.80, 0.84),
}

SPANISH_MONTHS = {
    1: "Ene",
    2: "Feb",
    3: "Mar",
    4: "Abr",
    5: "May",
    6: "Jun",
    7: "Jul",
    8: "Ago",
    9: "Sep",
    10: "Oct",
    11: "Nov",
    12: "Dic",
}


@dataclass
class OptimizationResult:
    abc_class: str
    xyz_class: str
    ved_class: str
    matrix_label: str
    service_level: float
    safety_stock: int
    rop: int
    eoq: int
    max_optimal_stock: int
    net_position: int
    days_of_coverage: float
    days_since_last_consumption: int
    status: str  # critical | warning | ok | overstock
    status_label: str
    order_qty: int
    order_deadline_days: int
    deadline_label: str
    excess_units: int
    immobilized_capital: float
    estimated_order_cost: float
    risk_index: int
    reason: str
    safety_stock_method: str
    expected_downtime_risk_avoided: float
    risk_per_dollar_ratio: float
    annual_holding_cost_saved: float
    static_erp_rop: int
    static_erp_order_qty: int
    static_erp_vulnerability: str  # QUIEBRE_OCULTO | COMPRA_EXCESIVA | ALINEADO
    static_erp_note: str
    explanation: dict[str, Any]


@dataclass
class MovementImpact:
    material_id: str
    mode: Literal["out", "in"]
    qty: int
    stock_before: int
    stock_after: int
    safety_stock: int
    rop: int
    lead_time_dias: int
    severity: Literal["danger", "warning", "ok"]
    breaches_safety: bool
    breaches_rop: bool
    will_trigger_order: bool
    recommended_order_qty: int
    coverage_after_days: float
    message: str


def normalize_ved(raw: str | None) -> str:
    val = (raw or "").strip().lower()
    if any(k in val for k in ("vital", "alta", "crit", "crít", "high", "3")) or val in ("v", "1"):
        return "Vital"
    if any(k in val for k in ("esencial", "media", "medio", "medium", "2")) or val == "e":
        return "Esencial"
    return "Deseable"


def discrete_compound_quantile(
    mean: float, variance: float, target_service_level: float
) -> int:
    """Cuantil discreto entero exacto usando Poisson o Binomial Negativa (Poisson Compuesto)."""
    if mean <= 1e-5:
        return 0
    csl = min(0.9995, max(0.50, float(target_service_level)))
    var = max(float(mean), float(variance))

    if mean > 75.0:
        z = inverse_normal_cdf(csl)
        return max(0, int(math.ceil(mean + z * math.sqrt(var) - 0.5)))

    max_search = int(math.ceil(mean + 14.0 * math.sqrt(var))) + 25

    # Caso 1: Equidispersión o subdispersión -> Poisson exacta
    if variance <= mean * 1.03:
        pmf = math.exp(-mean)
        cdf = pmf
        k = 0
        while cdf < csl and k < max_search:
            k += 1
            pmf = (pmf * mean) / float(k)
            cdf += pmf
        return k

    # Caso 2: Sobredispersión (picos esporádicos / lumpy) -> Binomial Negativa exacta
    p = mean / variance
    r = (mean * mean) / (variance - mean)
    if r * math.log(max(p, 1e-12)) < -650.0:
        z = inverse_normal_cdf(csl)
        return max(0, int(math.ceil(mean + z * math.sqrt(variance))))

    pmf = math.exp(r * math.log(p))
    cdf = pmf
    k = 0
    while cdf < csl and k < max_search:
        k += 1
        pmf = pmf * ((r + float(k) - 1.0) / float(k)) * (1.0 - p)
        cdf += pmf
    return k


def assign_abc_classes(items: list[dict[str, Any]]) -> dict[str, str]:
    """Clasificación Pareto ABC por valor anual de consumo + prima de capital para insurance spares."""
    if not items:
        return {}

    scored: list[tuple[str, float]] = []
    for item in items:
        sku = str(item["material_id"])
        monthly = max(float(item.get("monthly_demand", 0.0)), 0.0)
        unit_cost = max(float(item.get("unit_cost", item.get("costo_unitario", 0.0))), 0.0)
        annual_val = monthly * 12.0 * max(unit_cost, 1.0) + max(unit_cost, 1.0) * 0.5
        scored.append((sku, annual_val))

    scored.sort(key=lambda x: x[1], reverse=True)
    total = sum(v for _, v in scored)
    if total <= 0.0:
        return {sku: "C" for sku, _ in scored}

    classes: dict[str, str] = {}
    cum = 0.0
    for idx, (sku, val) in enumerate(scored):
        prev_pct = cum / total
        cum += val
        if idx == 0 or prev_pct < 0.70:
            classes[sku] = "A"
        elif prev_pct < 0.90:
            classes[sku] = "B"
        else:
            classes[sku] = "C"
    return classes


def _compute_days_since_last_consumption(history: list[float]) -> int:
    for rev_idx, val in enumerate(reversed(history)):
        if float(val) > 0.0:
            return rev_idx * 30
    return max(len(history) * 30, 360)


def _format_spanish_date(target: date) -> str:
    return f"{target.day:02d} {SPANISH_MONTHS[target.month]}"


def _default_downtime_cost(ved_class: str, unit_cost: float, currency: str) -> float:
    if currency == "USD":
        if ved_class == "Vital":
            return float(max(25000.0, round(unit_cost * 18.0)))
        if ved_class == "Esencial":
            return float(max(6500.0, round(unit_cost * 6.0)))
        return float(max(800.0, round(unit_cost * 1.5)))
    if ved_class == "Vital":
        return float(max(100_000_000.0, round(unit_cost * 8.0)))
    if ved_class == "Esencial":
        return float(max(25_000_000.0, round(unit_cost * 3.0)))
    return float(max(3_000_000.0, round(unit_cost)))


def _fmt_currency(val: float, currency: str) -> str:
    if currency == "USD":
        return f"${round(val):,} USD"
    if abs(val) >= 1_000_000:
        return f"${val / 1_000_000:.1f}M COP"
    return f"${round(val):,} COP".replace(",", ".")


def optimize_material(
    material: dict[str, Any],
    forecast_res: ForecastResult,
    abc_class: str,
    today: date | None = None,
    delay_days: int = 0,
    service_level_delta: float = 0.0,
    demand_multiplier: float = 1.0,
    vital_service_level: float | None = None,
    currency: str = "COP",
) -> OptimizationResult:
    """Calcula SS discreto/gaussiano, ROP, EOQ, benchmark ERP, explicabilidad y riesgo financiero."""
    ref_day = today or date.today()
    stock_actual = max(0, int(round(float(material.get("stock_actual", 0)))))
    stock_transito = max(0, int(round(float(material.get("stock_transito", 0)))))
    net_position = stock_actual + stock_transito

    base_lt = max(1, int(round(float(material.get("lead_time_dias", 15)))))
    lt = max(2, base_lt + int(delay_days))
    lt_std_days = max(1.0, float(material.get("lead_time_std_days") or round(base_lt * 0.18)) + max(0.0, delay_days * 0.25))
    lt_months = float(lt) / DAYS_PER_MONTH
    lt_std_months = lt_std_days / DAYS_PER_MONTH

    unit_cost = max(1.0, float(material.get("costo_unitario", 0.0)))
    ved_class = normalize_ved(str(material.get("criticidad", "Esencial")))
    abc = abc_class if abc_class in ("A", "B", "C") else "B"
    xyz = forecast_res.xyz_class if getattr(forecast_res, "xyz_class", "") in ("X", "Y", "Z") else "Z"

    base_sl, base_z = SERVICE_LEVEL_MATRIX[(ved_class, abc)]
    if vital_service_level is not None and ved_class == "Vital":
        sl = min(0.999, max(0.80, float(vital_service_level) + float(service_level_delta)))
        z = inverse_normal_cdf(sl)
    elif abs(service_level_delta) > 1e-6:
        sl = min(0.999, max(0.70, base_sl + float(service_level_delta)))
        z = inverse_normal_cdf(sl)
    else:
        sl = base_sl
        z = base_z

    mult = max(0.1, float(demand_multiplier))
    monthly_demand_adj = max(0.0, float(forecast_res.monthly_demand) * mult)
    d_day = max(0.0, float(forecast_res.daily_demand) * mult)

    non_zero_months = getattr(forecast_res, "non_zero_months", 0)
    if non_zero_months == 0 and forecast_res.history:
        non_zero_months = sum(1 for v in forecast_res.history if float(v) > 0.0)

    eco_class = str(material.get("ecopetrol_class") or "").strip().upper()
    tipo_codigo = str(material.get("tipo_codigo") or "Existente").strip()
    cantidad_instalada = max(0, int(round(float(material.get("cantidad_instalada") or 0))))
    horizonte_anios = max(1, int(round(float(material.get("horizonte_anios") or 1))))
    ref_pp_raw = material.get("ref_pp")
    ref_sm_raw = material.get("ref_sm")
    ref_pp = int(ref_pp_raw) if ref_pp_raw is not None else None
    ref_sm = int(ref_sm_raw) if ref_sm_raw is not None else None
    planned_qty = max(0, int(round(float(material.get("planned_qty") or 0))))
    next_plan_date = str(material.get("next_plan_date") or "").strip()
    plan_type = str(material.get("plan_type") or "").strip()

    is_de_class = eco_class in ("D", "E")
    is_new_abc = (tipo_codigo.lower() == "nuevo") and eco_class in ("A", "B", "C")
    is_protected_ab = eco_class in ("A", "B")

    safety_stock_method = "Binomial Negativa / Poisson Compuesto"
    formula_summary = ""

    if is_de_class:
        safety_stock_method = "Plan de Mantenimiento / Parada (Sin PP/SM)"
        safety_stock = 0
        rop = planned_qty
        formula_summary = (
            f"Clase {eco_class}: Demanda planificada = {planned_qty} uds ({next_plan_date or 'Sin fecha'})"
        )
    elif is_new_abc:
        safety_stock_method = "Código Nuevo (RCA = 10% × Instalada)"
        rca = max(0.1, float(cantidad_instalada) * 0.10)
        rop = max(1, int(math.ceil((float(lt) * rca) / 360.0)))
        sm_new = max(rop, int(math.ceil(rca * float(horizonte_anios))))
        safety_stock = max(1, rop) if is_protected_ab else rop
        monthly_demand_adj = max(monthly_demand_adj, rca / 12.0)
        d_day = monthly_demand_adj / DAYS_PER_MONTH
        formula_summary = (
            f"Nuevo {eco_class}: RCA={rca:.2f}/año -> PP={rop}, SM({horizonte_anios}a)={sm_new}"
        )
    elif forecast_res.pattern in ("Sin Movimiento", "Obsoleta") or monthly_demand_adj < 0.02:
        if is_protected_ab:
            rop = max(1, ref_pp or 1)
            safety_stock = max(1, rop)
            formula_summary = f"Protección Clase {eco_class} (Sin consumo reciente -> PP={rop})"
        elif ved_class == "Vital" and non_zero_months > 0:
            rop = 1
            safety_stock = 1
            formula_summary = "Insurance Spare Vital (ROP=1)"
        else:
            rop = 0
            safety_stock = 0
            formula_summary = "Sin rotación activa (TSB -> ROP=0)"
    elif forecast_res.pattern == "Regular":
        safety_stock_method = "Gaussiana Bivariada (Demanda + LT)"
        hist = forecast_res.history or [monthly_demand_adj]
        mean_all = sum(hist) / float(max(1, len(hist)))
        if len(hist) > 1:
            sample_var = sum((float(v) - mean_all) ** 2 for v in hist) / float(len(hist) - 1)
        else:
            sample_var = (mean_all * 0.25) ** 2
        lt_demand_std = math.sqrt(
            lt_months * sample_var + (monthly_demand_adj ** 2) * (lt_std_months ** 2)
        )
        safety_stock = max(1, int(math.ceil(z * lt_demand_std)))
        rop = int(math.ceil(monthly_demand_adj * lt_months + float(safety_stock)))
        if ved_class == "Vital":
            rop = max(rop, safety_stock + 1)
        formula_summary = (
            f"ROP = ceil(μ_LT + Z·σ_LT) = {rop} uds | Z = {z:.2f}, LT = {lt}d"
        )
    else:
        safety_stock_method = "Binomial Negativa / Poisson Compuesto"
        p_hat = getattr(forecast_res, "demand_probability", 0.0)
        if p_hat <= 0.0:
            p_hat = float(non_zero_months) / float(max(1, len(forecast_res.history))) if forecast_res.history else 0.25
        z_hat = getattr(forecast_res, "expected_order_size", 0.0)
        if z_hat <= 0.0:
            nz_vals = [float(v) for v in forecast_res.history if float(v) > 0.0]
            z_hat = (sum(nz_vals) / float(len(nz_vals))) if nz_vals else max(1.0, monthly_demand_adj)

        non_zero_std = getattr(forecast_res, "non_zero_std", 0.0)
        if non_zero_std <= 0.0 and forecast_res.history:
            nz_vals = [float(v) for v in forecast_res.history if float(v) > 0.0]
            if len(nz_vals) > 1:
                m_nz = sum(nz_vals) / float(len(nz_vals))
                non_zero_std = math.sqrt(sum((v - m_nz) ** 2 for v in nz_vals) / float(len(nz_vals) - 1))

        arrival_rate_lt = max(0.02, p_hat * lt_months)
        size_mean = max(1.0, z_hat * mult)
        size_var = max(size_mean * 0.30, non_zero_std) ** 2
        compound_mean = arrival_rate_lt * size_mean
        compound_var = (
            arrival_rate_lt * (size_mean ** 2 + size_var)
            + (monthly_demand_adj ** 2) * (lt_std_months ** 2)
        )
        rop = discrete_compound_quantile(compound_mean, compound_var, sl)
        if ved_class == "Vital" and rop < 1:
            rop = 1
        safety_stock = max(0, rop - int(math.floor(compound_mean)))
        if ved_class == "Vital" and d_day > 0.0:
            safety_stock = max(1, safety_stock)
            rop = max(rop, safety_stock + 1)
        formula_summary = (
            f"P(D_LT <= ROP={rop}) >= {sl * 100:.1f}% | "
            f"λ_LT = {arrival_rate_lt:.2f}, z̄ = {size_mean:.1f} uds"
        )

    # EOQ y techo saludable acotado
    annual_demand = monthly_demand_adj * 12.0
    ordering_cost = 85.0 if currency == "USD" else 450_000.0
    holding_rate = 0.22
    holding_cost_unit = max(0.5, unit_cost * holding_rate)
    if is_de_class:
        eoq = 0
        order_up_to = planned_qty
        max_optimal_stock = max(planned_qty, 1)
    elif is_new_abc:
        rca_new = max(0.1, float(cantidad_instalada) * 0.10)
        sm_new = max(rop, int(math.ceil(rca_new * float(horizonte_anios))))
        eoq = max(1, sm_new - rop)
        order_up_to = sm_new
        max_optimal_stock = max(sm_new + 2, 4)
    elif annual_demand > 0.0:
        raw_eoq = math.sqrt((2.0 * annual_demand * ordering_cost) / holding_cost_unit)
        eoq = max(1, int(round(raw_eoq)))
        max_cycle_months = 2.5 if ved_class == "Vital" else 3.5 if ved_class == "Esencial" else 4.0
        min_cycle_units = max(1, int(math.ceil(monthly_demand_adj * 0.75)))
        max_cycle_units = max(min_cycle_units, int(math.ceil(monthly_demand_adj * max_cycle_months)))
        optimal_cycle_units = 0 if monthly_demand_adj < 0.02 else min(max_cycle_units, max(min_cycle_units, eoq))
        order_up_to = rop + optimal_cycle_units
        max_optimal_stock = max(order_up_to + 1, int(math.ceil(d_day * 180.0)))
    else:
        eoq = 0
        order_up_to = rop
        max_optimal_stock = max(ref_sm or 2, 2) if is_protected_ab else (1 if (ved_class == "Vital" and non_zero_months > 0) else 0)

    if is_protected_ab and ref_sm:
        max_optimal_stock = max(max_optimal_stock, ref_sm)

    days_of_coverage = round(float(net_position) / d_day, 1) if d_day > 0.0005 else (999.0 if net_position > 0 else 0.0)
    physical_coverage_days = round(float(stock_actual) / d_day, 1) if d_day > 0.0005 else (999.0 if stock_actual > 0 else 0.0)
    days_since_last = _compute_days_since_last_consumption(forecast_res.history)

    days_until_rop = 999

    if is_de_class:
        days_to_plan = 999
        if next_plan_date:
            try:
                p_dt = date.fromisoformat(next_plan_date[:10])
                days_to_plan = max(0, (p_dt - date(2026, 12, 1)).days - lt)
            except ValueError:
                days_to_plan = 30
        if planned_qty > 0 and net_position < planned_qty:
            if days_to_plan <= 15:
                status = "critical"
                status_label = "Crítico · Pedir Ya"
            else:
                status = "warning"
                status_label = "Preventivo"
            order_qty = max(1, planned_qty - net_position)
            order_deadline_days = max(0, days_to_plan)
            deadline_label = "Inmediato" if order_deadline_days <= 2 else _format_spanish_date(ref_day + timedelta(days=order_deadline_days))
        elif planned_qty == 0 and net_position > 0 and days_since_last >= 180:
            status = "overstock"
            status_label = "Sobrestock"
            order_qty = 0
            order_deadline_days = 999
            deadline_label = "Sin plan activo"
        else:
            status = "ok"
            status_label = "Stock Óptimo"
            order_qty = 0
            order_deadline_days = 999
            deadline_label = "Plan cubierto" if planned_qty > 0 else "Sin plan activo"
    else:
        is_critical = (
            rop > 0
            and net_position <= rop
            and (
                ved_class != "Deseable"
                or physical_coverage_days <= float(lt)
                or stock_actual == 0
                or net_position <= safety_stock
            )
        ) or (d_day > 0.0005 and days_of_coverage < float(lt) and rop > 0)

        days_until_rop = (
            0
            if net_position <= rop
            else (int(round(float(net_position - rop) / d_day)) if d_day > 0.0005 else 999)
        )

        is_overstock = (
            not is_critical
            and not is_new_abc
            and not is_protected_ab
            and net_position > max_optimal_stock
            and (days_of_coverage > 180.0 or days_since_last >= 180 or monthly_demand_adj < 0.03)
        )
        is_warning = (
            not is_critical
            and not is_overstock
            and rop > 0
            and ((net_position <= rop) or (days_until_rop <= 25) or (d_day > 0.0 and net_position <= rop * 1.25))
        )

        if is_critical:
            status = "critical"
            status_label = "Crítico · Pedir Ya"
        elif is_warning:
            status = "warning"
            status_label = "Preventivo"
        elif is_overstock:
            status = "overstock"
            status_label = "Sobrestock"
        else:
            status = "ok"
            status_label = "Stock Óptimo"

        if status in ("critical", "warning"):
            base_target = max(order_up_to, rop + max(1, safety_stock))
            if net_position <= rop:
                order_qty = max(1, base_target - net_position)
            else:
                order_qty = max(1, base_target - rop)
        else:
            order_qty = 0

        if order_qty > 0:
            if status == "critical" and net_position <= rop:
                order_deadline_days = 0
            elif d_day > 0.0005:
                order_deadline_days = max(0, min(25, days_until_rop if net_position > rop else int(max(1, days_of_coverage - lt))))
            else:
                order_deadline_days = 0
            if order_deadline_days <= 2:
                deadline_label = "Inmediato"
            else:
                deadline_label = _format_spanish_date(ref_day + timedelta(days=order_deadline_days))
        elif status == "overstock":
            order_deadline_days = 999
            deadline_label = "Pausar compras"
        else:
            order_deadline_days = 999
            deadline_label = "Sin urgencia"

    excess_units = max(0, net_position - max_optimal_stock) if status == "overstock" else 0
    immobilized_capital = round(float(excess_units) * unit_cost, 2)
    annual_holding_cost_saved = round(immobilized_capital * holding_rate, 2)
    estimated_order_cost = round(float(order_qty) * unit_cost, 2)

    raw_dt = float(material.get("costo_parada_dia") or 0.0)
    downtime_per_day = raw_dt if raw_dt > 0.0 else _default_downtime_cost(ved_class, unit_cost, currency)

    # Índice de Riesgo Operativo (0 a 100)
    ved_weight = {"Vital": 35, "Esencial": 21, "Deseable": 8}[ved_class]
    if rop <= 0:
        coverage_risk = 0
    elif stock_actual == 0 and net_position == 0:
        coverage_risk = 42
    elif physical_coverage_days < lt * 0.5:
        coverage_risk = 38
    elif days_of_coverage < lt:
        coverage_risk = 32
    elif net_position <= rop:
        coverage_risk = 25
    elif days_until_rop <= 25:
        coverage_risk = int(round(18.0 * (1.0 - float(days_until_rop) / 30.0)))
    else:
        coverage_risk = max(0, int(round(6.0 * (float(rop) / float(max(1, net_position))))))

    pattern_score_map = {
        "Esporádica": 13,
        "Intermitente": 10,
        "Errática": 8,
        "Regular": 4,
    }
    pattern_score = pattern_score_map.get(forecast_res.pattern, 0)
    economic_severity = (
        min(10, int(round(math.log10(max(10.0, downtime_per_day)) * 1.1 + float(lt) / 35.0)))
        if rop > 0
        else 2
    )
    if status == "overstock":
        risk_index = min(22, max(4, int(round(ved_weight * 0.35))))
    else:
        b_priority = 4 if eco_class == "B" else 0
        risk_index = min(100, max(5, ved_weight + coverage_risk + pattern_score + economic_severity + b_priority))

    # Riesgo financiero de parada evitado y eficiencia marginal ($/$)
    if status == "critical":
        stockout_prob = 0.85 if stock_actual == 0 else (0.55 if days_of_coverage < lt else 0.28)
    elif status == "warning":
        stockout_prob = 0.14
    else:
        stockout_prob = 0.0
    shortage_days = max(2, min(21, int(round(float(lt) * 0.25))))
    expected_downtime_risk_avoided = round(stockout_prob * downtime_per_day * float(shortage_days), 2)
    risk_per_dollar_ratio = (
        round(expected_downtime_risk_avoided / estimated_order_cost, 4)
        if estimated_order_cost > 0.0
        else 0.0
    )

    # Benchmark contra ERP Estático tradicional (SMA-3 + 0.5 mes fijo)
    static_sma = getattr(forecast_res, "naive_sma_monthly", 0.0)
    if static_sma <= 0.0 and forecast_res.history:
        tail3 = forecast_res.history[-3:]
        static_sma = sum(tail3) / float(len(tail3))
    static_erp_ss = int(round(static_sma * 0.5))
    static_erp_rop = int(round(static_sma * lt_months + float(static_erp_ss)))
    static_erp_order_qty = (
        max(1, int(round(static_sma * 2.0)) + static_erp_rop - net_position)
        if (net_position <= static_erp_rop and static_erp_rop > 0)
        else 0
    )

    static_erp_vulnerability = "ALINEADO"
    static_erp_note = "Regla tradicional alineada con consumo regular."
    if (
        ved_class in ("Vital", "Esencial")
        and rop > static_erp_rop
        and net_position <= rop
        and net_position > static_erp_rop
    ):
        static_erp_vulnerability = "QUIEBRE_OCULTO"
        static_erp_note = (
            f"Un ERP tradicional calcula ROP={static_erp_rop} uds usando promedio móvil ({static_sma:.2f}/mes) "
            f"y NO emitiría alerta hoy, dejando expuesto el activo durante {lt} días de entrega."
        )
    elif (
        (forecast_res.pattern in ("Obsoleta", "Sin Movimiento") or status == "overstock")
        and (static_erp_order_qty > 0 or excess_units > 0)
    ):
        static_erp_vulnerability = "COMPRA_EXCESIVA"
        static_erp_note = (
            f"Mínimos fijos tradicionales retienen {excess_units} uds excedentes "
            f"({_fmt_currency(immobilized_capital, currency)}) sin detectar caída en probabilidad de demanda."
        )

    tag = str(material.get("tag_equipo") or material.get("area_operativa") or material.get("categoria") or "Activo Planta")
    planta = str(material.get("bodega") or "Bodega Principal")
    alt_plant = str(material.get("planta_alterna_excedente") or "").strip()

    if status == "critical":
        headline = (
            f"Emitir OC HOY por {order_qty} uds ({_fmt_currency(estimated_order_cost, currency)}) "
            f"para proteger {tag}."
        )
    elif status == "warning":
        headline = (
            f"Programar compra de {order_qty} uds ({deadline_label}) antes de cruzar el ROP ({rop} uds)."
        )
    elif status == "overstock":
        headline = (
            f"Congelar reabastecimiento: {excess_units} uds excedentes "
            f"({_fmt_currency(immobilized_capital, currency)} liberables)."
        )
    else:
        cov_txt = ">365" if days_of_coverage >= 900 else f"{days_of_coverage:.0f}"
        headline = f"Inventario saludable ({cov_txt} días de cobertura). Sin orden requerida."

    if is_de_class:
        why_model = (
            f"Clase {eco_class}: abastecimiento por {plan_type or 'solicitud programada / parada de planta'} "
            f"(sin PP/SM permanente según regla operativa). Plan pendiente: {planned_qty} uds para {next_plan_date or 'sin fecha'}."
        )
    elif is_new_abc:
        why_model = (
            f"Código Nuevo Clase {eco_class} sin histórico previo: se aplica RCA = 10% × {cantidad_instalada} uds instaladas "
            f"(horizonte {horizonte_anios} año(s), sin degradar ni marcar sobrestock)."
        )
    else:
        why_model = (
            f"Patrón {forecast_res.pattern} (ADI={forecast_res.adi:.2f}, CV²={forecast_res.cv2:.2f}). "
            f"Modelo {forecast_res.model_used} (α={getattr(forecast_res, 'smoothing_alpha', 0.2):.2f}) "
            f"proyecta {monthly_demand_adj:.2f} uds/mes vs promedio simple de {static_sma:.2f} uds/mes."
        )
        if is_protected_ab:
            why_model += f" Repuesto crítico Clase {eco_class} protegido: cualquier ajuste a la baja requiere validación técnica humana."

    why_quantity = (
        f"Criticidad {ved_class} (meta {sl * 100:.1f}%) y Lead Time de {lt} días: "
        f"{safety_stock_method} fija SS={safety_stock} uds y ROP={rop} uds. "
        f"Posición neta actual={net_position} uds ({stock_actual} físicas + {stock_transito} tránsito)."
    )

    if status == "critical":
        consequence = (
            f"No emitir la orden hoy expone {tag} ({planta}) durante {lt} días de entrega, "
            f"con riesgo de parada ponderado de {_fmt_currency(expected_downtime_risk_avoided, currency)}."
        )
    elif status == "warning":
        consequence = (
            f"Retrasar la compra más allá de {deadline_label} perforará el stock de seguridad ({safety_stock} uds)."
        )
    elif status == "overstock":
        consequence = (
            f"Retener {excess_units} uds inmoviliza {_fmt_currency(immobilized_capital, currency)} y cuesta "
            f"{_fmt_currency(annual_holding_cost_saved, currency)}/año en almacenamiento (22%)."
        )
    else:
        consequence = (
            f"Activo blindado sobre ROP ({rop} uds); comprar ahora inflaría el capital de trabajo."
        )

    transfer_suggestion = None
    if status == "overstock":
        dest = alt_plant or "Refinería Cartagena / Barrancabermeja"
        transfer_suggestion = (
            f"Bloquear compras en SAP MM y publicar {excess_units} uds para traspaso inter-planta hacia {dest}."
        )
    elif status == "critical" and alt_plant:
        transfer_suggestion = (
            f"Vía rápida: verificar traslado inter-planta desde {alt_plant} para cubrir los primeros días del Lead Time."
        )

    explanation = {
        "headline": headline,
        "why_model": why_model,
        "why_quantity": why_quantity,
        "consequence_if_ignored": consequence,
        "transfer_suggestion": transfer_suggestion,
        "formula_summary": formula_summary,
    }

    return OptimizationResult(
        abc_class=abc,
        xyz_class=xyz,
        ved_class=ved_class,
        matrix_label=f"Clase {eco_class} · {ved_class} · {abc}{xyz}" if eco_class else f"{ved_class} · {abc}{xyz}",
        service_level=round(sl, 4),
        safety_stock=safety_stock,
        rop=rop,
        eoq=eoq,
        max_optimal_stock=max_optimal_stock,
        net_position=net_position,
        days_of_coverage=days_of_coverage,
        days_since_last_consumption=days_since_last,
        status=status,
        status_label=status_label,
        order_qty=order_qty,
        order_deadline_days=order_deadline_days,
        deadline_label=deadline_label,
        excess_units=excess_units,
        immobilized_capital=immobilized_capital,
        estimated_order_cost=estimated_order_cost,
        risk_index=risk_index,
        reason=headline,
        safety_stock_method=safety_stock_method,
        expected_downtime_risk_avoided=expected_downtime_risk_avoided,
        risk_per_dollar_ratio=risk_per_dollar_ratio,
        annual_holding_cost_saved=annual_holding_cost_saved,
        static_erp_rop=static_erp_rop,
        static_erp_order_qty=static_erp_order_qty,
        static_erp_vulnerability=static_erp_vulnerability,
        static_erp_note=static_erp_note,
        explanation=explanation,
    )


def apply_knapsack_budget(
    items: list[dict[str, Any]], budget_cap: float | None
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Asigna tope presupuestal de OC priorizando urgentes vitales y mayor Riesgo Evitado / Costo."""
    unconstrained_total = sum(float(x.get("sim_order_cost", 0.0)) for x in items)

    for item in items:
        qty = int(item.get("sim_order_qty", 0))
        cost = float(item.get("sim_order_cost", 0.0))
        item["budget_approved_qty"] = qty
        item["approved_order_cost"] = round(cost, 2)
        item["budget_cut"] = False

    if budget_cap is None or budget_cap < 0:
        approved_risk = sum(
            float(x.get("expected_downtime_risk_avoided", 0.0))
            for x in items
            if int(x.get("budget_approved_qty", 0)) > 0
        )
        return items, {
            "unconstrained_total": round(unconstrained_total, 2),
            "approved_total": round(unconstrained_total, 2),
            "budget_cut_count": 0,
            "approved_downtime_risk_avoided": round(approved_risk, 2),
        }

    remaining = float(budget_cap)
    candidates = [x for x in items if int(x.get("sim_order_qty", 0)) > 0]
    candidates.sort(
        key=lambda x: (
            3
            if (x.get("sim_status") == "critical" and x.get("ved_class") == "Vital")
            else (2 if x.get("sim_status") == "critical" else 1),
            float(x.get("risk_per_dollar_ratio", 0.0)),
            int(x.get("sim_risk_index", 0)),
        ),
        reverse=True,
    )

    cut_count = 0
    for item in candidates:
        req_qty = int(item["sim_order_qty"])
        req_cost = float(item["sim_order_cost"])
        unit_cost = max(1.0, float(item.get("unit_cost", req_cost / max(1, req_qty))))

        if req_cost <= remaining:
            item["budget_approved_qty"] = req_qty
            item["approved_order_cost"] = round(req_cost, 2)
            item["budget_cut"] = False
            remaining -= req_cost
        else:
            affordable = int(math.floor(remaining / unit_cost))
            if affordable >= 1:
                approved_cost = round(float(affordable) * unit_cost, 2)
                item["budget_approved_qty"] = affordable
                item["approved_order_cost"] = approved_cost
                item["budget_cut"] = True
                remaining -= approved_cost
            else:
                item["budget_approved_qty"] = 0
                item["approved_order_cost"] = 0.0
                item["budget_cut"] = True
            cut_count += 1

    approved_total = sum(float(x.get("approved_order_cost", 0.0)) for x in items)
    approved_risk = 0.0
    for x in items:
        app_qty = int(x.get("budget_approved_qty", 0))
        req_qty = int(x.get("sim_order_qty", 0))
        if app_qty > 0:
            ratio = float(app_qty) / float(req_qty) if req_qty > 0 else 1.0
            approved_risk += float(x.get("expected_downtime_risk_avoided", 0.0)) * ratio

    return items, {
        "unconstrained_total": round(unconstrained_total, 2),
        "approved_total": round(approved_total, 2),
        "budget_cut_count": cut_count,
        "approved_downtime_risk_avoided": round(approved_risk, 2),
    }


def evaluate_movement_impact(
    material: dict[str, Any], mode: Literal["out", "in"], qty: int
) -> MovementImpact:
    """Evalúa el impacto operativo en tiempo real antes de confirmar una entrada o salida."""
    clean_qty = max(1, int(qty))
    stock_before = max(0, int(material["stock_actual"]))
    safety = max(0, int(material["safety_stock"]))
    rop = max(0, int(material["rop"]))
    lt = max(1, int(material["lead_time_dias"]))
    d_day = max(0.0, float(material.get("daily_demand", 0.0)))
    eoq = max(1, int(material.get("eoq", 1)))
    ved = str(material.get("ved_class", "Esencial"))
    in_transit = max(0, int(material.get("stock_transito", 0)))

    stock_after = max(0, stock_before - clean_qty) if mode == "out" else stock_before + clean_qty
    coverage_after = round(float(stock_after) / d_day, 1) if d_day > 0.0 else 9999.0

    if mode == "in":
        return MovementImpact(
            material_id=str(material["material_id"]),
            mode=mode,
            qty=clean_qty,
            stock_before=stock_before,
            stock_after=stock_after,
            safety_stock=safety,
            rop=rop,
            lead_time_dias=lt,
            severity="ok",
            breaches_safety=False,
            breaches_rop=(stock_after + in_transit) <= rop,
            will_trigger_order=False,
            recommended_order_qty=0,
            coverage_after_days=coverage_after,
            message=(
                f"El ingreso eleva el stock físico a {stock_after} uds en {material['ubicacion']} "
                f"(posición neta {stock_after + in_transit} uds) y actualiza automáticamente el riesgo."
            ),
        )

    breaches_safety = stock_after <= safety
    breaches_rop = stock_after <= rop
    will_trigger = breaches_safety or (breaches_rop and ved == "Vital") or (d_day > 0 and coverage_after < lt)
    rec_qty = max(eoq, rop + safety - stock_after, 1) if will_trigger else 0

    if clean_qty > stock_before:
        severity: Literal["danger", "warning", "ok"] = "danger"
        msg = (
            f"Cantidad solicitada ({clean_qty} uds) supera el inventario disponible ({stock_before} uds). "
            f"Ajusta la cantidad o verifica estantería {material['ubicacion']}."
        )
    elif breaches_safety:
        severity = "danger"
        msg = (
            f"Si retiras {clean_qty} uds quedan {stock_after} uds: cae por debajo del stock seguro ({safety} uds) "
            f"con tiempo de entrega de {lt} días ({ved}). Al confirmar se disparará orden urgente por {rec_qty} uds."
        )
    elif breaches_rop:
        severity = "warning"
        msg = (
            f"Quedarán {stock_after} uds (bajo el Punto de Reorden de {rop} uds). "
            f"El sistema notificará al Planificador para programar reposición de {rec_qty} uds."
        )
    else:
        severity = "ok"
        msg = (
            f"El inventario resultante ({stock_after} uds) permanece sobre el ROP ({rop} uds) y el stock seguro ({safety} uds). "
            f"Salida operativa sin riesgo inmediato."
        )

    return MovementImpact(
        material_id=str(material["material_id"]),
        mode=mode,
        qty=clean_qty,
        stock_before=stock_before,
        stock_after=stock_after,
        safety_stock=safety,
        rop=rop,
        lead_time_dias=lt,
        severity=severity,
        breaches_safety=breaches_safety,
        breaches_rop=breaches_rop,
        will_trigger_order=will_trigger,
        recommended_order_qty=rec_qty,
        coverage_after_days=coverage_after,
        message=msg,
    )
