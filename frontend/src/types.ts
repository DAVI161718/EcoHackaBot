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
