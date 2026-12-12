import type {
  AssistantQueryResponse,
  DashboardResponse,
  DatasetInfo,
  DatasetInspectResponse,
  FontumiActionResponse,
  FontumiAssistantItem,
  FontumiCallRecord,
  FontumiConfig,
  GraphFailureResponse,
  GraphWhatIfResponse,
  LoginResponse,
  OperationalGraphResponse,
  MaterialCreatePayload,
  MaterialCreateResponse,
  MaterialDetailResponse,
  MaterialMergeResponse,
  MaterialSummary,
  MovementCreateResponse,
  MovementImpactResponse,
  OverstockResponse,
  SimulationAuditRecord,
  TelegramActionResponse,
  TelegramConfig,
  UserProfile,
  WhatIfResponse,
} from "./types";

const TOKEN_KEY = "repuestos_auth_token";

export function getAuthToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(init?.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timeoutId = window.setTimeout(() => controller.abort(), 15000);

  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", ...init, headers, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("Tiempo de espera agotado conectando con el servidor.");
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }

  if (!res.ok) {
    let detail = `Error HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      // ignore parse error
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export async function login(username: string, password: string): Promise<LoginResponse> {
  const res = await requestJson<LoginResponse>("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  setAuthToken(res.token);
  return res;
}

export function fetchCurrentUser(): Promise<UserProfile> {
  return requestJson<UserProfile>("/api/auth/me");
}

export async function logout(): Promise<void> {
  try {
    await requestJson<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
  } finally {
    setAuthToken(null);
  }
}

export function fetchDashboard(params: {
  warehouse?: string;
  status?: string;
  q?: string;
  ecopetrol_class?: string;
  category?: string;
}): Promise<DashboardResponse> {
  const sp = new URLSearchParams();
  if (params.warehouse) sp.set("warehouse", params.warehouse);
  if (params.status) sp.set("status", params.status);
  if (params.q) sp.set("q", params.q);
  if (params.ecopetrol_class && params.ecopetrol_class !== "ALL") {
    sp.set("ecopetrol_class", params.ecopetrol_class);
  }
  if (params.category && params.category !== "ALL") {
    sp.set("category", params.category);
  }
  return requestJson<DashboardResponse>(`/api/dashboard?${sp.toString()}`);
}

export function createMaterial(
  payload: MaterialCreatePayload
): Promise<MaterialCreateResponse> {
  return requestJson<MaterialCreateResponse>("/api/materials", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function updateMaterial(
  sku: string,
  payload: Omit<MaterialCreatePayload, "material_id">
): Promise<MaterialCreateResponse> {
  return requestJson<MaterialCreateResponse>(
    `/api/materials/${encodeURIComponent(sku)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export function mergeMaterials(
  keep_sku: string,
  merge_sku: string
): Promise<MaterialMergeResponse> {
  return requestJson<MaterialMergeResponse>("/api/materials/merge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keep_sku, merge_sku }),
  });
}

export function deleteMaterial(
  sku: string
): Promise<{ ok: boolean; deleted_sku: string }> {
  return requestJson<{ ok: boolean; deleted_sku: string }>(
    `/api/materials/${encodeURIComponent(sku)}`,
    {
      method: "DELETE",
    }
  );
}

export function updateMaterialPhoto(
  sku: string,
  imageData: string
): Promise<MaterialSummary> {
  return requestJson<MaterialSummary>(
    `/api/materials/${encodeURIComponent(sku)}/photo`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image_data: imageData }),
    }
  );
}

export function fetchMaterialDetail(sku: string): Promise<MaterialDetailResponse> {
  return requestJson<MaterialDetailResponse>(`/api/materials/${encodeURIComponent(sku)}`);
}

export function fetchMovementImpact(
  sku: string,
  mode: "out" | "in",
  qty: number
): Promise<MovementImpactResponse> {
  const sp = new URLSearchParams({ mode, qty: String(qty) });
  return requestJson<MovementImpactResponse>(
    `/api/materials/${encodeURIComponent(sku)}/impact?${sp.toString()}`
  );
}

export function postMovement(payload: {
  material_id: string;
  movement_type: "out" | "in" | "transit";
  quantity: number;
  work_order: string;
  notes?: string;
  operator: string;
}): Promise<MovementCreateResponse> {
  return requestJson<MovementCreateResponse>("/api/movements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function ackAlert(alertId: number): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/alerts/${alertId}/ack`, {
    method: "POST",
  });
}

