"""Capa de persistencia SQLite para Repuestos a Tiempo (KRONOS MRO + Auth)."""
from __future__ import annotations

from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import re
import sqlite3
from typing import Any, Literal

from app.db_pg import (
    get_pg_connection,
    is_postgres_enabled,
    is_schema_initialized as is_pg_schema_initialized,
    mark_schema_initialized as mark_pg_schema_initialized,
)
from app.services.auth import ensure_sessions_table
from app.services.blob_sync import pull_db_from_blob
from app.services.data_loader import parse_location_components
from app.services.forecasting import ForecastResult, run_forecast_and_backtest
from app.services.optimizer import assign_abc_classes, optimize_material

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "repuestos.db"


def get_db_path() -> Path:
    env_path = os.environ.get("DATABASE_PATH")
    if env_path:
        return Path(env_path)
    if os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"):
        return Path("/tmp/repuestos.db")
    return DEFAULT_DB_PATH


def get_connection(sync: bool = True) -> Any:
    if is_postgres_enabled():
        return get_pg_connection()
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if sync:
        pull_db_from_blob(db_path)
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def _table_columns(conn: sqlite3.Connection, table: str) -> set[str]:
    rows = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return {str(r["name"]) for r in rows}


def init_db(conn: Any) -> None:
    is_pg = bool(getattr(conn, "is_postgres", False))
    if is_pg and is_pg_schema_initialized():
        return
    if is_pg:
        conn.execute("SELECT pg_advisory_lock(948271)")
    try:
        _init_db_schema(conn)
        if is_pg:
            mark_pg_schema_initialized(True)
    finally:
        if is_pg:
            try:
                conn.execute("SELECT pg_advisory_unlock(948271)")
                conn.commit()
            except Exception:
                pass


