export interface SpecPair {
  k: string;
  v: string;
}

export interface ExplanationBlock {
  headline: string;
  why_model: string;
  why_quantity: string;
  consequence_if_ignored: string;
  transfer_suggestion?: string | null;
  formula_summary: string;
}

export type UserRole = "admin" | "warehouse";
export type ThemeId = "ecopetrol" | "econova";
export type ColorMode = "light" | "dark";

export interface UserProfile {
  username: string;
  role: UserRole;
  display_name: string;
  theme: ThemeId;
}

export interface LoginResponse extends UserProfile {
  token: string;
}

export type MaterialStatus = "critical" | "warning" | "ok" | "overstock";

export interface MaterialSummary {
  material_id: string;
  nombre: string;
  categoria: string;
  unidad_medida: string;
  bodega: string;
  ubicacion: string;
  aisle: string;
  row_num: number;
  shelf_num: number;
  area_operativa: string;
  tag_equipo: string;
  planta_alterna_excedente: string;
  ecopetrol_class: string;
  tipo_codigo: string;
  cantidad_instalada: number;
  horizonte_anios: number;
  ref_pp: number | null;
  ref_sm: number | null;
  planned_qty: number;
  next_plan_date: string;
  plan_type: string;
  shortage_months: number;
  specs: SpecPair[];
  stock_actual: number;
  stock_transito: number;
  net_position: number;
  lead_time_dias: number;
  costo_unitario: number;
  costo_parada_dia: number;
  criticidad_raw: string;
  ved_class: string;
  abc_class: string;
  xyz_class: string;
  matrix_label: string;
  service_level: number;
  safety_stock: number;
  safety_stock_method: string;
  rop: number;
  eoq: number;
  max_optimal_stock: number;
  days_of_coverage: number;
  days_since_last_consumption: number;
  status: MaterialStatus;
  status_label: string;
  order_qty: number;
  order_deadline_days: number;
  deadline_label: string;
  excess_units: number;
  immobilized_capital: number;
  annual_holding_cost_saved: number;
  estimated_order_cost: number;
  expected_downtime_risk_avoided: number;
  risk_per_dollar_ratio: number;
  risk_index: number;
  reason: string;
  pattern: string;
  model_used: string;
  adi: number;
  cv2: number;
  monthly_demand: number;
  daily_demand: number;
  daily_std: number;
  demand_30d: number;
  demand_90d: number;
  demand_probability: number;
  expected_order_size: number;
  smoothing_alpha: number;
  trailing_zero_months: number;
  non_zero_months: number;
  non_zero_std: number;
  naive_sma_monthly: number;
  one_step_mae: number;
  one_step_sma_mae: number;
  accuracy_pct: number;
  sma_accuracy_pct: number;
  backtest_mae: number;
  sma_mae: number;
  improvement_pct: number;
  static_erp_rop: number;
  static_erp_order_qty: number;
  static_erp_vulnerability: "QUIEBRE_OCULTO" | "COMPRA_EXCESIVA" | "ALINEADO" | string;
  static_erp_note: string;
  explanation: ExplanationBlock;
  image_data?: string;
  history: number[];
  forecast: number[];
}

export interface MovementRecord {
  id: number;
  material_id: string;
  movement_type: "out" | "in";
  quantity: number;
  stock_before: number;
  stock_after: number;
  work_order: string;
  operator: string;
  triggered_alert: boolean;
  created_at: string;
}

export interface AlertRecord {
  id: number;
  material_id: string;
  material_name: string;
  bodega: string;
  severity: "critical" | "warning";
  message: string;
  recommended_order_qty: number;
  deadline_label: string;
  acknowledged: boolean;
  created_at: string;
}

