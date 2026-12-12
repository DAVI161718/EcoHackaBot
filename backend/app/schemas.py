"""Esquemas Pydantic v2 compartidos por la API REST de Repuestos a Tiempo + KRONOS MRO."""
from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class SpecPair(BaseModel):
    k: str
    v: str


class ExplanationBlock(BaseModel):
    headline: str = ""
    why_model: str = ""
    why_quantity: str = ""
    consequence_if_ignored: str = ""
    transfer_suggestion: str | None = None
    formula_summary: str = ""


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class UserProfile(BaseModel):
    username: str
    role: Literal["admin", "warehouse"]
    display_name: str
    theme: Literal["ecopetrol", "econova"]


class LoginResponse(UserProfile):
    token: str


class MaterialSummary(BaseModel):
    material_id: str
    nombre: str
    categoria: str
    unidad_medida: str
    bodega: str
    ubicacion: str
    aisle: str
    row_num: int
    shelf_num: int
    area_operativa: str
    tag_equipo: str = ""
    planta_alterna_excedente: str = ""
    ecopetrol_class: str = ""
    tipo_codigo: str = "Existente"
    cantidad_instalada: int = 0
    horizonte_anios: int = 1
    ref_pp: int | None = None
    ref_sm: int | None = None
    planned_qty: int = 0
    next_plan_date: str = ""
    plan_type: str = ""
    shortage_months: int = 0
    specs: list[SpecPair]
    stock_actual: int
    stock_transito: int = 0
    net_position: int = 0
    lead_time_dias: int
    costo_unitario: float
    costo_parada_dia: float = 0.0
    criticidad_raw: str
    ved_class: str
    abc_class: str
    xyz_class: str = "Z"
    matrix_label: str
    service_level: float
    safety_stock: int
    safety_stock_method: str = ""
    rop: int
    eoq: int
    max_optimal_stock: int
    days_of_coverage: float
    days_since_last_consumption: int
    status: Literal["critical", "warning", "ok", "overstock"]
    status_label: str
    order_qty: int
    order_deadline_days: int
    deadline_label: str
    excess_units: int
    immobilized_capital: float
    annual_holding_cost_saved: float = 0.0
    estimated_order_cost: float
    expected_downtime_risk_avoided: float = 0.0
    risk_per_dollar_ratio: float = 0.0
    risk_index: int
    reason: str
    pattern: str
    model_used: str
    adi: float
    cv2: float
    monthly_demand: float
    daily_demand: float
    daily_std: float
    demand_30d: float = 0.0
    demand_90d: float = 0.0
    demand_probability: float = 0.0
    expected_order_size: float = 0.0
    smoothing_alpha: float = 0.2
    trailing_zero_months: int = 0
    non_zero_months: int = 0
    non_zero_std: float = 0.0
    naive_sma_monthly: float = 0.0
    one_step_mae: float = 0.0
    one_step_sma_mae: float = 0.0
    accuracy_pct: float
    sma_accuracy_pct: float
    backtest_mae: float
    sma_mae: float
    improvement_pct: float
    static_erp_rop: int = 0
    static_erp_order_qty: int = 0
    static_erp_vulnerability: str = "ALINEADO"
    static_erp_note: str = ""
    explanation: ExplanationBlock = Field(default_factory=ExplanationBlock)
    image_data: str = ""
    created_at: str = ""
    history: list[float]
    forecast: list[float]


class MovementRecord(BaseModel):
    id: int
    material_id: str
    movement_type: Literal["out", "in"]
    quantity: int
    stock_before: int
    stock_after: int
    work_order: str
    operator: str
    triggered_alert: bool
    created_at: str


class AlertRecord(BaseModel):
    id: int
    material_id: str
    material_name: str
    bodega: str
    severity: Literal["critical", "warning"]
    message: str
    recommended_order_qty: int
    deadline_label: str
    acknowledged: bool
    created_at: str


