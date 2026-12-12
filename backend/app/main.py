"""API REST FastAPI para Repuestos a Tiempo + Motor KRONOS MRO (Ecopetrol / Econova)."""
from __future__ import annotations

from contextlib import asynccontextmanager
import json
import os
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from app.db import (
    compute_kpis,
    create_material_in_db,
    delete_material_in_db,
    forecast_result_from_material,
    get_active_dataset,
    get_connection,
    get_db_path,
    get_material,
    ingest_dataset_into_db,
    init_db,
    list_alerts,
    list_categories,
    list_materials,
    list_recent_movements,
    list_warehouses,
    merge_materials_in_db,
    record_movement,
    update_material_in_db,
    update_material_photo_in_db,
)
from app.schemas import (
    AssistantQueryRequest,
    AssistantQueryResponse,
    DashboardResponse,
    DatasetInspectResponse,
    FontumiActionResponse,
    FontumiAssistantItem,
    FontumiCallRecord,
    FontumiCallRequest,
    FontumiConfigResponse,
    FontumiConfigUpdateRequest,
    GraphAuditRequest,
    GraphFailureRequest,
    GraphWhatIfRequest,
    LoginRequest,
    LoginResponse,
    MaterialCorrelationCreateRequest,
    MaterialCreateRequest,
    MaterialCreateResponse,
    MaterialDetailResponse,
    MaterialMergeRequest,
    MaterialMergeResponse,
    MaterialPhotoUpdateRequest,
    MaterialSummary,
    MaterialUpdateRequest,
    MovementCreateRequest,
    MovementCreateResponse,
    MovementImpactResponse,
    OverstockResponse,
    SimulationAuditRecord,
    TelegramActionResponse,
    TelegramConfigResponse,
    TelegramConfigUpdateRequest,
    TelegramDetectRequest,
    TelegramNotifyRequest,
    UserProfile,
    WhatIfItemSimulation,
    WhatIfRequest,
    WhatIfResponse,
)
from app.services.assistant import answer_query, get_assistant_status
from app.services.auth import (
    authenticate_user,
    extract_token_from_headers,
    get_user_by_token,
    revoke_token,
)
from app.services.blob_sync import (
    begin_request_sync_scope,
    end_request_sync_scope,
    is_blob_sync_enabled,
    last_pull_confirmed_missing,
    push_db_to_blob,
)
from app.services.data_loader import inspect_uploaded_files, parse_and_build_dataset
from app.services.exporter import export_purchase_orders_csv, export_purchase_orders_xlsx
from app.services.fontumi import (
    fetch_fontumi_assistants,
    fetch_fontumi_calls,
    get_fontumi_settings,
    handle_kronos_mcp_request,
    notify_critical_call_fontumi,
    save_fontumi_settings,
    trigger_fontumi_call,
)
from app.services.impact_graph import (
    build_operational_graph,
    create_material_correlation,
    delete_material_correlation,
    ensure_material_correlations_seeded,
    list_simulation_audits,
    record_simulation_audit,
    run_graph_what_if,
    seed_correlations_for_sku,
    simulate_cascade_failure,
)
from app.services.optimizer import (
    apply_knapsack_budget,
    evaluate_movement_impact,
    optimize_material,
)
from app.services.telegram import (
    detect_telegram_chat_id,
    format_critical_summary_message,
    format_low_stock_message,
    get_telegram_settings,
    notify_low_stock_telegram,
    save_telegram_settings,
    send_telegram_message,
    try_auto_resolve_chat_id,
)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DATA_DIR = REPO_ROOT / "data"
FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"


def load_demo_dataset_if_needed(
    force: bool = False, prefer_official: bool | None = None
) -> dict:
    conn = get_connection()
    is_pg = bool(getattr(conn, "is_postgres", False))
    try:
        if is_pg:
            conn.execute("SELECT pg_advisory_lock(948272)")
        init_db(conn)
        official_xlsx = DATA_DIR / "Hackathon_Datos_Reto_de_Bodegas.xlsx"
        if prefer_official is None:
            use_official = official_xlsx.exists() and not bool(
                os.environ.get("PYTEST_CURRENT_TEST")
            )
        else:
            use_official = prefer_official and official_xlsx.exists()

        existing = get_active_dataset(conn)
        if existing and not force:
            if not (use_official and existing.get("source_type") == "demo"):
                return existing

        if use_official:
            materials, series_map, warnings = parse_and_build_dataset(
                official_xlsx.read_bytes(), official_xlsx.name
            )
            res = ingest_dataset_into_db(
                conn,
                dataset_name="Base Oficial Ecopetrol · Reto Bodegas (100 SKUs · A/B/C/D/E)",
                source_type="official",
                materials_list=materials,
                consumptions_by_sku=series_map,
                warnings=warnings,
            )
            ensure_material_correlations_seeded(conn, force_reseed=True)
            if force or not is_blob_sync_enabled() or last_pull_confirmed_missing():
                push_db_to_blob(get_db_path())
            return res

        cat_csv = DATA_DIR / "demo_ecopetrol_catalogo.csv"
        cons_csv = DATA_DIR / "demo_ecopetrol_consumos.csv"
        if not cat_csv.exists():
            from data.generate_demo_dataset import generate_files

            generate_files(DATA_DIR)

        cat_bytes = cat_csv.read_bytes()
        cons_bytes = cons_csv.read_bytes() if cons_csv.exists() else None
        materials, series_map, warnings = parse_and_build_dataset(
            cat_bytes,
            cat_csv.name,
            cons_bytes,
            cons_csv.name if cons_csv.exists() else None,
        )
        res = ingest_dataset_into_db(
            conn,
            dataset_name="Dataset Demostrativo Ecopetrol (24 SKUs · 3 Bodegas)",
            source_type="demo",
            materials_list=materials,
            consumptions_by_sku=series_map,
            warnings=warnings,
        )
        ensure_material_correlations_seeded(conn, force_reseed=True)
        if force or not is_blob_sync_enabled() or last_pull_confirmed_missing():
            push_db_to_blob(get_db_path())
        return res
    finally:
        if is_pg:
            try:
                conn.execute("SELECT pg_advisory_unlock(948272)")
                conn.commit()
            except Exception:
                pass
        conn.close()