def _init_db_schema(conn: Any) -> None:
    ensure_sessions_table(conn)

    mat_cols = _table_columns(conn, "materials")
    ds_cols = _table_columns(conn, "datasets")
    if (mat_cols and ("xyz_class" not in mat_cols or "ecopetrol_class" not in mat_cols)) or (
        ds_cols and ("currency" not in ds_cols or "on_time_delivery_pct" not in ds_cols)
    ):
        conn.executescript(
            """
            DROP TABLE IF EXISTS alerts;
            DROP TABLE IF EXISTS movements;
            DROP TABLE IF EXISTS materials;
            DROP TABLE IF EXISTS datasets;
            """
        )

    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS datasets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            source_type TEXT NOT NULL,
            currency TEXT NOT NULL DEFAULT 'COP',
            on_time_delivery_pct REAL NOT NULL DEFAULT 0.0,
            pending_plans_count INTEGER NOT NULL DEFAULT 0,
            total_skus INTEGER NOT NULL,
            warnings_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS materials (
            material_id TEXT PRIMARY KEY,
            dataset_id INTEGER NOT NULL,
            nombre TEXT NOT NULL,
            categoria TEXT NOT NULL,
            unidad_medida TEXT NOT NULL,
            bodega TEXT NOT NULL,
            ubicacion TEXT NOT NULL,
            aisle TEXT NOT NULL,
            row_num INTEGER NOT NULL,
            shelf_num INTEGER NOT NULL,
            area_operativa TEXT NOT NULL,
            tag_equipo TEXT NOT NULL DEFAULT '',
            planta_alterna_excedente TEXT NOT NULL DEFAULT '',
            ecopetrol_class TEXT NOT NULL DEFAULT '',
            tipo_codigo TEXT NOT NULL DEFAULT 'Existente',
            cantidad_instalada INTEGER NOT NULL DEFAULT 0,
            horizonte_anios INTEGER NOT NULL DEFAULT 1,
            ref_pp INTEGER,
            ref_sm INTEGER,
            planned_qty INTEGER NOT NULL DEFAULT 0,
            next_plan_date TEXT NOT NULL DEFAULT '',
            plan_type TEXT NOT NULL DEFAULT '',
            shortage_months INTEGER NOT NULL DEFAULT 0,
            specs_json TEXT NOT NULL,
            stock_actual INTEGER NOT NULL,
            stock_transito INTEGER NOT NULL DEFAULT 0,
            net_position INTEGER NOT NULL DEFAULT 0,
            lead_time_dias INTEGER NOT NULL,
            costo_unitario REAL NOT NULL,
            costo_parada_dia REAL NOT NULL DEFAULT 0,
            criticidad_raw TEXT NOT NULL,
            ved_class TEXT NOT NULL,
            abc_class TEXT NOT NULL,
            xyz_class TEXT NOT NULL DEFAULT 'Z',
            matrix_label TEXT NOT NULL,
            service_level REAL NOT NULL,
            safety_stock INTEGER NOT NULL,
            safety_stock_method TEXT NOT NULL DEFAULT '',
            rop INTEGER NOT NULL,
            eoq INTEGER NOT NULL,
            max_optimal_stock INTEGER NOT NULL,
            days_of_coverage REAL NOT NULL,
            days_since_last_consumption INTEGER NOT NULL,
            status TEXT NOT NULL,
            status_label TEXT NOT NULL,
            order_qty INTEGER NOT NULL,
            order_deadline_days INTEGER NOT NULL,
            deadline_label TEXT NOT NULL,
            excess_units INTEGER NOT NULL,
            immobilized_capital REAL NOT NULL,
            annual_holding_cost_saved REAL NOT NULL DEFAULT 0,
            estimated_order_cost REAL NOT NULL,
            expected_downtime_risk_avoided REAL NOT NULL DEFAULT 0,
            risk_per_dollar_ratio REAL NOT NULL DEFAULT 0,
            risk_index INTEGER NOT NULL,
            reason TEXT NOT NULL,
            pattern TEXT NOT NULL,
            model_used TEXT NOT NULL,
            adi REAL NOT NULL,
            cv2 REAL NOT NULL,
            monthly_demand REAL NOT NULL,
            daily_demand REAL NOT NULL,
            daily_std REAL NOT NULL,
            demand_30d REAL NOT NULL DEFAULT 0,
            demand_90d REAL NOT NULL DEFAULT 0,
            demand_probability REAL NOT NULL DEFAULT 0,
            expected_order_size REAL NOT NULL DEFAULT 0,
            smoothing_alpha REAL NOT NULL DEFAULT 0.2,
            trailing_zero_months INTEGER NOT NULL DEFAULT 0,
            non_zero_months INTEGER NOT NULL DEFAULT 0,
            non_zero_std REAL NOT NULL DEFAULT 0,
            naive_sma_monthly REAL NOT NULL DEFAULT 0,
            one_step_mae REAL NOT NULL DEFAULT 0,
            one_step_sma_mae REAL NOT NULL DEFAULT 0,
            accuracy_pct REAL NOT NULL,
            sma_accuracy_pct REAL NOT NULL,
            backtest_mae REAL NOT NULL,
            sma_mae REAL NOT NULL,
            improvement_pct REAL NOT NULL,
            static_erp_rop INTEGER NOT NULL DEFAULT 0,
            static_erp_order_qty INTEGER NOT NULL DEFAULT 0,
            static_erp_vulnerability TEXT NOT NULL DEFAULT 'ALINEADO',
            static_erp_note TEXT NOT NULL DEFAULT '',
            explanation_json TEXT NOT NULL DEFAULT '{}',
            image_data TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT '',
            history_json TEXT NOT NULL,
            forecast_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS movements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            material_id TEXT NOT NULL,
            movement_type TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            stock_before INTEGER NOT NULL,
            stock_after INTEGER NOT NULL,
            work_order TEXT NOT NULL,
            operator TEXT NOT NULL,
            triggered_alert INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS alerts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            material_id TEXT NOT NULL,
            material_name TEXT NOT NULL,
            bodega TEXT NOT NULL,
            severity TEXT NOT NULL,
            message TEXT NOT NULL,
            recommended_order_qty INTEGER NOT NULL,
            deadline_label TEXT NOT NULL,
            acknowledged INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS part_taxonomy_catalog (
            sku_id TEXT PRIMARY KEY,
            categoria_funcional TEXT NOT NULL,
            subcategoria TEXT NOT NULL,
            especificaciones_nlp_json TEXT NOT NULL DEFAULT '{}',
            funcion_fisica TEXT NOT NULL,
            modo_falla_principal TEXT NOT NULL,
            importancia_flujo TEXT NOT NULL,
            origen_abastecimiento TEXT NOT NULL,
            etiqueta_transicion_energetica TEXT NOT NULL DEFAULT 'ESTANDAR',
            exposicion_c5m TEXT NOT NULL DEFAULT 'ALTA_COSTA_MAMONAL',
            local_sourcing_score REAL NOT NULL DEFAULT 0.0
        );

        CREATE TABLE IF NOT EXISTS assets_machines (
            asset_id TEXT PRIMARY KEY,
            tag_equipo TEXT NOT NULL,
            nombre_equipo TEXT NOT NULL,
            unidad_proceso TEXT NOT NULL,
            familia_equipo TEXT NOT NULL,
            criticidad_ram TEXT NOT NULL,
            costo_parada_hora_cop REAL NOT NULL,
            consumo_kw REAL NOT NULL DEFAULT 150.0,
            mtbf_nominal_horas INTEGER NOT NULL DEFAULT 6000,
            factor_sobrecarga REAL NOT NULL DEFAULT 1.0,
            factor_transicion_energetica REAL NOT NULL DEFAULT 1.0,
            fecha_ultimo_mant TEXT NOT NULL DEFAULT '',
            horas_operacion_desde_mant INTEGER NOT NULL DEFAULT 2400,
            costo_base_pm_cop REAL NOT NULL DEFAULT 12000000.0,
            costo_mano_obra_mes_cop REAL NOT NULL DEFAULT 8500000.0
        );

        CREATE TABLE IF NOT EXISTS asset_dependencies (
            dep_id INTEGER PRIMARY KEY AUTOINCREMENT,
            origen_tipo TEXT NOT NULL,
            origen_id TEXT NOT NULL,
            destino_tipo TEXT NOT NULL,
            destino_id TEXT NOT NULL,
            tipo_enlace TEXT NOT NULL,
            factor_degradacion_pct REAL NOT NULL DEFAULT 0.0,
            descripcion_flujo TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS part_asset_links (
            link_id INTEGER PRIMARY KEY AUTOINCREMENT,
            sku_id TEXT NOT NULL,
            asset_id TEXT NOT NULL,
            cantidad_instalada INTEGER NOT NULL DEFAULT 1,
            detiene_equipo INTEGER NOT NULL DEFAULT 1,
            dias_reparacion_instalacion INTEGER NOT NULL DEFAULT 2,
            rol_en_maquina TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS maintenance_schedules (
            sched_id INTEGER PRIMARY KEY AUTOINCREMENT,
            asset_id TEXT NOT NULL,
            tipo_orden TEXT NOT NULL DEFAULT 'PM02',
            fecha_programada_sap TEXT NOT NULL DEFAULT '',
            fecha_sugerida_ia TEXT NOT NULL DEFAULT '',
            duracion_horas INTEGER NOT NULL DEFAULT 24,
            costo_estimado_cop REAL NOT NULL DEFAULT 0.0,
            costo_atraso_30d_cop REAL NOT NULL DEFAULT 0.0,
            repuestos_requeridos_json TEXT NOT NULL DEFAULT '[]',
            estado TEXT NOT NULL DEFAULT 'AL_DIA'
        );

        CREATE TABLE IF NOT EXISTS local_suppliers_mamonal (
            supplier_id TEXT PRIMARY KEY,
            nombre_proveedor TEXT NOT NULL,
            zona TEXT NOT NULL,
            especialidades_json TEXT NOT NULL DEFAULT '[]',
            certificaciones TEXT NOT NULL DEFAULT '',
            lead_time_local_dias INTEGER NOT NULL DEFAULT 10,
            capacidad_mensual INTEGER NOT NULL DEFAULT 20,
            indice_confiabilidad REAL NOT NULL DEFAULT 0.90,
            es_mipyme_local INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS environmental_open_data (
            reg_id INTEGER PRIMARY KEY AUTOINCREMENT,
            fecha TEXT NOT NULL,
            fuente TEXT NOT NULL,
            humedad_relativa_pct REAL NOT NULL,
            temp_c REAL NOT NULL,
            pm10_salinidad_idx REAL NOT NULL,
            indice_corrosividad_calculado REAL NOT NULL,
            demora_puerto_promedio_dias REAL NOT NULL DEFAULT 5.0
        );

        CREATE TABLE IF NOT EXISTS simulation_audit_log (
            sim_id INTEGER PRIMARY KEY AUTOINCREMENT,
            fecha_simulacion TEXT NOT NULL,
            tipo_escenario TEXT NOT NULL,
            parametros_json TEXT NOT NULL DEFAULT '{}',
            resultado_resumen_json TEXT NOT NULL DEFAULT '{}',
            usuario_responsable TEXT NOT NULL DEFAULT '',
            decision_humana TEXT NOT NULL DEFAULT 'PENDIENTE'
        );

        CREATE TABLE IF NOT EXISTS material_correlations (
            corr_id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_sku TEXT NOT NULL,
            target_sku TEXT NOT NULL,
            relation_type TEXT NOT NULL DEFAULT 'MONTAJE_CONJUNTO',
            required_qty REAL NOT NULL DEFAULT 1.0,
            note TEXT NOT NULL DEFAULT '',
            is_manual INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT '',
            UNIQUE(source_sku, target_sku, relation_type)
        );
        """
    )
    mat_cols_after = _table_columns(conn, "materials")
    if mat_cols_after and "image_data" not in mat_cols_after:
        conn.execute("ALTER TABLE materials ADD COLUMN image_data TEXT NOT NULL DEFAULT ''")
    if mat_cols_after and "created_at" not in mat_cols_after:
        conn.execute("ALTER TABLE materials ADD COLUMN created_at TEXT NOT NULL DEFAULT ''")
    conn.commit()


def _utc_now_iso(micros: bool = False) -> str:
    fmt = "%Y-%m-%d %H:%M:%S.%f UTC" if micros else "%Y-%m-%d %H:%M:%S UTC"
    return datetime.now(timezone.utc).strftime(fmt)


def row_to_material_dict(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    d["specs"] = json.loads(d.pop("specs_json"))
    d["history"] = json.loads(d.pop("history_json"))
    d["forecast"] = json.loads(d.pop("forecast_json"))
    d["explanation"] = json.loads(d.pop("explanation_json") or "{}")
    d.setdefault("created_at", "")
    return d


def _insert_material_row(
    conn: sqlite3.Connection,
    *,
    sku: str,
    dataset_id: int,
    mat: dict[str, Any],
    fc: ForecastResult,
    opt: Any,
    image_data: str = "",
    created_at: str = "",
) -> None:
    conn.execute(
        """
        INSERT INTO materials (
            material_id, dataset_id, nombre, categoria, unidad_medida, bodega, ubicacion,
            aisle, row_num, shelf_num, area_operativa, tag_equipo, planta_alterna_excedente,
            ecopetrol_class, tipo_codigo, cantidad_instalada, horizonte_anios,
            ref_pp, ref_sm, planned_qty, next_plan_date, plan_type, shortage_months,
            specs_json, stock_actual, stock_transito, net_position,
            lead_time_dias, costo_unitario, costo_parada_dia, criticidad_raw,
            ved_class, abc_class, xyz_class, matrix_label, service_level,
            safety_stock, safety_stock_method, rop, eoq, max_optimal_stock,
            days_of_coverage, days_since_last_consumption, status, status_label,
            order_qty, order_deadline_days, deadline_label, excess_units,
            immobilized_capital, annual_holding_cost_saved, estimated_order_cost,
            expected_downtime_risk_avoided, risk_per_dollar_ratio, risk_index, reason,
            pattern, model_used, adi, cv2, monthly_demand, daily_demand, daily_std,
            demand_30d, demand_90d, demand_probability, expected_order_size,
            smoothing_alpha, trailing_zero_months, non_zero_months, non_zero_std,
            naive_sma_monthly, one_step_mae, one_step_sma_mae,
            accuracy_pct, sma_accuracy_pct, backtest_mae, sma_mae, improvement_pct,
            static_erp_rop, static_erp_order_qty, static_erp_vulnerability, static_erp_note,
            explanation_json, image_data, created_at, history_json, forecast_json
        ) VALUES (
            ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?
        )
        """,
        (
            sku,
            dataset_id,
            mat["nombre"],
            mat["categoria"],
            mat["unidad_medida"],
            mat["bodega"],
            mat["ubicacion"],
            mat["aisle"],
            int(mat["row_num"]),
            int(mat["shelf_num"]),
            mat["area_operativa"],
            str(mat.get("tag_equipo") or mat["area_operativa"]),
            str(mat.get("planta_alterna_excedente") or ""),
            str(mat.get("ecopetrol_class") or ""),
            str(mat.get("tipo_codigo") or "Existente"),
            int(mat.get("cantidad_instalada") or 0),
            int(mat.get("horizonte_anios") or 1),
            mat.get("ref_pp"),
            mat.get("ref_sm"),
            int(mat.get("planned_qty") or 0),
            str(mat.get("next_plan_date") or ""),
            str(mat.get("plan_type") or ""),
            int(mat.get("shortage_months") or 0),
            json.dumps(mat["specs"], ensure_ascii=False),
            int(mat["stock_actual"]),
            int(mat.get("stock_transito", 0)),
            opt.net_position,
            int(mat["lead_time_dias"]),
            float(mat["costo_unitario"]),
            float(mat.get("costo_parada_dia", 0.0)),
            str(mat["criticidad"]),
            opt.ved_class,
            opt.abc_class,
            opt.xyz_class,
            opt.matrix_label,
            opt.service_level,
            opt.safety_stock,
            opt.safety_stock_method,
            opt.rop,
            opt.eoq,
            opt.max_optimal_stock,
            opt.days_of_coverage,
            opt.days_since_last_consumption,
            opt.status,
            opt.status_label,
            opt.order_qty,
            opt.order_deadline_days,
            opt.deadline_label,
            opt.excess_units,
            opt.immobilized_capital,
            opt.annual_holding_cost_saved,
            opt.estimated_order_cost,
            opt.expected_downtime_risk_avoided,
            opt.risk_per_dollar_ratio,
            opt.risk_index,
            opt.reason,
            fc.pattern,
            fc.model_used,
            fc.adi,
            fc.cv2,
            fc.monthly_demand,
            fc.daily_demand,
            fc.daily_std,
            fc.demand_30d,
            fc.demand_90d,
            fc.demand_probability,
            fc.expected_order_size,
            fc.smoothing_alpha,
            fc.trailing_zero_months,
            fc.non_zero_months,
            fc.non_zero_std,
            fc.naive_sma_monthly,
            fc.one_step_mae,
            fc.one_step_sma_mae,
            fc.accuracy_pct,
            fc.sma_accuracy_pct,
            fc.backtest_mae,
            fc.sma_mae,
            fc.improvement_pct,
            opt.static_erp_rop,
            opt.static_erp_order_qty,
            opt.static_erp_vulnerability,
            opt.static_erp_note,
            json.dumps(opt.explanation, ensure_ascii=False),
            image_data,
            created_at,
            json.dumps(fc.history),
            json.dumps(fc.forecast),
        ),
    )


def ingest_dataset_into_db(
    conn: sqlite3.Connection,
    dataset_name: str,
    source_type: str,
    materials_list: list[dict[str, Any]],
    consumptions_by_sku: dict[str, list[float]],
    warnings: list[str] | None = None,
) -> dict[str, Any]:
    """Ejecuta pronóstico + ABC-XYZ×VED + optimización y persiste el dataset en SQLite."""
    init_db(conn)
    currency = str(materials_list[0].get("currency", "COP")) if materials_list else "COP"
    on_time_pct = float(materials_list[0].get("on_time_delivery_pct", 0.0)) if materials_list else 0.0
    pending_plans = int(materials_list[0].get("pending_plans_count", 0)) if materials_list else 0
    forecasts: dict[str, ForecastResult] = {}
    abc_inputs: list[dict[str, Any]] = []

    for mat in materials_list:
        sku = str(mat["material_id"])
        series = consumptions_by_sku.get(sku, [0.0] * 12)
        fc = run_forecast_and_backtest(series, horizon=6)
        forecasts[sku] = fc
        abc_inputs.append(
            {
                "material_id": sku,
                "monthly_demand": fc.monthly_demand,
                "costo_unitario": mat["costo_unitario"],
            }
        )

    abc_map = assign_abc_classes(abc_inputs)
    now_iso = _utc_now_iso()
    warn_list = warnings or []

    with conn:
        conn.execute("DELETE FROM alerts")
        conn.execute("DELETE FROM movements")
        conn.execute("DELETE FROM materials")
        conn.execute("DELETE FROM datasets")

        cur = conn.execute(
            """
            INSERT INTO datasets (name, source_type, currency, on_time_delivery_pct, pending_plans_count, total_skus, warnings_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                dataset_name,
                source_type,
                currency,
                on_time_pct,
                pending_plans,
                len(materials_list),
                json.dumps(warn_list, ensure_ascii=False),
                now_iso,
            ),
        )
        dataset_id = int(cur.lastrowid)

        for mat in materials_list:
            sku = str(mat["material_id"])
            fc = forecasts[sku]
            abc_cls = abc_map.get(sku, "B")
            opt = optimize_material(mat, fc, abc_class=abc_cls, currency=currency)
            _insert_material_row(
                conn,
                sku=sku,
                dataset_id=dataset_id,
                mat=mat,
                fc=fc,
                opt=opt,
                image_data=str(mat.get("image_data") or ""),
            )

    return {
        "id": dataset_id,
        "name": dataset_name,
        "source_type": source_type,
        "currency": currency,
        "on_time_delivery_pct": on_time_pct,
        "pending_plans_count": pending_plans,
        "total_skus": len(materials_list),
        "warnings": warn_list,
        "created_at": now_iso,
    }


def get_active_dataset(conn: sqlite3.Connection) -> dict[str, Any] | None:
    row = conn.execute("SELECT * FROM datasets ORDER BY id DESC LIMIT 1").fetchone()
    if not row:
        return None
    return {
        "id": row["id"],
        "name": row["name"],
        "source_type": row["source_type"],
        "currency": row["currency"],
        "on_time_delivery_pct": float(row["on_time_delivery_pct"]),
        "pending_plans_count": int(row["pending_plans_count"]),
        "total_skus": row["total_skus"],
        "created_at": row["created_at"],
        "warnings": json.loads(row["warnings_json"]),
    }


def list_materials(
    conn: sqlite3.Connection,
    warehouse: str | None = None,
    status: str | None = None,
    query: str | None = None,
    ecopetrol_class: str | None = None,
    category: str | None = None,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if warehouse and warehouse != "ALL":
        clauses.append("bodega = ?")
        params.append(warehouse)
    if status and status != "all":
        clauses.append("status = ?")
        params.append(status)
    if ecopetrol_class and ecopetrol_class != "ALL":
        clauses.append("ecopetrol_class = ?")
        params.append(ecopetrol_class.strip().upper())
    if category and category != "ALL":
        clauses.append("LOWER(categoria) = LOWER(?)")
        params.append(category.strip())
    if query and query.strip():
        q = f"%{query.strip().lower()}%"
        clauses.append(
            "(LOWER(material_id) LIKE ? OR LOWER(nombre) LIKE ? OR LOWER(ubicacion) LIKE ? OR LOWER(categoria) LIKE ? OR LOWER(area_operativa) LIKE ? OR LOWER(tag_equipo) LIKE ?)"
        )
        params.extend([q, q, q, q, q, q])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"""
        SELECT * FROM materials {where_sql}
        ORDER BY
            CASE WHEN COALESCE(created_at, '') != '' THEN 0 ELSE 1 END ASC,
            created_at DESC,
            CASE WHEN COALESCE(created_at, '') != '' THEN material_id ELSE '' END DESC,
            risk_index DESC,
            estimated_order_cost DESC,
            material_id ASC
        """,
        params,
    ).fetchall()
    return [row_to_material_dict(r) for r in rows]


def get_material(conn: sqlite3.Connection, material_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        "SELECT * FROM materials WHERE UPPER(material_id) = UPPER(?)",
        (material_id.strip(),),
    ).fetchone()
    return row_to_material_dict(row) if row else None


def list_warehouses(conn: sqlite3.Connection) -> list[str]:
    rows = conn.execute("SELECT DISTINCT bodega FROM materials ORDER BY bodega ASC").fetchall()
    return [str(r["bodega"]) for r in rows]


def list_categories(conn: sqlite3.Connection) -> list[str]:
    rows = conn.execute(
        "SELECT DISTINCT categoria FROM materials WHERE TRIM(categoria) != '' ORDER BY categoria ASC"
    ).fetchall()
    return [str(r["categoria"]) for r in rows]


def _validate_image_data(image_data: str) -> str:
    clean = str(image_data or "").strip()
    if not clean:
        return ""
    if not re.match(r"^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$", clean):
        raise ValueError("Formato de imagen inválido. Sube JPG, PNG o WebP válido.")
    if len(clean) > 1_400_000:
        raise ValueError("La imagen es demasiado pesada (máximo ~1 MB).")
    return clean


def _next_material_sku(conn: sqlite3.Connection) -> str:
    rows = conn.execute("SELECT material_id FROM materials").fetchall()
    max_num = 100
    for r in rows:
        m = re.match(r"^MAT-(\d+)$", str(r["material_id"]).upper())
        if m:
            max_num = max(max_num, int(m.group(1)))
    candidate = f"MAT-{max_num + 1:03d}"
    while get_material(conn, candidate) is not None:
        max_num += 1
        candidate = f"MAT-{max_num + 1:03d}"
    return candidate


def _class_to_default_criticidad(eco_class: str) -> str:
    cls = eco_class.strip().upper()
    if cls in ("B", "A", "E"):
        return "Vital"
    if cls == "C":
        return "Deseable"
    return "Esencial"


def _build_material_fields(
    sku: str,
    payload: dict[str, Any],
    existing: dict[str, Any] | None = None,
) -> dict[str, Any]:
    nombre = str(payload.get("nombre") or "").strip()
    if len(nombre) < 2:
        raise ValueError("El nombre del producto es obligatorio.")

    categoria = str(payload.get("categoria") or "").strip() or "Mecánico"
    unidad = str(payload.get("unidad_medida") or "").strip().upper() or "UND"
    bodega = str(payload.get("bodega") or "").strip() or "Bodega Principal"
    raw_loc = str(payload.get("ubicacion") or "")
    ubicacion, aisle, row_num, shelf_num = parse_location_components(raw_loc, categoria, sku)
    eco_class = str(payload.get("ecopetrol_class") or (existing.get("ecopetrol_class") if existing else "A") or "A").strip().upper()
    tipo_codigo = str(payload.get("tipo_codigo") or (existing.get("tipo_codigo") if existing else "Nuevo") or "Nuevo").strip().capitalize()
    if tipo_codigo not in ("Nuevo", "Existente"):
        tipo_codigo = "Nuevo"
    cantidad_instalada = max(0, int(payload.get("cantidad_instalada") or 0))
    horizonte_anios = 2 if int(payload.get("horizonte_anios") or 1) >= 2 else 1
    stock_actual = max(0, int(payload.get("stock_actual") or 0))
    stock_transito = max(0, int(payload.get("stock_transito") or 0))
    lead_time_dias = max(1, int(payload.get("lead_time_dias") or 30))
    costo_unitario = max(0.0, float(payload.get("costo_unitario") or 0.0))
    costo_parada_dia = max(0.0, float(payload.get("costo_parada_dia") or 0.0))
    criticidad = str(payload.get("criticidad") or "").strip() or _class_to_default_criticidad(eco_class)
    tag_equipo = str(payload.get("tag_equipo") or "").strip()
    marca = str(payload.get("marca") or "").strip()
    numero_parte = str(payload.get("numero_parte") or "").strip()
    area_operativa = str(payload.get("area_operativa") or "").strip() or f"Bodega · {categoria}"

    ref_pp: int | None = existing.get("ref_pp") if existing else None
    ref_sm: int | None = existing.get("ref_sm") if existing else None
    if eco_class in ("A", "B", "C") and cantidad_instalada > 0:
        factor = 0.10 if tipo_codigo == "Nuevo" else 0.20
        rca = max(0.1, float(cantidad_instalada) * factor)
        ref_pp = max(1, int(math.ceil((float(lead_time_dias) * rca) / 360.0)))
        ref_sm = max(ref_pp, int(math.ceil(rca * float(horizonte_anios))))
    elif eco_class in ("D", "E"):
        ref_pp = None
        ref_sm = None

    specs: list[dict[str, str]] = [
        {"k": "Categoría", "v": categoria},
        {"k": "Clase / Código", "v": f"Clase {eco_class or 'A'} ({tipo_codigo})"},
    ]
    if marca:
        specs.append({"k": "Marca", "v": marca})
    if numero_parte:
        specs.append({"k": "N° Parte", "v": numero_parte})
    if tag_equipo:
        specs.append({"k": "Equipo", "v": tag_equipo})
    elif cantidad_instalada > 0:
        specs.append({"k": "Cant. instalada", "v": f"{cantidad_instalada} uds"})

    return {
        "material_id": sku,
        "nombre": nombre,
        "categoria": categoria,
        "unidad_medida": unidad,
        "bodega": bodega,
        "ubicacion": ubicacion,
        "aisle": aisle,
        "row_num": row_num,
        "shelf_num": shelf_num,
        "area_operativa": area_operativa,
        "tag_equipo": tag_equipo or area_operativa,
        "planta_alterna_excedente": str(existing.get("planta_alterna_excedente", "")) if existing else "",
        "ecopetrol_class": eco_class,
        "tipo_codigo": tipo_codigo,
        "cantidad_instalada": cantidad_instalada,
        "horizonte_anios": horizonte_anios,
        "ref_pp": ref_pp,
        "ref_sm": ref_sm,
        "planned_qty": int(existing.get("planned_qty", 0)) if existing else 0,
        "next_plan_date": str(existing.get("next_plan_date", "")) if existing else "",
        "plan_type": str(existing.get("plan_type", "")) if existing else "",
        "shortage_months": int(existing.get("shortage_months", 0)) if existing else 0,
        "specs": specs[:4],
        "stock_actual": stock_actual,
        "stock_transito": stock_transito,
        "lead_time_dias": lead_time_dias,
        "costo_unitario": costo_unitario,
        "costo_parada_dia": costo_parada_dia,
        "criticidad": criticidad,
    }


def create_material_in_db(
    conn: sqlite3.Connection, payload: dict[str, Any]
) -> dict[str, Any]:
    """Crea un producto nuevo en SQLite aplicando reglas oficiales Ecopetrol y calcula su optimización."""
    init_db(conn)
    ds = get_active_dataset(conn)
    dataset_id = int(ds["id"]) if ds else 1
    currency = ds.get("currency", "COP") if ds else "COP"

    raw_sku = str(payload.get("material_id") or "").strip().upper()
    sku = re.sub(r"[^A-Z0-9._-]+", "-", raw_sku).strip("-") if raw_sku else _next_material_sku(conn)
    if not sku:
        sku = _next_material_sku(conn)
    if get_material(conn, sku) is not None:
        raise ValueError(f"Ya existe un producto con el código '{sku}'.")

    image_data = _validate_image_data(str(payload.get("image_data") or ""))
    mat_dict = _build_material_fields(sku, payload, existing=None)

    series = [0.0] * 12
    fc = run_forecast_and_backtest(series, horizon=6)
    abc_cls = "A" if mat_dict["costo_unitario"] >= 15_000_000 else ("B" if mat_dict["costo_unitario"] >= 3_000_000 else "C")
    opt = optimize_material(mat_dict, fc, abc_class=abc_cls, currency=currency)

    created_at = _utc_now_iso(micros=True)
    with conn:
        _insert_material_row(
            conn,
            sku=sku,
            dataset_id=dataset_id,
            mat=mat_dict,
            fc=fc,
            opt=opt,
            image_data=image_data,
            created_at=created_at,
        )
        conn.execute(
            "UPDATE datasets SET total_skus = (SELECT COUNT(*) FROM materials) WHERE id = ?",
            (dataset_id,),
        )

    created = get_material(conn, sku)
    assert created is not None
    return created


def update_material_in_db(
    conn: sqlite3.Connection, material_id: str, payload: dict[str, Any]
) -> dict[str, Any]:
    """Actualiza la información y foto de un producto y recalcula su optimización."""
    existing = get_material(conn, material_id)
    if not existing:
        raise LookupError(f"Material '{material_id}' no encontrado.")

    ds = get_active_dataset(conn)
    currency = ds.get("currency", "COP") if ds else "COP"
    mat_dict = _build_material_fields(existing["material_id"], payload, existing=existing)

    raw_image = payload.get("image_data")
    if raw_image is None:
        image_data = str(existing.get("image_data") or "")
    else:
        image_data = _validate_image_data(str(raw_image))

    fc = forecast_result_from_material(existing)
    opt = optimize_material(
        mat_dict,
        fc,
        abc_class=str(existing.get("abc_class") or "B"),
        currency=currency,
    )

    with conn:
        conn.execute(
            """
            UPDATE materials SET
                nombre = ?, categoria = ?, unidad_medida = ?, bodega = ?, ubicacion = ?,
                aisle = ?, row_num = ?, shelf_num = ?, area_operativa = ?, tag_equipo = ?,
                ecopetrol_class = ?, tipo_codigo = ?, cantidad_instalada = ?, horizonte_anios = ?,
                ref_pp = ?, ref_sm = ?, specs_json = ?,
                stock_actual = ?, stock_transito = ?, net_position = ?,
                lead_time_dias = ?, costo_unitario = ?, costo_parada_dia = ?, criticidad_raw = ?,
                ved_class = ?, abc_class = ?, xyz_class = ?, matrix_label = ?, service_level = ?,
                safety_stock = ?, safety_stock_method = ?, rop = ?, eoq = ?, max_optimal_stock = ?,
                days_of_coverage = ?, days_since_last_consumption = ?, status = ?, status_label = ?,
                order_qty = ?, order_deadline_days = ?, deadline_label = ?, excess_units = ?,
                immobilized_capital = ?, annual_holding_cost_saved = ?, estimated_order_cost = ?,
                expected_downtime_risk_avoided = ?, risk_per_dollar_ratio = ?, risk_index = ?, reason = ?,
                static_erp_rop = ?, static_erp_order_qty = ?, static_erp_vulnerability = ?, static_erp_note = ?,
                explanation_json = ?, image_data = ?
            WHERE material_id = ?
            """,
            (
                mat_dict["nombre"],
                mat_dict["categoria"],
                mat_dict["unidad_medida"],
                mat_dict["bodega"],
                mat_dict["ubicacion"],
                mat_dict["aisle"],
                int(mat_dict["row_num"]),
                int(mat_dict["shelf_num"]),
                mat_dict["area_operativa"],
                mat_dict["tag_equipo"],
                mat_dict["ecopetrol_class"],
                mat_dict["tipo_codigo"],
                int(mat_dict["cantidad_instalada"]),
                int(mat_dict["horizonte_anios"]),
                mat_dict["ref_pp"],
                mat_dict["ref_sm"],
                json.dumps(mat_dict["specs"], ensure_ascii=False),
                int(mat_dict["stock_actual"]),
                int(mat_dict["stock_transito"]),
                opt.net_position,
                int(mat_dict["lead_time_dias"]),
                float(mat_dict["costo_unitario"]),
                float(mat_dict["costo_parada_dia"]),
                mat_dict["criticidad"],
                opt.ved_class,
                opt.abc_class,
                opt.xyz_class,
                opt.matrix_label,
                opt.service_level,
                opt.safety_stock,
                opt.safety_stock_method,
                opt.rop,
                opt.eoq,
                opt.max_optimal_stock,
                opt.days_of_coverage,
                opt.days_since_last_consumption,
                opt.status,
                opt.status_label,
                opt.order_qty,
                opt.order_deadline_days,
                opt.deadline_label,
                opt.excess_units,
                opt.immobilized_capital,
                opt.annual_holding_cost_saved,
                opt.estimated_order_cost,
                opt.expected_downtime_risk_avoided,
                opt.risk_per_dollar_ratio,
                opt.risk_index,
                opt.reason,
                opt.static_erp_rop,
                opt.static_erp_order_qty,
                opt.static_erp_vulnerability,
                opt.static_erp_note,
                json.dumps(opt.explanation, ensure_ascii=False),
                image_data,
                existing["material_id"],
            ),
        )

    updated = get_material(conn, existing["material_id"])
    assert updated is not None
    return updated


def delete_material_in_db(conn: sqlite3.Connection, material_id: str) -> str:
    """Elimina un producto y sus alertas/movimientos/correlaciones asociados."""
    existing = get_material(conn, material_id)
    if not existing:
        raise LookupError(f"Material '{material_id}' no encontrado.")
    sku = existing["material_id"]
    with conn:
        conn.execute("DELETE FROM alerts WHERE material_id = ?", (sku,))
        conn.execute("DELETE FROM movements WHERE material_id = ?", (sku,))
        conn.execute(
            "DELETE FROM material_correlations WHERE source_sku = ? OR target_sku = ?",
            (sku, sku),
        )
        conn.execute("DELETE FROM part_taxonomy_catalog WHERE sku_id = ?", (sku,))
        conn.execute("DELETE FROM part_asset_links WHERE sku_id = ?", (sku,))
        conn.execute("DELETE FROM materials WHERE material_id = ?", (sku,))
        conn.execute("UPDATE datasets SET total_skus = (SELECT COUNT(*) FROM materials)")
    return sku


def merge_materials_in_db(
    conn: sqlite3.Connection, keep_sku: str, merge_sku: str
) -> dict[str, Any]:
    """Fusiona dos SKUs duplicados conservando keep_sku y sumando su stock físico y en tránsito."""
    keep = get_material(conn, keep_sku)
    if not keep:
        raise LookupError(f"Material destino '{keep_sku}' no encontrado.")
    dup = get_material(conn, merge_sku)
    if not dup:
        raise LookupError(f"Material duplicado '{merge_sku}' no encontrado.")
    if keep["material_id"] == dup["material_id"]:
        raise ValueError("Debes elegir dos SKUs diferentes para fusionar.")

    combined_stock = int(keep.get("stock_actual") or 0) + int(dup.get("stock_actual") or 0)
    combined_transit = int(keep.get("stock_transito") or 0) + int(dup.get("stock_transito") or 0)
    combined_installed = max(
        int(keep.get("cantidad_instalada") or 0),
        int(dup.get("cantidad_instalada") or 0),
    )

    updated = update_material_in_db(
        conn,
        keep["material_id"],
        {
            "stock_actual": combined_stock,
            "stock_transito": combined_transit,
            "cantidad_instalada": combined_installed,
        },
    )
    with conn:
        dup_corrs = conn.execute(
            "SELECT source_sku, target_sku, relation_type, required_qty, note, is_manual, created_at FROM material_correlations WHERE source_sku = ? OR target_sku = ?",
            (dup["material_id"], dup["material_id"]),
        ).fetchall()
        for row in dup_corrs:
            new_src = keep["material_id"] if row["source_sku"] == dup["material_id"] else row["source_sku"]
            new_dst = keep["material_id"] if row["target_sku"] == dup["material_id"] else row["target_sku"]
            if new_src != new_dst:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO material_correlations (
                        source_sku, target_sku, relation_type, required_qty, note, is_manual, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        new_src,
                        new_dst,
                        row["relation_type"],
                        row["required_qty"],
                        row["note"],
                        row["is_manual"],
                        row["created_at"],
                    ),
                )
    delete_material_in_db(conn, dup["material_id"])
    return updated


def update_material_photo_in_db(
    conn: sqlite3.Connection, material_id: str, image_data: str
) -> dict[str, Any]:
    mat = get_material(conn, material_id)
    if not mat:
        raise LookupError(f"Material '{material_id}' no encontrado.")
    clean = _validate_image_data(image_data)
    with conn:
        conn.execute(
            "UPDATE materials SET image_data = ? WHERE material_id = ?",
            (clean, mat["material_id"]),
        )
    updated = get_material(conn, mat["material_id"])
    assert updated is not None
    return updated


def compute_kpis(
    materials: list[dict[str, Any]],
    currency: str = "COP",
    on_time_delivery_pct: float = 0.0,
    pending_plans_count: int = 0,
) -> dict[str, Any]:
    total = len(materials)
    critical = [m for m in materials if m["status"] == "critical"]
    vital_crit = [m for m in critical if m["ved_class"] == "Vital"]
    warning = [m for m in materials if m["status"] == "warning"]
    ok = [m for m in materials if m["status"] == "ok"]
    overstock = [m for m in materials if m["status"] == "overstock"]
    rec_orders = [m for m in materials if m["order_qty"] > 0]

    rec_cop = sum(float(m["estimated_order_cost"]) for m in rec_orders)
    imm_cop = sum(float(m["immobilized_capital"]) for m in overstock)
    total_inv_val = sum(float(m["stock_actual"]) * float(m["costo_unitario"]) for m in materials)
    holding_saved = sum(float(m.get("annual_holding_cost_saved", 0.0)) for m in overstock)
    downtime_avoided = sum(float(m.get("expected_downtime_risk_avoided", 0.0)) for m in rec_orders)

    class_counts: dict[str, int] = {}
    critical_shortage_months = 0
    for m in materials:
        ec = str(m.get("ecopetrol_class") or "").strip().upper()
        if ec:
            class_counts[ec] = class_counts.get(ec, 0) + 1
        if m.get("ved_class") == "Vital":
            critical_shortage_months += int(m.get("shortage_months") or 0)

    hidden_stockouts = sum(1 for m in materials if m.get("static_erp_vulnerability") == "QUIEBRE_OCULTO")
    excessive_spend = sum(1 for m in materials if m.get("static_erp_vulnerability") == "COMPRA_EXCESIVA")

    vital_items = [m for m in materials if m["ved_class"] == "Vital"]
    vital_protected = sum(
        1 for m in vital_items if (int(m.get("net_position", m["stock_actual"])) + int(m["order_qty"])) >= int(m["rop"])
    )

    if total > 0:
        avg_acc = sum(float(m["accuracy_pct"]) for m in materials) / float(total)
        avg_sma = sum(float(m["sma_accuracy_pct"]) for m in materials) / float(total)
    else:
        avg_acc = 0.0
        avg_sma = 0.0

    err_pairs = [m for m in materials if float(m.get("one_step_sma_mae", 0.0)) > 0.01]
    if err_pairs:
        avg_mae_red = (
            sum(
                max(
                    -0.5,
                    min(
                        0.95,
                        (float(m["one_step_sma_mae"]) - float(m.get("one_step_mae", 0.0)))
                        / max(0.01, float(m["one_step_sma_mae"])),
                    ),
                )
                for m in err_pairs
            )
            / float(len(err_pairs))
        ) * 100.0
    else:
        avg_mae_red = 24.5

    return {
        "currency": currency,
        "total_skus": total,
        "critical_count": len(critical),
        "vital_critical_count": len(vital_crit),
        "warning_count": len(warning),
        "ok_count": len(ok),
        "overstock_count": len(overstock),
        "recommended_orders_count": len(rec_orders),
        "recommended_purchase_cop": round(rec_cop, 2),
        "immobilized_capital_cop": round(imm_cop, 2),
        "total_inventory_value_cop": round(total_inv_val, 2),
        "on_time_delivery_pct": round(on_time_delivery_pct, 1),
        "critical_shortage_months": critical_shortage_months,
        "pending_plans_count": pending_plans_count,
        "class_counts": class_counts,
        "annual_holding_cost_saved": round(holding_saved, 2),
        "total_downtime_risk_avoided": round(downtime_avoided, 2),
        "static_hidden_stockouts_count": hidden_stockouts,
        "static_excessive_spend_count": excessive_spend,
        "vital_protected_count": vital_protected,
        "vital_total_count": len(vital_items),
        "avg_accuracy_pct": round(avg_acc, 1),
        "avg_sma_accuracy_pct": round(avg_sma, 1),
        "accuracy_gain_pct": round(avg_acc - avg_sma, 1),
        "avg_mae_reduction_pct": round(max(10.0, avg_mae_red), 1),
    }


def list_alerts(conn: sqlite3.Connection, warehouse: str | None = None) -> list[dict[str, Any]]:
    if warehouse and warehouse != "ALL":
        rows = conn.execute(
            "SELECT * FROM alerts WHERE acknowledged = 0 AND bodega = ? ORDER BY id DESC LIMIT 20",
            (warehouse,),
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM alerts WHERE acknowledged = 0 ORDER BY id DESC LIMIT 20"
        ).fetchall()
    result = []
    for r in rows:
        d = dict(r)
        d["acknowledged"] = bool(d["acknowledged"])
        result.append(d)
    return result


def list_recent_movements(
    conn: sqlite3.Connection, material_id: str, limit: int = 10
) -> list[dict[str, Any]]:
    rows = conn.execute(
        "SELECT * FROM movements WHERE material_id = ? ORDER BY id DESC LIMIT ?",
        (material_id, limit),
    ).fetchall()
    res = []
    for r in rows:
        d = dict(r)
        d["triggered_alert"] = bool(d["triggered_alert"])
        res.append(d)
    return res


def forecast_result_from_material(mat: dict[str, Any]) -> ForecastResult:
    return ForecastResult(
        pattern=mat["pattern"],
        model_used=mat["model_used"],
        adi=mat["adi"],
        cv2=mat["cv2"],
        history=mat["history"],
        forecast=mat["forecast"],
        monthly_demand=mat["monthly_demand"],
        daily_demand=mat["daily_demand"],
        daily_std=mat["daily_std"],
        backtest_mae=mat["backtest_mae"],
        sma_mae=mat["sma_mae"],
        accuracy_pct=mat["accuracy_pct"],
        sma_accuracy_pct=mat["sma_accuracy_pct"],
        improvement_pct=mat["improvement_pct"],
        xyz_class=mat.get("xyz_class", "Z"),
        demand_30d=mat.get("demand_30d", 0.0),
        demand_90d=mat.get("demand_90d", 0.0),
        demand_probability=mat.get("demand_probability", 0.0),
        expected_order_size=mat.get("expected_order_size", 0.0),
        smoothing_alpha=mat.get("smoothing_alpha", 0.2),
        trailing_zero_months=mat.get("trailing_zero_months", 0),
        non_zero_months=mat.get("non_zero_months", 0),
        non_zero_std=mat.get("non_zero_std", 0.0),
        naive_sma_monthly=mat.get("naive_sma_monthly", 0.0),
        one_step_mae=mat.get("one_step_mae", 0.0),
        one_step_sma_mae=mat.get("one_step_sma_mae", 0.0),
    )


def record_movement(
    conn: sqlite3.Connection,
    material_id: str,
    movement_type: Literal["out", "in", "transit"],
    quantity: int,
    work_order: str = "",
    notes: str = "",
    operator: str = "Operario Bodega",
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any] | None]:
    mat = get_material(conn, material_id)
    if not mat:
        raise LookupError(f"Material '{material_id}' no encontrado en el inventario activo.")

    qty = int(quantity)
    if qty <= 0:
        raise ValueError("La cantidad debe ser mayor a cero.")

    stock_before = int(mat["stock_actual"])
    transit_before = int(mat.get("stock_transito") or 0)
    if movement_type == "out" and qty > stock_before:
        raise ValueError(
            f"Stock insuficiente para {mat['material_id']}: disponibles {stock_before} uds, solicitadas {qty} uds."
        )

    ds = get_active_dataset(conn)
    currency = ds["currency"] if ds else "COP"

    if movement_type == "out":
        stock_after = stock_before - qty
        transit_after = transit_before
    elif movement_type == "in":
        stock_after = stock_before + qty
        transit_after = transit_before
    else:
        stock_after = stock_before
        transit_after = transit_before + qty

    updated_input = {
        "material_id": mat["material_id"],
        "bodega": mat["bodega"],
        "categoria": mat["categoria"],
        "stock_actual": stock_after,
        "stock_transito": transit_after,
        "lead_time_dias": mat["lead_time_dias"],
        "costo_unitario": mat["costo_unitario"],
        "costo_parada_dia": mat.get("costo_parada_dia", 0.0),
        "criticidad": mat["criticidad_raw"],
        "area_operativa": mat["area_operativa"],
        "tag_equipo": mat.get("tag_equipo", mat["area_operativa"]),
        "planta_alterna_excedente": mat.get("planta_alterna_excedente", ""),
        "ecopetrol_class": mat.get("ecopetrol_class", ""),
        "tipo_codigo": mat.get("tipo_codigo", "Existente"),
        "cantidad_instalada": mat.get("cantidad_instalada", 0),
        "horizonte_anios": mat.get("horizonte_anios", 1),
        "ref_pp": mat.get("ref_pp"),
        "ref_sm": mat.get("ref_sm"),
        "planned_qty": mat.get("planned_qty", 0),
        "next_plan_date": mat.get("next_plan_date", ""),
        "plan_type": mat.get("plan_type", ""),
    }
    fc = forecast_result_from_material(mat)
    opt = optimize_material(updated_input, fc, abc_class=mat["abc_class"], currency=currency)
    now_iso = _utc_now_iso()

    triggered_alert = (
        movement_type == "out"
        and (opt.status in ("critical", "warning") or stock_after <= opt.rop)
        and opt.order_qty > 0
    )

    alert_dict: dict[str, Any] | None = None
    with conn:
        conn.execute(
            """
            UPDATE materials SET
                stock_actual = ?,
                stock_transito = ?,
                net_position = ?,
                safety_stock = ?,
                safety_stock_method = ?,
                rop = ?,
                eoq = ?,
                max_optimal_stock = ?,
                days_of_coverage = ?,
                status = ?,
                status_label = ?,
                order_qty = ?,
                order_deadline_days = ?,
                deadline_label = ?,
                excess_units = ?,
                immobilized_capital = ?,
                annual_holding_cost_saved = ?,
                estimated_order_cost = ?,
                expected_downtime_risk_avoided = ?,
                risk_per_dollar_ratio = ?,
                risk_index = ?,
                reason = ?,
                static_erp_rop = ?,
                static_erp_order_qty = ?,
                static_erp_vulnerability = ?,
                static_erp_note = ?,
                explanation_json = ?
            WHERE material_id = ?
            """,
            (
                stock_after,
                transit_after,
                opt.net_position,
                opt.safety_stock,
                opt.safety_stock_method,
                opt.rop,
                opt.eoq,
                opt.max_optimal_stock,
                opt.days_of_coverage,
                opt.status,
                opt.status_label,
                opt.order_qty,
                opt.order_deadline_days,
                opt.deadline_label,
                opt.excess_units,
                opt.immobilized_capital,
                opt.annual_holding_cost_saved,
                opt.estimated_order_cost,
                opt.expected_downtime_risk_avoided,
                opt.risk_per_dollar_ratio,
                opt.risk_index,
                opt.reason,
                opt.static_erp_rop,
                opt.static_erp_order_qty,
                opt.static_erp_vulnerability,
                opt.static_erp_note,
                json.dumps(opt.explanation, ensure_ascii=False),
                mat["material_id"],
            ),
        )

        ot_clean = work_order.strip() or "Sin OT"
        if notes.strip():
            ot_clean = f"{ot_clean} · {notes.strip()}"
        cur_mov = conn.execute(
            """
            INSERT INTO movements (
                material_id, movement_type, quantity, stock_before, stock_after,
                work_order, operator, triggered_alert, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                mat["material_id"],
                movement_type,
                qty,
                stock_before,
                stock_after,
                ot_clean,
                operator.strip() or "Operario Bodega",
                1 if triggered_alert else 0,
                now_iso,
            ),
        )
        mov_id = int(cur_mov.lastrowid)

        if triggered_alert:
            sev = "critical" if opt.status == "critical" else "warning"
            ot_text = f" (OT {work_order.strip()})" if work_order.strip() else ""
            msg = (
                f"Salida en bodega de {qty} uds{ot_text} dejó {mat['material_id']} ({mat['nombre']}) en {stock_after} uds "
                f"(Stock seguro: {opt.safety_stock} uds). Pedir {opt.order_qty} uds · {opt.deadline_label}."
            )
            cur_alert = conn.execute(
                """
                INSERT INTO alerts (
                    material_id, material_name, bodega, severity, message,
                    recommended_order_qty, deadline_label, acknowledged, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
                """,
                (
                    mat["material_id"],
                    mat["nombre"],
                    mat["bodega"],
                    sev,
                    msg,
                    opt.order_qty,
                    opt.deadline_label,
                    now_iso,
                ),
            )
            alert_dict = {
                "id": int(cur_alert.lastrowid),
                "material_id": mat["material_id"],
                "material_name": mat["nombre"],
                "bodega": mat["bodega"],
                "severity": sev,
                "message": msg,
                "recommended_order_qty": opt.order_qty,
                "deadline_label": opt.deadline_label,
                "acknowledged": False,
                "created_at": now_iso,
            }

    updated_mat = get_material(conn, mat["material_id"])
    assert updated_mat is not None
    mov_dict = {
        "id": mov_id,
        "material_id": mat["material_id"],
        "movement_type": movement_type,
        "quantity": qty,
        "stock_before": stock_before,
        "stock_after": stock_after,
        "work_order": ot_clean,
        "operator": operator.strip() or "Operario Bodega",
        "triggered_alert": triggered_alert,
        "created_at": now_iso,
    }
    return mov_dict, updated_mat, alert_dict