export function simulateWhatIf(payload: {
  material_id?: string;
  warehouse?: string;
  delay_days: number;
  service_level_delta?: number;
  demand_multiplier?: number;
  vital_service_level?: number | null;
  budget_cap?: number | null;
}): Promise<WhatIfResponse> {
  return requestJson<WhatIfResponse>("/api/what-if", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function fetchOverstock(warehouse?: string): Promise<OverstockResponse> {
  const sp = new URLSearchParams();
  if (warehouse) sp.set("warehouse", warehouse);
  return requestJson<OverstockResponse>(`/api/overstock?${sp.toString()}`);
}

export function queryAssistant(
  question: string,
  warehouse?: string,
  history?: Array<{ role: "user" | "assistant"; text: string }>,
  userRole?: string
): Promise<AssistantQueryResponse> {
  return requestJson<AssistantQueryResponse>("/api/assistant/query", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      question,
      warehouse,
      history: history || [],
      user_role: userRole,
    }),
  });
}

export function fetchAssistantStatus(): Promise<{
  engine: string;
  label: string;
  ollama_available: boolean;
  model: string | null;
}> {
  return requestJson("/api/assistant/status");
}

export function fetchTelegramConfig(): Promise<TelegramConfig> {
  return requestJson<TelegramConfig>("/api/telegram/config");
}

export function saveTelegramConfig(payload: {
  bot_token: string;
  chat_id: string;
  enabled: boolean;
  notify_on_warning: boolean;
}): Promise<TelegramConfig> {
  return requestJson<TelegramConfig>("/api/telegram/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function detectTelegramChat(bot_token: string): Promise<TelegramActionResponse> {
  return requestJson<TelegramActionResponse>("/api/telegram/detect-chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bot_token }),
  });
}

export function sendTelegramTest(): Promise<TelegramActionResponse> {
  return requestJson<TelegramActionResponse>("/api/telegram/test", {
    method: "POST",
  });
}