class DashboardKPIs(BaseModel):
    currency: str = "COP"
    total_skus: int
    critical_count: int
    vital_critical_count: int
    warning_count: int
    ok_count: int
    overstock_count: int
    recommended_orders_count: int
    recommended_purchase_cop: float
    immobilized_capital_cop: float
    total_inventory_value_cop: float = 0.0
    on_time_delivery_pct: float = 0.0
    critical_shortage_months: int = 0
    pending_plans_count: int = 0
    class_counts: dict[str, int] = Field(default_factory=dict)
    annual_holding_cost_saved: float = 0.0
    total_downtime_risk_avoided: float = 0.0
    static_hidden_stockouts_count: int = 0
    static_excessive_spend_count: int = 0
    vital_protected_count: int = 0
    vital_total_count: int = 0
    avg_accuracy_pct: float
    avg_sma_accuracy_pct: float
    accuracy_gain_pct: float
    avg_mae_reduction_pct: float = 0.0


class DatasetInfo(BaseModel):
    id: int
    name: str
    source_type: str
    currency: str = "COP"
    on_time_delivery_pct: float = 0.0
    pending_plans_count: int = 0
    total_skus: int
    created_at: str
    warnings: list[str] = Field(default_factory=list)


class DashboardResponse(BaseModel):
    dataset: DatasetInfo
    warehouses: list[str]
    categories: list[str] = Field(default_factory=list)
    selected_warehouse: str
    kpis: DashboardKPIs
    materials: list[MaterialSummary]
    alerts: list[AlertRecord]


class MaterialCreateRequest(BaseModel):
    material_id: str = ""
    nombre: str = Field(min_length=2, max_length=160)
    categoria: str = "Mecánico"
    unidad_medida: str = "UND"
    bodega: str = "Bodega Principal"
    ubicacion: str = ""
    area_operativa: str = ""
    tag_equipo: str = ""
    marca: str = ""
    numero_parte: str = ""
    ecopetrol_class: Literal["A", "B", "C", "D", "E", ""] = "A"
    tipo_codigo: Literal["Nuevo", "Existente"] = "Nuevo"
    cantidad_instalada: int = Field(default=10, ge=0, le=100000)
    horizonte_anios: int = Field(default=1, ge=1, le=2)
    stock_actual: int = Field(default=0, ge=0, le=1000000)
    stock_transito: int = Field(default=0, ge=0, le=1000000)
    lead_time_dias: int = Field(default=30, ge=1, le=365)
    costo_unitario: float = Field(default=1000000.0, ge=0.0)
    costo_parada_dia: float = Field(default=0.0, ge=0.0)
    criticidad: str = ""
    image_data: str = ""


class MaterialCreateResponse(BaseModel):
    material: MaterialSummary
    kpis: DashboardKPIs
    warehouses: list[str]
    categories: list[str]


class MaterialUpdateRequest(BaseModel):
    nombre: str = Field(min_length=2, max_length=160)
    categoria: str = "Mecánico"
    unidad_medida: str = "UND"
    bodega: str = "Bodega Principal"
    ubicacion: str = ""
    area_operativa: str = ""
    tag_equipo: str = ""
    marca: str = ""
    numero_parte: str = ""
    ecopetrol_class: Literal["A", "B", "C", "D", "E", ""] = "A"
    tipo_codigo: Literal["Nuevo", "Existente"] = "Nuevo"
    cantidad_instalada: int = Field(default=10, ge=0, le=100000)
    horizonte_anios: int = Field(default=1, ge=1, le=2)
    stock_actual: int = Field(default=0, ge=0, le=1000000)
    stock_transito: int = Field(default=0, ge=0, le=1000000)
    lead_time_dias: int = Field(default=30, ge=1, le=365)
    costo_unitario: float = Field(default=1000000.0, ge=0.0)
    costo_parada_dia: float = Field(default=0.0, ge=0.0)
    criticidad: str = ""
    image_data: str | None = None


class MaterialPhotoUpdateRequest(BaseModel):
    image_data: str = ""


class MaterialDetailResponse(BaseModel):
    material: MaterialSummary
    recent_movements: list[MovementRecord]


class MovementImpactResponse(BaseModel):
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