export interface DashboardKPIs {
  currency: string;
  total_skus: number;
  critical_count: number;
  vital_critical_count: number;
  warning_count: number;
  ok_count: number;
  overstock_count: number;
  recommended_orders_count: number;
  recommended_purchase_cop: number;
  immobilized_capital_cop: number;
  total_inventory_value_cop: number;
  on_time_delivery_pct: number;
  critical_shortage_months: number;
  pending_plans_count: number;
  class_counts: Record<string, number>;
  annual_holding_cost_saved: number;
  total_downtime_risk_avoided: number;
  static_hidden_stockouts_count: number;
  static_excessive_spend_count: number;
  vital_protected_count: number;
  vital_total_count: number;
  avg_accuracy_pct: number;
  avg_sma_accuracy_pct: number;
  accuracy_gain_pct: number;
  avg_mae_reduction_pct: number;
}

export interface DatasetInfo {
  id: number;
  name: string;
  source_type: string;
  currency: string;
  on_time_delivery_pct: number;
  pending_plans_count: number;
  total_skus: number;
  created_at: string;
  warnings: string[];
}

export interface DashboardResponse {
  dataset: DatasetInfo;
  warehouses: string[];
  categories?: string[];
  selected_warehouse: string;
  kpis: DashboardKPIs;
  materials: MaterialSummary[];
  alerts: AlertRecord[];
}

export interface MaterialCreatePayload {
  material_id?: string;
  nombre: string;
  categoria: string;
  unidad_medida: string;
  bodega: string;
  ubicacion?: string;
  area_operativa?: string;
  tag_equipo?: string;
  marca?: string;
  numero_parte?: string;
  ecopetrol_class: "A" | "B" | "C" | "D" | "E" | "";
  tipo_codigo: "Nuevo" | "Existente";
  cantidad_instalada: number;
  horizonte_anios?: number;
  stock_actual: number;
  stock_transito?: number;
  lead_time_dias: number;
  costo_unitario: number;
  costo_parada_dia?: number;
  criticidad?: string;
  image_data?: string;
}

export interface MaterialCreateResponse {
  material: MaterialSummary;
  kpis: DashboardKPIs;
  warehouses: string[];
  categories: string[];
}

export interface MaterialDetailResponse {
  material: MaterialSummary;
  recent_movements: MovementRecord[];
}

export interface MovementImpactResponse {
  material_id: string;
  mode: "out" | "in";
  qty: number;
  stock_before: number;
  stock_after: number;
  safety_stock: number;
  rop: number;
  lead_time_dias: number;
  severity: "danger" | "warning" | "ok";
  breaches_safety: boolean;
  breaches_rop: boolean;
  will_trigger_order: boolean;
  recommended_order_qty: number;
  coverage_after_days: number;
  message: string;
}

export interface MovementCreateResponse {
  movement: MovementRecord;
  updated_material: MaterialSummary;
  alert_created: AlertRecord | null;
  kpis: DashboardKPIs;
  telegram_notified?: boolean;
  telegram_detail?: string;
  fontumi_called?: boolean;
  fontumi_detail?: string;
}

export interface FontumiConfig {
  configured: boolean;
  token_ready: boolean;
  local_oauth_available: boolean;
  mcp_url: string;
  assistant_id: number;
  assistant_name: string;
  target_phone: string;
  advisor_phone?: string;
  enabled: boolean;
  auto_call_on_critical: boolean;
  masked_token: string;
  source: string;
}

export interface FontumiAssistantItem {
  id: number;
  name: string;
  type: string;
  mode: string;
  phone_number_id: number | null;
}

export interface FontumiCallRecord {
  id: number;
  status: string;
  phone_number: string;
  assistant_id: number | null;
  duration: number | null;
  created_at: string;
  summary: string;
}

export interface FontumiActionResponse {
  ok: boolean;
  detail: string;
  call_id: number | null;
  assistant_id: number | null;
  phone_number: string;
  variables?: Record<string, string>;
}