def _guard_admin_if_token_present(
    authorization: str | None, x_session_token: str | None
) -> None:
    token = extract_token_from_headers(authorization, x_session_token)
    if not token:
        return
    conn = get_connection()
    try:
        user = get_user_by_token(conn, token)
        if user and user["role"] != "admin":
            raise HTTPException(
                status_code=403,
                detail="Operación restringida al perfil Planificador / Administrador (Ecopetrol).",
            )
    finally:
        conn.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_demo_dataset_if_needed(force=False)
    yield


app = FastAPI(
    title="Repuestos a Tiempo · Ecopetrol S.A. / Red Econova",
    description="Plataforma MRO prescriptiva con cuantiles compuestos, Knapsack presupuestal y Bodega QR.",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


_READONLY_POST_PATHS = {
    "/api/auth/login",
    "/api/auth/logout",
    "/api/assistant/query",
    "/api/what-if",
    "/api/graph/what-if",
    "/api/graph/simulate-failure",
    "/api/telegram/detect-chat",
    "/api/telegram/test",
    "/api/fontumi/call",
    "/api/dataset/inspect",
}


@app.middleware("http")
async def sync_vercel_blob_after_write(request: Request, call_next):
    is_api = request.url.path.startswith("/api/")
    scope_token = begin_request_sync_scope() if is_api else None
    try:
        response = await call_next(request)
        if is_api:
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
            response.headers["Pragma"] = "no-cache"
        if (
            request.method in ("POST", "PUT", "PATCH", "DELETE")
            and response.status_code < 400
            and is_api
            and request.url.path not in _READONLY_POST_PATHS
        ):
            push_db_to_blob(get_db_path())
        return response
    finally:
        if scope_token is not None:
            end_request_sync_scope(scope_token)


@app.post("/api/auth/login", response_model=LoginResponse)
def auth_login(payload: LoginRequest) -> LoginResponse:
    conn = get_connection()
    try:
        init_db(conn)
        session = authenticate_user(conn, payload.username, payload.password)
        if not session:
            raise HTTPException(
                status_code=401,
                detail="Usuario o contraseña incorrectos. Usa 'admin' o 'usuario' (clave: 12345678).",
            )
        return LoginResponse(**session)
    finally:
        conn.close()


@app.get("/api/auth/me", response_model=UserProfile)
def auth_me(
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> UserProfile:
    token = extract_token_from_headers(authorization, x_session_token)
    if not token:
        raise HTTPException(status_code=401, detail="Sesión no iniciada.")
    conn = get_connection()
    try:
        user = get_user_by_token(conn, token)
        if not user:
            raise HTTPException(status_code=401, detail="Token de sesión inválido o expirado.")
        return UserProfile(**user)
    finally:
        conn.close()


@app.post("/api/auth/logout")
def auth_logout(
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> dict:
    token = extract_token_from_headers(authorization, x_session_token)
    conn = get_connection()
    try:
        revoked = revoke_token(conn, token)
        return {"ok": True, "revoked": revoked}
    finally:
        conn.close()


@app.get("/api/health")
def health() -> dict:
    conn = get_connection()
    try:
        init_db(conn)
        ds = get_active_dataset(conn)
        return {"status": "ok", "dataset": ds}
    finally:
        conn.close()


@app.get("/api/dashboard", response_model=DashboardResponse)
def get_dashboard(
    warehouse: str = Query(default="ALL"),
    status: str = Query(default="all"),
    q: str = Query(default=""),
    ecopetrol_class: str = Query(default="ALL"),
    category: str = Query(default="ALL"),
) -> DashboardResponse:
    conn = get_connection()
    try:
        ds = get_active_dataset(conn)
        if not ds:
            ds = load_demo_dataset_if_needed(force=True)
        warehouses = list_warehouses(conn)
        categories = list_categories(conn)
        wh_all_mats = list_materials(conn, warehouse=warehouse)
        filtered_mats = list_materials(
            conn,
            warehouse=warehouse,
            status=status,
            query=q,
            ecopetrol_class=ecopetrol_class,
            category=category,
        )
        kpis = compute_kpis(
            wh_all_mats,
            currency=ds.get("currency", "COP"),
            on_time_delivery_pct=float(ds.get("on_time_delivery_pct", 0.0)),
            pending_plans_count=int(ds.get("pending_plans_count", 0)),
        )
        alerts = list_alerts(conn, warehouse=warehouse)
        return DashboardResponse(
            dataset=ds,
            warehouses=warehouses,
            categories=categories,
            selected_warehouse=warehouse,
            kpis=kpis,
            materials=filtered_mats,
            alerts=alerts,
        )
    finally:
        conn.close()


@app.post("/api/materials", response_model=MaterialCreateResponse)
def create_material(
    payload: MaterialCreateRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> MaterialCreateResponse:
    token = extract_token_from_headers(authorization, x_session_token)
    conn = get_connection()
    try:
        init_db(conn)
        if token:
            user = get_user_by_token(conn, token)
            if not user:
                raise HTTPException(status_code=401, detail="Sesión inválida o expirada.")
        ds = get_active_dataset(conn)
        if not ds:
            load_demo_dataset_if_needed(force=True)
            ds = get_active_dataset(conn)
        currency = ds.get("currency", "COP") if ds else "COP"
        created = create_material_in_db(conn, payload.model_dump())
        seed_correlations_for_sku(conn, created["material_id"])
        all_mats = list_materials(conn)
        warehouses = list_warehouses(conn)
        categories = list_categories(conn)
        kpis = compute_kpis(
            all_mats,
            currency=currency,
            on_time_delivery_pct=float(ds.get("on_time_delivery_pct", 0.0)) if ds else 0.0,
            pending_plans_count=int(ds.get("pending_plans_count", 0)) if ds else 0,
        )
        return MaterialCreateResponse(
            material=MaterialSummary(**created),
            kpis=kpis,
            warehouses=warehouses,
            categories=categories,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        conn.close()


@app.put("/api/materials/{sku}", response_model=MaterialCreateResponse)
def update_material(
    sku: str,
    payload: MaterialUpdateRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> MaterialCreateResponse:
    token = extract_token_from_headers(authorization, x_session_token)
    conn = get_connection()
    try:
        if token:
            user = get_user_by_token(conn, token)
            if not user:
                raise HTTPException(status_code=401, detail="Sesión inválida o expirada.")
        ds = get_active_dataset(conn)
        currency = ds.get("currency", "COP") if ds else "COP"
        updated = update_material_in_db(conn, sku, payload.model_dump())
        all_mats = list_materials(conn)
        kpis = compute_kpis(
            all_mats,
            currency=currency,
            on_time_delivery_pct=float(ds.get("on_time_delivery_pct", 0.0)) if ds else 0.0,
            pending_plans_count=int(ds.get("pending_plans_count", 0)) if ds else 0,
        )
        return MaterialCreateResponse(
            material=MaterialSummary(**updated),
            kpis=kpis,
            warehouses=list_warehouses(conn),
            categories=list_categories(conn),
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        conn.close()


@app.post("/api/materials/merge", response_model=MaterialMergeResponse)
def merge_materials(
    payload: MaterialMergeRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> MaterialMergeResponse:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        kept = merge_materials_in_db(conn, payload.keep_sku, payload.merge_sku)
        return MaterialMergeResponse(
            ok=True,
            kept_material=kept,
            merged_sku=payload.merge_sku,
            detail=f"SKU {payload.merge_sku} fusionado sobre {kept['material_id']} (stock acumulado: {kept['stock_actual']} uds).",
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        conn.close()


@app.delete("/api/materials/{sku}")
def delete_material(
    sku: str,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> dict:
    token = extract_token_from_headers(authorization, x_session_token)
    conn = get_connection()
    try:
        if token:
            user = get_user_by_token(conn, token)
            if not user:
                raise HTTPException(status_code=401, detail="Sesión inválida o expirada.")
        deleted_sku = delete_material_in_db(conn, sku)
        return {
            "ok": True,
            "deleted_sku": deleted_sku,
            "warehouses": list_warehouses(conn),
            "categories": list_categories(conn),
        }
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    finally:
        conn.close()


@app.patch("/api/materials/{sku}/photo", response_model=MaterialSummary)
def update_material_photo(
    sku: str,
    payload: MaterialPhotoUpdateRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> MaterialSummary:
    token = extract_token_from_headers(authorization, x_session_token)
    conn = get_connection()
    try:
        if token:
            user = get_user_by_token(conn, token)
            if not user:
                raise HTTPException(status_code=401, detail="Sesión inválida o expirada.")
        updated = update_material_photo_in_db(conn, sku, payload.image_data)
        return MaterialSummary(**updated)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        conn.close()


@app.get("/api/materials/{sku}", response_model=MaterialDetailResponse)
def get_material_detail(sku: str) -> MaterialDetailResponse:
    conn = get_connection()
    try:
        mat = get_material(conn, sku)
        if not mat:
            raise HTTPException(status_code=404, detail=f"Repuesto '{sku}' no encontrado.")
        movs = list_recent_movements(conn, mat["material_id"], limit=12)
        return MaterialDetailResponse(material=mat, recent_movements=movs)
    finally:
        conn.close()


@app.get("/api/materials/{sku}/impact", response_model=MovementImpactResponse)
def get_material_impact(
    sku: str,
    mode: Literal["out", "in"] = Query(default="out"),
    qty: int = Query(default=1, ge=1, le=100000),
) -> MovementImpactResponse:
    conn = get_connection()
    try:
        mat = get_material(conn, sku)
        if not mat:
            raise HTTPException(status_code=404, detail=f"Repuesto '{sku}' no encontrado.")
        impact = evaluate_movement_impact(mat, mode=mode, qty=qty)
        return MovementImpactResponse(**impact.__dict__)
    finally:
        conn.close()


@app.post("/api/movements", response_model=MovementCreateResponse)
def create_movement(payload: MovementCreateRequest) -> MovementCreateResponse:
    conn = get_connection()
    try:
        ds = get_active_dataset(conn)
        currency = ds.get("currency", "COP") if ds else "COP"
        mov, updated_mat, alert = record_movement(
            conn,
            material_id=payload.material_id,
            movement_type=payload.movement_type,
            quantity=payload.quantity,
            work_order=payload.work_order,
            notes=payload.notes,
            operator=payload.operator,
        )
        all_mats = list_materials(conn, warehouse=updated_mat["bodega"])
        kpis = compute_kpis(all_mats, currency=currency)
        tg_res = {"sent": False, "detail": ""}
        fm_res = {"called": False, "detail": ""}
        if payload.movement_type == "out" and (
            alert is not None or updated_mat.get("status") in ("critical", "warning")
        ):
            tg_res = notify_low_stock_telegram(
                conn,
                updated_mat,
                alert=alert,
                movement=mov,
                currency=currency,
            )
            fm_res = notify_critical_call_fontumi(
                conn,
                updated_mat,
                alert=alert,
                movement=mov,
                currency=currency,
            )
        return MovementCreateResponse(
            movement=mov,
            updated_material=updated_mat,
            alert_created=alert,
            kpis=kpis,
            telegram_notified=bool(tg_res.get("sent")),
            telegram_detail=str(tg_res.get("detail") or ""),
            fontumi_called=bool(fm_res.get("called")),
            fontumi_detail=str(fm_res.get("detail") or ""),
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        conn.close()


@app.post("/api/alerts/{alert_id}/ack")
def acknowledge_alert(alert_id: int) -> dict:
    conn = get_connection()
    try:
        with conn:
            cur = conn.execute("UPDATE alerts SET acknowledged = 1 WHERE id = ?", (alert_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Alerta no encontrada.")
        return {"ok": True, "alert_id": alert_id}
    finally:
        conn.close()


@app.post("/api/what-if", response_model=WhatIfResponse)
def run_what_if(payload: WhatIfRequest) -> WhatIfResponse:
    conn = get_connection()
    try:
        ds = get_active_dataset(conn)
        currency = ds.get("currency", "COP") if ds else "COP"
        mats = list_materials(conn, warehouse=payload.warehouse or "ALL")
        if not mats:
            raise HTTPException(status_code=404, detail="No hay materiales para simular.")

        raw_sim_rows: list[dict] = []
        base_crit = 0
        sim_crit = 0
        base_cop = 0.0

        for m in mats:
            if m["status"] == "critical":
                base_crit += 1
            base_cop += float(m["estimated_order_cost"])

            fc = forecast_result_from_material(m)
            opt_sim = optimize_material(
                {
                    "material_id": m["material_id"],
                    "bodega": m["bodega"],
                    "categoria": m["categoria"],
                    "stock_actual": m["stock_actual"],
                    "stock_transito": m.get("stock_transito", 0),
                    "lead_time_dias": m["lead_time_dias"],
                    "costo_unitario": m["costo_unitario"],
                    "costo_parada_dia": m.get("costo_parada_dia", 0.0),
                    "criticidad": m["criticidad_raw"],
                    "area_operativa": m["area_operativa"],
                    "tag_equipo": m.get("tag_equipo", m["area_operativa"]),
                    "planta_alterna_excedente": m.get("planta_alterna_excedente", ""),
                    "ecopetrol_class": m.get("ecopetrol_class", ""),
                    "tipo_codigo": m.get("tipo_codigo", "Existente"),
                    "cantidad_instalada": m.get("cantidad_instalada", 0),
                    "horizonte_anios": m.get("horizonte_anios", 1),
                    "ref_pp": m.get("ref_pp"),
                    "ref_sm": m.get("ref_sm"),
                    "planned_qty": m.get("planned_qty", 0),
                    "next_plan_date": m.get("next_plan_date", ""),
                    "plan_type": m.get("plan_type", ""),
                },
                fc,
                abc_class=m["abc_class"],
                delay_days=payload.delay_days,
                service_level_delta=payload.service_level_delta,
                demand_multiplier=payload.demand_multiplier,
                vital_service_level=payload.vital_service_level,
                currency=currency,
            )
            if opt_sim.status == "critical":
                sim_crit += 1

            new_lt = max(2, m["lead_time_dias"] + payload.delay_days)
            summary = (
                f"Con lead time de {new_lt} días y demanda x{payload.demand_multiplier:.2f}, "
                f"el ROP pasa de {m['rop']} a {opt_sim.rop} uds y el stock seguro de {m['safety_stock']} a {opt_sim.safety_stock} uds. "
                + (
                    f"Pedido sugerido: {opt_sim.order_qty} uds ({opt_sim.deadline_label})."
                    if opt_sim.order_qty > 0
                    else "Cobertura suficiente sin pedido inmediato."
                )
            )
            raw_sim_rows.append(
                {
                    "material_id": m["material_id"],
                    "nombre": m["nombre"],
                    "ved_class": opt_sim.ved_class,
                    "unit_cost": m["costo_unitario"],
                    "base_rop": m["rop"],
                    "sim_rop": opt_sim.rop,
                    "base_safety_stock": m["safety_stock"],
                    "sim_safety_stock": opt_sim.safety_stock,
                    "base_order_qty": m["order_qty"],
                    "sim_order_qty": opt_sim.order_qty,
                    "sim_order_cost": opt_sim.estimated_order_cost,
                    "base_status": m["status"],
                    "sim_status": opt_sim.status,
                    "sim_status_label": opt_sim.status_label,
                    "sim_deadline_label": opt_sim.deadline_label,
                    "sim_risk_index": opt_sim.risk_index,
                    "expected_downtime_risk_avoided": opt_sim.expected_downtime_risk_avoided,
                    "risk_per_dollar_ratio": opt_sim.risk_per_dollar_ratio,
                    "delta_order_cost": round(opt_sim.estimated_order_cost - m["estimated_order_cost"], 2),
                    "summary": summary,
                }
            )

        budgeted_rows, budget_meta = apply_knapsack_budget(raw_sim_rows, payload.budget_cap)

        sim_items: list[WhatIfItemSimulation] = []
        selected_item: WhatIfItemSimulation | None = None
        for row in budgeted_rows:
            clean_row = {k: v for k, v in row.items() if k != "unit_cost"}
            item_sim = WhatIfItemSimulation(**clean_row)
            sim_items.append(item_sim)
            if payload.material_id and row["material_id"].upper() == payload.material_id.strip().upper():
                selected_item = item_sim

        top_impacted = sorted(
            sim_items,
            key=lambda x: (abs(x.delta_order_cost), x.sim_risk_index),
            reverse=True,
        )[:5]

        return WhatIfResponse(
            delay_days=payload.delay_days,
            service_level_delta=payload.service_level_delta,
            demand_multiplier=payload.demand_multiplier,
            vital_service_level=payload.vital_service_level,
            budget_cap=payload.budget_cap,
            simulated_critical_count=sim_crit,
            base_critical_count=base_crit,
            simulated_purchase_cop=budget_meta["unconstrained_total"],
            approved_purchase_cop=budget_meta["approved_total"],
            base_purchase_cop=round(base_cop, 2),
            budget_cut_count=budget_meta["budget_cut_count"],
            total_downtime_risk_avoided=budget_meta["approved_downtime_risk_avoided"],
            item_result=selected_item,
            top_impacted=top_impacted,
            simulated_items=sim_items,
        )
    finally:
        conn.close()


@app.get("/api/overstock", response_model=OverstockResponse)
def get_overstock(warehouse: str = Query(default="ALL")) -> OverstockResponse:
    conn = get_connection()
    try:
        over = list_materials(conn, warehouse=warehouse, status="overstock")
        over.sort(key=lambda m: m["immobilized_capital"], reverse=True)
        total_cop = sum(float(m["immobilized_capital"]) for m in over)
        return OverstockResponse(
            total_overstock_skus=len(over),
            total_immobilized_cop=round(total_cop, 2),
            items=over,
        )
    finally:
        conn.close()


@app.get("/api/assistant/status")
def assistant_status() -> dict:
    return get_assistant_status()


@app.get("/api/telegram/config", response_model=TelegramConfigResponse)
def telegram_get_config() -> TelegramConfigResponse:
    conn = get_connection()
    try:
        return TelegramConfigResponse(**get_telegram_settings(conn, include_secret=False))
    finally:
        conn.close()


@app.post("/api/telegram/config", response_model=TelegramConfigResponse)
def telegram_update_config(
    payload: TelegramConfigUpdateRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> TelegramConfigResponse:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        updated = save_telegram_settings(
            conn,
            bot_token=payload.bot_token,
            chat_id=payload.chat_id,
            enabled=payload.enabled,
            notify_on_warning=payload.notify_on_warning,
        )
        return TelegramConfigResponse(**updated)
    finally:
        conn.close()


@app.post("/api/telegram/detect-chat", response_model=TelegramActionResponse)
def telegram_detect_chat(
    payload: TelegramDetectRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> TelegramActionResponse:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        cfg = get_telegram_settings(conn, include_secret=True)
        token = payload.bot_token.strip() or cfg.get("bot_token", "")
        res = detect_telegram_chat_id(token)
        if res["ok"]:
            return TelegramActionResponse(
                ok=True,
                detail=f"Chat ID detectado correctamente: {res['chat_id']} ({res.get('chat_label', '')}).",
                chat_id=res["chat_id"],
                chat_label=str(res.get("chat_label", "")),
            )
        return TelegramActionResponse(ok=False, detail=str(res.get("error") or "No se detectó chat."))
    finally:
        conn.close()


@app.post("/api/telegram/test", response_model=TelegramActionResponse)
def telegram_send_test(
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> TelegramActionResponse:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        cfg = get_telegram_settings(conn, include_secret=True)
        if not cfg["configured"] and cfg.get("token_ready"):
            cfg = try_auto_resolve_chat_id(conn)
        if not cfg["configured"]:
            bot_u = cfg.get("bot_username") or "ecopetrol_hackabot"
            return TelegramActionResponse(
                ok=False,
                detail=f"Abre @{bot_u} en Telegram, envía /start y vuelve a pulsar Enviar Prueba o Detectar Chat ID.",
            )
        msg = (
            "✅ <b>Conexión verificada · KRONOS MRO</b>\n"
            "El bot de advertencias de stock bajo de <b>Repuestos a Tiempo</b> quedó conectado correctamente."
        )
        res = send_telegram_message(cfg["bot_token"], cfg["chat_id"], msg)
        if res["ok"]:
            return TelegramActionResponse(
                ok=True,
                detail="Mensaje de prueba enviado al chat de Telegram.",
                chat_id=cfg["chat_id"],
            )
        return TelegramActionResponse(ok=False, detail=str(res.get("error") or "Error enviando prueba."))
    finally:
        conn.close()


@app.post("/api/telegram/notify-low-stock", response_model=TelegramActionResponse)
def telegram_notify_low_stock(
    payload: TelegramNotifyRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> TelegramActionResponse:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        cfg = get_telegram_settings(conn, include_secret=True)
        if not cfg["configured"] and cfg.get("token_ready"):
            cfg = try_auto_resolve_chat_id(conn)
        if not cfg["configured"]:
            bot_u = cfg.get("bot_username") or "ecopetrol_hackabot"
            return TelegramActionResponse(
                ok=False,
                detail=f"Abre @{bot_u} en Telegram, envía /start y vuelve a pulsar Alertar Stock Bajo Ahora.",
            )
        ds = get_active_dataset(conn)
        currency = ds.get("currency", "COP") if ds else "COP"

        if payload.material_id:
            mat = get_material(conn, payload.material_id)
            if not mat:
                raise HTTPException(status_code=404, detail="Material no encontrado.")
            msg = format_low_stock_message(mat, currency=currency)
        else:
            mats = list_materials(conn, warehouse=payload.warehouse)
            msg = format_critical_summary_message(
                mats, warehouse=payload.warehouse, currency=currency
            )

        res = send_telegram_message(cfg["bot_token"], cfg["chat_id"], msg)
        if res["ok"]:
            return TelegramActionResponse(
                ok=True,
                detail="Alerta de stock bajo enviada al bot de Telegram.",
                chat_id=cfg["chat_id"],
            )
        return TelegramActionResponse(ok=False, detail=str(res.get("error") or "No se pudo enviar."))
    finally:
        conn.close()


@app.get("/api/fontumi/config", response_model=FontumiConfigResponse)
def fontumi_get_config() -> FontumiConfigResponse:
    conn = get_connection()
    try:
        return FontumiConfigResponse(**get_fontumi_settings(conn, include_secret=False))
    finally:
        conn.close()


@app.post("/api/fontumi/config", response_model=FontumiConfigResponse)
def fontumi_update_config(
    payload: FontumiConfigUpdateRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> FontumiConfigResponse:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        updated = save_fontumi_settings(
            conn,
            mcp_url=payload.mcp_url,
            access_token=payload.access_token,
            refresh_token=payload.refresh_token,
            client_id=payload.client_id,
            assistant_id=payload.assistant_id,
            assistant_name=payload.assistant_name,
            target_phone=payload.target_phone,
            advisor_phone=payload.advisor_phone,
            enabled=payload.enabled,
            auto_call_on_critical=payload.auto_call_on_critical,
            import_local_oauth=payload.import_local_oauth,
        )
        return FontumiConfigResponse(**updated)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        conn.close()


@app.get("/api/fontumi/assistants", response_model=list[FontumiAssistantItem])
def fontumi_list_assistants(
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> list[FontumiAssistantItem]:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        items = fetch_fontumi_assistants(conn)
        return [FontumiAssistantItem(**item) for item in items]
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        conn.close()


@app.get("/api/fontumi/calls", response_model=list[FontumiCallRecord])
def fontumi_list_calls(
    limit: int = Query(default=10, ge=1, le=50),
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> list[FontumiCallRecord]:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        items = fetch_fontumi_calls(conn, per_page=limit)
        return [FontumiCallRecord(**item) for item in items]
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        conn.close()


@app.post("/api/fontumi/call", response_model=FontumiActionResponse)
def fontumi_make_call(
    payload: FontumiCallRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> FontumiActionResponse:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        ds = get_active_dataset(conn)
        currency = ds.get("currency", "COP") if ds else "COP"
        mat = None
        if payload.material_id:
            mat = get_material(conn, payload.material_id)
            if not mat:
                raise HTTPException(status_code=404, detail="Material no encontrado.")
        res = trigger_fontumi_call(
            conn,
            phone_number=payload.phone_number,
            material=mat,
            assistant_id=payload.assistant_id,
            warehouse=payload.warehouse,
            currency=currency,
        )
        return FontumiActionResponse(
            ok=bool(res.get("ok")),
            detail=str(res.get("detail") or ""),
            call_id=res.get("call_id"),
            assistant_id=res.get("assistant_id"),
            phone_number=str(res.get("phone_number") or ""),
            variables=dict(res.get("variables") or {}),
        )
    finally:
        conn.close()


@app.get("/api/kronos-mcp")
def kronos_mcp_info() -> dict:
    return {
        "name": "KRONOS MRO Ecopetrol MCP Server",
        "transport": "streamable-http",
        "endpoint": "/api/kronos-mcp",
        "tools": ["get-critical-materials", "get-material-detail", "acknowledge-alert"],
    }


@app.post("/api/kronos-mcp")
async def kronos_mcp_rpc(request: Request) -> Response:
    try:
        body = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Payload JSON-RPC inválido.") from exc
    conn = get_connection()
    try:
        rpc_res = handle_kronos_mcp_request(conn, body)
        return Response(
            content=json.dumps(rpc_res, ensure_ascii=False),
            media_type="application/json; charset=utf-8",
        )
    finally:
        conn.close()


@app.get("/api/graph")
def get_operational_graph(
    warehouse: str = Query(default="ALL"),
    focus_sku: str = Query(default=""),
    relation_type: str = Query(default="ALL"),
    only_critical: bool = Query(default=False),
    delay_days: int = Query(default=0, ge=0, le=60),
    max_skus: int = Query(default=24, ge=4, le=60),
    # Parámetros heredados opcionales
    process_filter: str = Query(default="ALL"),
    only_frozen: bool = Query(default=False),
    corrosivity_index: float | None = Query(default=None, ge=0.15, le=0.45),
    service_level_target: float = Query(default=0.95, ge=0.85, le=0.999),
) -> dict:
    conn = get_connection()
    try:
        return build_operational_graph(
            conn,
            warehouse=warehouse,
            focus_sku=focus_sku,
            relation_type=relation_type,
            only_critical=only_critical,
            delay_days=delay_days,
            max_skus=max_skus,
            process_filter=process_filter,
            only_frozen=only_frozen,
            corrosivity_index=corrosivity_index,
            service_level_target=service_level_target,
        )
    finally:
        conn.close()


@app.post("/api/graph/correlations")
def post_graph_correlation(
    payload: MaterialCorrelationCreateRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> dict:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        row = create_material_correlation(
            conn,
            source_sku=payload.source_sku,
            target_sku=payload.target_sku,
            relation_type=payload.relation_type,
            required_qty=payload.required_qty,
            note=payload.note,
        )
        return {"ok": True, "correlation": row}
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        conn.close()


@app.delete("/api/graph/correlations/{corr_id}")
def delete_graph_correlation(
    corr_id: int,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> dict:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        deleted_id = delete_material_correlation(conn, corr_id)
        return {"ok": True, "deleted_corr_id": deleted_id}
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    finally:
        conn.close()


@app.post("/api/graph/what-if")
def post_graph_what_if(payload: GraphWhatIfRequest) -> dict:
    conn = get_connection()
    try:
        return run_graph_what_if(
            conn,
            delay_days=payload.delay_days,
            mount_qty=payload.mount_qty,
            focus_sku=payload.focus_sku,
            warehouse=payload.warehouse,
            relation_type=payload.relation_type,
            budget_cap=payload.budget_cap,
            corrosivity_index=payload.corrosivity_index,
            service_level_target=payload.service_level_target,
            process_filter=payload.process_filter,
        )
    finally:
        conn.close()


@app.post("/api/graph/simulate-failure")
def post_graph_simulate_failure(payload: GraphFailureRequest) -> dict:
    conn = get_connection()
    try:
        return simulate_cascade_failure(
            conn,
            node_id=payload.node_id,
            mount_qty=payload.mount_qty,
            delay_days=payload.delay_days,
            corrosivity_index=payload.corrosivity_index,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    finally:
        conn.close()


@app.get("/api/graph/audit-decisions", response_model=list[SimulationAuditRecord])
def get_graph_audit_decisions(limit: int = Query(default=50, ge=1, le=200)) -> list[SimulationAuditRecord]:
    conn = get_connection()
    try:
        items = list_simulation_audits(conn, limit=limit)
        return [SimulationAuditRecord(**item) for item in items]
    finally:
        conn.close()


@app.post("/api/graph/audit-decision")
def post_graph_audit_decision(
    payload: GraphAuditRequest,
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> dict:
    _guard_admin_if_token_present(authorization, x_session_token)
    conn = get_connection()
    try:
        return record_simulation_audit(
            conn,
            scenario_type=payload.scenario_type,
            params=payload.params,
            result_summary=payload.result_summary,
            responsible_user=payload.responsible_user,
            human_decision=payload.human_decision,
        )
    finally:
        conn.close()


@app.post("/api/assistant/query", response_model=AssistantQueryResponse)
def query_assistant(payload: AssistantQueryRequest) -> AssistantQueryResponse:
    conn = get_connection()
    try:
        res = answer_query(
            conn,
            question=payload.question,
            warehouse=payload.warehouse,
            history=[m.model_dump() for m in payload.history],
            user_role=payload.user_role,
        )
        return AssistantQueryResponse(**res)
    finally:
        conn.close()


@app.post("/api/dataset/inspect", response_model=DatasetInspectResponse)
async def inspect_dataset(
    catalog_file: UploadFile = File(...),
    consumptions_file: UploadFile | None = File(default=None),
) -> DatasetInspectResponse:
    cat_bytes = await catalog_file.read()
    cons_bytes = await consumptions_file.read() if consumptions_file else None
    try:
        info = inspect_uploaded_files(
            cat_bytes,
            catalog_file.filename or "catalogo.csv",
            cons_bytes,
            consumptions_file.filename if consumptions_file else None,
        )
        return DatasetInspectResponse(**info)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"No se pudo leer el archivo: {exc}") from exc


@app.post("/api/dataset/upload")
async def upload_dataset(
    catalog_file: UploadFile = File(...),
    consumptions_file: UploadFile | None = File(default=None),
    column_mapping_json: str = Form(default="{}"),
    dataset_name: str = Form(default=""),
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> dict:
    _guard_admin_if_token_present(authorization, x_session_token)
    cat_bytes = await catalog_file.read()
    cons_bytes = await consumptions_file.read() if consumptions_file else None
    try:
        mapping = json.loads(column_mapping_json) if column_mapping_json else {}
    except json.JSONDecodeError:
        mapping = {}

    try:
        materials, series_map, warnings = parse_and_build_dataset(
            cat_bytes,
            catalog_file.filename or "catalogo.csv",
            cons_bytes,
            consumptions_file.filename if consumptions_file else None,
            column_mapping=mapping,
        )
        if not materials:
            raise ValueError("El archivo no contiene filas válidas de materiales.")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Error procesando dataset: {exc}") from exc

    conn = get_connection()
    try:
        ds = ingest_dataset_into_db(
            conn,
            dataset_name=dataset_name.strip() or (catalog_file.filename or "Dataset Ecopetrol"),
            source_type="uploaded",
            materials_list=materials,
            consumptions_by_sku=series_map,
            warnings=warnings,
        )
        ensure_material_correlations_seeded(conn, force_reseed=True)
        return {"ok": True, "dataset": ds}
    finally:
        conn.close()


@app.post("/api/dataset/reset-demo")
def reset_demo(
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> dict:
    _guard_admin_if_token_present(authorization, x_session_token)
    ds = load_demo_dataset_if_needed(force=True, prefer_official=False)
    return {"ok": True, "dataset": ds}


@app.post("/api/dataset/load-official")
def load_official_dataset(
    authorization: str | None = Header(default=None),
    x_session_token: str | None = Header(default=None),
) -> dict:
    _guard_admin_if_token_present(authorization, x_session_token)
    official_xlsx = DATA_DIR / "Hackathon_Datos_Reto_de_Bodegas.xlsx"
    if not official_xlsx.exists():
        raise HTTPException(status_code=404, detail="Archivo oficial Hackathon_Datos_Reto_de_Bodegas.xlsx no encontrado.")
    ds = load_demo_dataset_if_needed(force=True, prefer_official=True)
    return {"ok": True, "dataset": ds}


@app.get("/api/export/purchase-orders")
def export_purchase_orders(
    format: Literal["xlsx", "csv"] = Query(default="xlsx"),
    warehouse: str = Query(default="ALL"),
    only_recommended: bool = Query(default=True),
) -> Response:
    conn = get_connection()
    try:
        ds = get_active_dataset(conn)
        currency = ds.get("currency", "COP") if ds else "COP"
        mats = list_materials(conn, warehouse=warehouse)
        if format == "csv":
            data = export_purchase_orders_csv(
                mats, only_recommended=only_recommended, currency=currency
            )
            return Response(
                content=data,
                media_type="text/csv; charset=utf-8",
                headers={
                    "Content-Disposition": 'attachment; filename="ecopetrol_preordenes_sap.csv"'
                },
            )
        data = export_purchase_orders_xlsx(
            mats, only_recommended=only_recommended, currency=currency
        )
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "Content-Disposition": 'attachment; filename="ecopetrol_preordenes_sap.xlsx"'
            },
        )
    finally:
        conn.close()


if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Endpoint no encontrado.")
        target = FRONTEND_DIST / full_path
        if full_path and target.is_file():
            return FileResponse(str(target))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