class MovementCreateRequest(BaseModel):
    material_id: str
    movement_type: Literal["out", "in", "transit"]
    quantity: int = Field(ge=1, le=100000)
    work_order: str = ""
    notes: str = ""
    operator: str = "Operario Bodega"


class MaterialMergeRequest(BaseModel):
    keep_sku: str
    merge_sku: str


class MaterialMergeResponse(BaseModel):
    ok: bool = True
    kept_material: MaterialSummary
    merged_sku: str
    detail: str


class MovementCreateResponse(BaseModel):
    movement: MovementRecord
    updated_material: MaterialSummary
    alert_created: AlertRecord | None = None
    kpis: DashboardKPIs
    telegram_notified: bool = False
    telegram_detail: str = ""
    fontumi_called: bool = False
    fontumi_detail: str = ""


class WhatIfRequest(BaseModel):
    material_id: str | None = None
    warehouse: str | None = None
    delay_days: int = Field(default=0, ge=-15, le=90)
    service_level_delta: float = Field(default=0.0, ge=-0.15, le=0.09)
    demand_multiplier: float = Field(default=1.0, ge=0.5, le=3.0)
    vital_service_level: float | None = Field(default=None, ge=0.80, le=0.999)
    budget_cap: float | None = Field(default=None, ge=0.0)


class WhatIfItemSimulation(BaseModel):
    material_id: str
    nombre: str
    ved_class: str = "Esencial"
    base_rop: int
    sim_rop: int
    base_safety_stock: int
    sim_safety_stock: int
    base_order_qty: int
    sim_order_qty: int
    sim_order_cost: float = 0.0
    budget_approved_qty: int = 0
    approved_order_cost: float = 0.0
    budget_cut: bool = False
    base_status: str
    sim_status: str
    sim_status_label: str
    sim_deadline_label: str
    sim_risk_index: int
    expected_downtime_risk_avoided: float = 0.0
    risk_per_dollar_ratio: float = 0.0
    delta_order_cost: float
    summary: str


class WhatIfResponse(BaseModel):
    delay_days: int
    service_level_delta: float
    demand_multiplier: float
    vital_service_level: float | None = None
    budget_cap: float | None = None
    simulated_critical_count: int
    base_critical_count: int
    simulated_purchase_cop: float
    approved_purchase_cop: float = 0.0
    base_purchase_cop: float
    budget_cut_count: int = 0
    total_downtime_risk_avoided: float = 0.0
    item_result: WhatIfItemSimulation | None = None
    top_impacted: list[WhatIfItemSimulation] = Field(default_factory=list)
    simulated_items: list[WhatIfItemSimulation] = Field(default_factory=list)


class OverstockResponse(BaseModel):
    total_overstock_skus: int
    total_immobilized_cop: float
    items: list[MaterialSummary]


class AssistantHistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(min_length=1, max_length=1200)


class AssistantQueryRequest(BaseModel):
    question: str = Field(min_length=1, max_length=600)
    warehouse: str | None = None
    history: list[AssistantHistoryMessage] = Field(default_factory=list)
    user_role: str | None = None


class AssistantQueryResponse(BaseModel):
    answer: str
    bullets: list[str]
    referenced_skus: list[str]
    suggested_followups: list[str]
    engine: str = "kronos-local-ai"
    intent: str = "general"


class TelegramConfigResponse(BaseModel):
    configured: bool
    token_ready: bool = False
    bot_username: str = "ecopetrol_hackabot"
    enabled: bool = True
    notify_on_warning: bool = True
    chat_id: str = ""
    masked_token: str = ""
    source: str = "none"


class TelegramConfigUpdateRequest(BaseModel):
    bot_token: str = ""
    chat_id: str = ""
    enabled: bool = True
    notify_on_warning: bool = True


class TelegramDetectRequest(BaseModel):
    bot_token: str = ""


class TelegramNotifyRequest(BaseModel):
    material_id: str | None = None
    warehouse: str = "ALL"


class TelegramActionResponse(BaseModel):
    ok: bool
    detail: str
    chat_id: str = ""
    chat_label: str = ""