export interface GraphNode {
  id: string;
  layer: "PROCESO" | "MAQUINA" | "CATEGORIA" | "SKU" | "ABASTECIMIENTO";
  label: string;
  title: string;
  category_id?: string;
  category_name?: string;
  status_color: string;
  operational_state: string;
  frozen_halo?: boolean;
  irc_score: number;
  rao_asimetria?: number;
  costo_parada_hora_cop?: number;
  consumo_kw?: number;
  factor_transicion_energetica?: number;
  details: Record<string, unknown>;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  label: string;
  degradation_pct?: number;
}

export interface GraphTopSku {
  material_id: string;
  nombre: string;
  bodega: string;
  ubicacion: string;
  categoria_funcional: string;
  stock_actual: number;
  costo_unitario: number;
  machines: string[];
  irc_score: number;
  irc_band: string;
  rao_asimetria: number;
  p_quiebre: number;
  sim_lt_dias: number;
  sim_rop: number;
  sim_order_qty: number;
  lucro_cesante_hora_cop: number;
  es_capital_congelado: boolean;
  capital_congelado_cop: number;
  sto_sugerido: string;
  can_local_sourcing: boolean;
  local_supplier_name?: string | null;
  local_lead_time_dias?: number | null;
  xai_breakdown: {
    prob_quiebre_pct: number;
    lead_time_p85_pct: number;
    lucro_cesante_grafo_pct: number;
    asimetria_pieza_barata_pct: number;
    envejecimiento_c5m_pct: number;
    multiplicador_transicion: number;
  };
  xai_verdict: string;
}

export interface OperationalGraphResponse {
  currency: string;
  compute_ms: number;
  environment: {
    fecha: string;
    fuente: string;
    humedad_relativa_pct: number;
    temp_c: number;
    pm10_salinidad_idx: number;
    indice_corrosividad_calculado: number;
    demora_puerto_promedio_dias: number;
    corrosivity_used: number;
    electricity_tariff_cop_kwh: number;
  };
  summary: {
    total_nodes: number;
    total_edges: number;
    evaluated_skus: number;
    shown_skus: number;
    critical_irc_skus: number;
    frozen_capital_skus: number;
    frozen_capital_cop: number;
    local_sourcing_candidates: number;
    duplicate_pairs: number;
    duplicate_savings_cop: number;
    max_irc: number;
  };
  nodes: GraphNode[];
  edges: GraphEdge[];
  top_skus: GraphTopSku[];
  duplicates: Array<{
    source_sku: string;
    target_sku: string;
    score_similitud: number;
    ahorro_deduplicacion_cop: number;
    criterio: string;
  }>;
  processes: Array<{
    process_id: string;
    name: string;
    costo_parada_hora_cop: number;
    consumo_kw: number;
    factor_transicion_energetica: number;
    tag: string;
  }>;
  local_suppliers_count: number;
}

export interface GraphWhatIfItem {
  material_id: string;
  nombre: string;
  bodega: string;
  irc_base: number;
  irc_sim: number;
  rao_asimetria: number;
  sim_order_qty: number;
  gross_cost_cop: number;
  net_cost_cop: number;
  avoided_risk_cop: number;
  ratio_eficiencia: number;
  channel: string;
  local_supplier_name?: string | null;
  sto_sugerido: string;
  machines: string[];
  processes: string[];
}

export interface GraphWhatIfResponse {
  compute_ms: number;
  params: {
    delay_days: number;
    budget_cap: number | null;
    corrosivity_index: number;
    service_level_target: number;
  };
  deltas: {
    base_critical_skus: number;
    sim_critical_skus: number;
    delta_critical_skus: number;
    base_capital_cop: number;
    sim_capital_cop: number;
    delta_capital_cop: number;
    base_risk_cop: number;
    sim_risk_cop: number;
    delta_risk_cop: number;
    base_processes_at_risk: number;
    sim_processes_at_risk: number;
    delta_processes_at_risk: number;
    avg_lead_time_dias: number;
    budget_used_cop: number;
    residual_uncovered_risk_cop: number;
    uncovered_processes: string[];
  };
  prioritize_buy: GraphWhatIfItem[];
  resolve_via_sto_or_local: GraphWhatIfItem[];
  postpone_items: GraphWhatIfItem[];
}