export function sendTelegramLowStockAlert(payload: {
  material_id?: string;
  warehouse?: string;
}): Promise<TelegramActionResponse> {
  return requestJson<TelegramActionResponse>("/api/telegram/notify-low-stock", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function fetchFontumiConfig(): Promise<FontumiConfig> {
  return requestJson<FontumiConfig>("/api/fontumi/config");
}

export function saveFontumiConfig(payload: {
  mcp_url?: string;
  access_token?: string;
  refresh_token?: string;
  client_id?: string;
  assistant_id?: number;
  assistant_name?: string;
  target_phone?: string;
  advisor_phone?: string;
  enabled: boolean;
  auto_call_on_critical: boolean;
  import_local_oauth?: boolean;
}): Promise<FontumiConfig> {
  return requestJson<FontumiConfig>("/api/fontumi/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function fetchFontumiAssistants(): Promise<FontumiAssistantItem[]> {
  return requestJson<FontumiAssistantItem[]>("/api/fontumi/assistants");
}

export function fetchFontumiCalls(limit = 8): Promise<FontumiCallRecord[]> {
  return requestJson<FontumiCallRecord[]>(`/api/fontumi/calls?limit=${limit}`);
}

export function triggerFontumiCall(payload: {
  material_id?: string;
  warehouse?: string;
  phone_number?: string;
  assistant_id?: number;
}): Promise<FontumiActionResponse> {
  return requestJson<FontumiActionResponse>("/api/fontumi/call", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function fetchOperationalGraph(params: {
  warehouse?: string;
  focus_sku?: string;
  relation_type?: string;
  only_critical?: boolean;
  delay_days?: number;
  max_skus?: number;
}): Promise<OperationalGraphResponse> {
  const qs = new URLSearchParams();
  if (params.warehouse) qs.set("warehouse", params.warehouse);
  if (params.focus_sku) qs.set("focus_sku", params.focus_sku);
  if (params.relation_type) qs.set("relation_type", params.relation_type);
  if (params.only_critical) qs.set("only_critical", "true");
  if (params.delay_days !== undefined) qs.set("delay_days", String(params.delay_days));
  if (params.max_skus !== undefined) qs.set("max_skus", String(params.max_skus));
  return requestJson<OperationalGraphResponse>(`/api/graph?${qs.toString()}`);
}

export function createGraphCorrelation(payload: {
  source_sku: string;
  target_sku: string;
  relation_type: string;
  required_qty: number;
  note?: string;
}): Promise<{ ok: boolean; correlation: Record<string, unknown> }> {
  return requestJson("/api/graph/correlations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteGraphCorrelation(
  corrId: number
): Promise<{ ok: boolean; deleted_corr_id: number }> {
  return requestJson(`/api/graph/correlations/${corrId}`, {
    method: "DELETE",
  });
}

export function runGraphWhatIf(payload: {
  delay_days: number;
  mount_qty: number;
  focus_sku: string;
  warehouse: string;
  relation_type: string;
}): Promise<GraphWhatIfResponse> {
  return requestJson<GraphWhatIfResponse>("/api/graph/what-if", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function simulateGraphFailure(payload: {
  node_id: string;
  mount_qty?: number;
}): Promise<GraphFailureResponse> {
  return requestJson<GraphFailureResponse>("/api/graph/simulate-failure", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function fetchGraphAuditDecisions(
  limit = 50
): Promise<SimulationAuditRecord[]> {
  return requestJson<SimulationAuditRecord[]>(`/api/graph/audit-decisions?limit=${limit}`);
}

export function auditGraphDecision(payload: {
  scenario_type: "WHAT_IF" | "FALLA_CASCADA";
  params: Record<string, unknown>;
  result_summary: Record<string, unknown>;
  responsible_user: string;
  human_decision: string;
}): Promise<{ ok?: boolean; sim_id: number; fecha_simulacion: string }> {
  return requestJson("/api/graph/audit-decision", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function inspectDatasetFiles(
  catalogFile: File,
  consumptionsFile: File | null
): Promise<DatasetInspectResponse> {
  const fd = new FormData();
  fd.append("catalog_file", catalogFile);
  if (consumptionsFile) {
    fd.append("consumptions_file", consumptionsFile);
  }
  return requestJson<DatasetInspectResponse>("/api/dataset/inspect", {
    method: "POST",
    body: fd,
  });
}

export function uploadDatasetFiles(
  catalogFile: File,
  consumptionsFile: File | null,
  mapping: Record<string, string>,
  datasetName: string
): Promise<{ ok: boolean; dataset: DatasetInfo }> {
  const fd = new FormData();
  fd.append("catalog_file", catalogFile);
  if (consumptionsFile) {
    fd.append("consumptions_file", consumptionsFile);
  }
  fd.append("column_mapping_json", JSON.stringify(mapping));
  fd.append("dataset_name", datasetName);
  return requestJson<{ ok: boolean; dataset: DatasetInfo }>("/api/dataset/upload", {
    method: "POST",
    body: fd,
  });
}

export function resetDemoDataset(): Promise<{ ok: boolean; dataset: DatasetInfo }> {
  return requestJson<{ ok: boolean; dataset: DatasetInfo }>("/api/dataset/reset-demo", {
    method: "POST",
  });
}

export function loadOfficialDataset(): Promise<{ ok: boolean; dataset: DatasetInfo }> {
  return requestJson<{ ok: boolean; dataset: DatasetInfo }>("/api/dataset/load-official", {
    method: "POST",
  });
}

export function exportPurchaseOrdersUrl(
  format: "xlsx" | "csv",
  warehouse: string
): string {
  const sp = new URLSearchParams({ format, warehouse, only_recommended: "true" });
  return `/api/export/purchase-orders?${sp.toString()}`;
}

export function formatMoney(amount: number, currency = "COP"): string {
  if (currency === "USD") {
    return `$${Math.round(amount).toLocaleString("en-US")}`;
  }
  if (Math.abs(amount) >= 1_000_000_000) {
    return `$${(amount / 1_000_000_000).toFixed(2)}B`;
  }
  if (Math.abs(amount) >= 1_000_000) {
    return `$${(amount / 1_000_000).toFixed(1)}M`;
  }
  if (Math.abs(amount) >= 1_000) {
    return `$${Math.round(amount / 1_000)}K`;
  }
  return `$${Math.round(amount)}`;
}

export function formatCop(amount: number): string {
  return formatMoney(amount, "COP");
}