class DatasetInspectResponse(BaseModel):
    catalog_filename: str
    consumptions_filename: str | None = None
    sheets: list[str] = Field(default_factory=list)
    catalog_columns: list[str]
    consumption_columns: list[str] = Field(default_factory=list)
    suggested_mapping: dict[str, str]
    sample_rows: list[dict[str, Any]]
    detected_mode: str
    detected_currency: str = "COP"
    warnings: list[str] = Field(default_factory=list)


class FontumiConfigResponse(BaseModel):
    configured: bool
    token_ready: bool = False
    local_oauth_available: bool = False
    mcp_url: str = "https://agents.fontumi.ai/mcp"
    assistant_id: int = 24573
    assistant_name: str = "Kronos assistant"
    target_phone: str = "+573245032286"
    advisor_phone: str = "+573016342812"
    enabled: bool = True
    auto_call_on_critical: bool = True
    masked_token: str = ""
    source: str = "none"


class FontumiConfigUpdateRequest(BaseModel):
    mcp_url: str = ""
    access_token: str = ""
    refresh_token: str = ""
    client_id: str = ""
    assistant_id: int | None = None
    assistant_name: str = ""
    target_phone: str = ""
    advisor_phone: str = ""
    enabled: bool = True
    auto_call_on_critical: bool = False
    import_local_oauth: bool = False


class FontumiCallRequest(BaseModel):
    material_id: str | None = None
    warehouse: str = "ALL"
    phone_number: str = ""
    assistant_id: int | None = None


class FontumiActionResponse(BaseModel):
    ok: bool
    detail: str
    call_id: int | None = None
    assistant_id: int | None = None
    phone_number: str = ""
    variables: dict[str, str] = Field(default_factory=dict)


class FontumiAssistantItem(BaseModel):
    id: int
    name: str
    type: str = "outbound"
    mode: str = ""
    phone_number_id: int | None = None


class FontumiCallRecord(BaseModel):
    id: int
    status: str = ""
    phone_number: str = ""
    assistant_id: int | None = None
    duration: float | int | None = None
    created_at: str = ""
    summary: str = ""


class MaterialCorrelationCreateRequest(BaseModel):
    source_sku: str
    target_sku: str
    relation_type: Literal[
        "MONTAJE_CONJUNTO",
        "COMPLEMENTO_MANTENIMIENTO",
        "EQUIPO_COMPARTIDO",
        "SUSTITUTO_TECNICO",
    ] = "MONTAJE_CONJUNTO"
    required_qty: float = Field(default=1.0, gt=0.0, le=500.0)
    note: str = ""


class GraphWhatIfRequest(BaseModel):
    delay_days: int = Field(default=0, ge=0, le=60)
    mount_qty: int = Field(default=1, ge=1, le=50)
    focus_sku: str = ""
    warehouse: str = "ALL"
    relation_type: str = "ALL"
    # Campos opcionales heredados para compatibilidad
    budget_cap: float | None = Field(default=None, ge=0.0)
    corrosivity_index: float | None = Field(default=None, ge=0.15, le=0.45)
    service_level_target: float = Field(default=0.95, ge=0.85, le=0.999)
    process_filter: str = "ALL"


class GraphFailureRequest(BaseModel):
    node_id: str
    mount_qty: int = Field(default=1, ge=1, le=50)
    delay_days: int = Field(default=0, ge=0, le=60)
    corrosivity_index: float | None = Field(default=None, ge=0.15, le=0.45)


class GraphAuditRequest(BaseModel):
    scenario_type: Literal["WHAT_IF", "FALLA_CASCADA"]
    params: dict[str, Any] = Field(default_factory=dict)
    result_summary: dict[str, Any] = Field(default_factory=dict)
    responsible_user: str = "Planificador MRO"
    human_decision: str = "APROBADO_REVISION"


class SimulationAuditRecord(BaseModel):
    sim_id: int
    fecha_simulacion: str
    tipo_escenario: str
    params: dict[str, Any] = Field(default_factory=dict)
    result_summary: dict[str, Any] = Field(default_factory=dict)
    responsible_user: str
    human_decision: str