export interface GraphFailureResponse {
  compute_ms: number;
  origin_node_id: string;
  origin_label: string;
  node_states: Record<string, string>;
  node_colors: Record<string, string>;
  highlighted_edges: string[];
  domino_steps: Array<{
    step: number;
    from: string;
    to: string;
    link_type: string;
    impact: string;
  }>;
  processes_stopped_count: number;
  processes_degraded_count: number;
  total_processes: number;
  blocked_tasks_count: number;
  loss_per_hour_cop: number;
  loss_per_minute_cop: number;
  energy_surcharge_hour_cop: number;
  horizon_comparison: {
    import_days: number;
    import_loss_cop: number;
    sto_days: number;
    sto_loss_cop: number;
    local_days: number;
    local_loss_cop: number;
    savings_local_vs_import_cop: number;
    savings_sto_vs_import_cop: number;
  };
  preventive_purpose: string;
  recommended_action: string;
}

export interface TelegramConfig {
  configured: boolean;
  token_ready?: boolean;
  bot_username?: string;
  enabled: boolean;
  notify_on_warning: boolean;
  chat_id: string;
  masked_token: string;
  source: string;
}

export interface TelegramActionResponse {
  ok: boolean;
  detail: string;
  chat_id: string;
  chat_label: string;
}

export interface WhatIfItemSimulation {
  material_id: string;
  nombre: string;
  ved_class: string;
  base_rop: number;
  sim_rop: number;
  base_safety_stock: number;
  sim_safety_stock: number;
  base_order_qty: number;
  sim_order_qty: number;
  sim_order_cost: number;
  budget_approved_qty: number;
  approved_order_cost: number;
  budget_cut: boolean;
  base_status: string;
  sim_status: string;
  sim_status_label: string;
  sim_deadline_label: string;
  sim_risk_index: number;
  expected_downtime_risk_avoided: number;
  risk_per_dollar_ratio: number;
  delta_order_cost: number;
  summary: string;
}

export interface WhatIfResponse {
  delay_days: number;
  service_level_delta: number;
  demand_multiplier: number;
  vital_service_level: number | null;
  budget_cap: number | null;
  simulated_critical_count: number;
  base_critical_count: number;
  simulated_purchase_cop: number;
  approved_purchase_cop: number;
  base_purchase_cop: number;
  budget_cut_count: number;
  total_downtime_risk_avoided: number;
  item_result: WhatIfItemSimulation | null;
  top_impacted: WhatIfItemSimulation[];
  simulated_items: WhatIfItemSimulation[];
}

export interface OverstockResponse {
  total_overstock_skus: number;
  total_immobilized_cop: number;
  items: MaterialSummary[];
}

export interface AssistantHistoryMessage {
  role: "user" | "assistant";
  text: string;
}

export interface AssistantQueryResponse {
  answer: string;
  bullets: string[];
  referenced_skus: string[];
  suggested_followups: string[];
  engine?: string;
  intent?: string;
}

export interface MaterialMergeResponse {
  ok: boolean;
  kept_material: MaterialSummary;
  merged_sku: string;
  detail: string;
}

export interface SimulationAuditRecord {
  sim_id: number;
  fecha_simulacion: string;
  tipo_escenario: string;
  params: Record<string, unknown>;
  result_summary: Record<string, unknown>;
  responsible_user: string;
  human_decision: string;
}

export interface DatasetInspectResponse {
  catalog_filename: string;
  consumptions_filename: string | null;
  sheets: string[];
  catalog_columns: string[];
  consumption_columns: string[];
  suggested_mapping: Record<string, string>;
  sample_rows: Record<string, unknown>[];
  detected_mode: string;
  detected_currency: string;
  warnings: string[];
}
