import { useEffect, useState } from "react";
import {
  fetchFontumiAssistants,
  fetchFontumiCalls,
  fetchFontumiConfig,
  loadOfficialDataset,
  resetDemoDataset,
  saveFontumiConfig,
} from "../api";
import type {
  DatasetInfo,
  FontumiAssistantItem,
  FontumiCallRecord,
  FontumiConfig,
} from "../types";
import { DatasetUploadModal } from "./DatasetUploadModal";
import { TelegramConfigModal } from "./TelegramConfigModal";

interface SettingsViewProps {
  warehouse: string;
  dataset?: DatasetInfo;
  onNotify: (msg: string) => void;
  onDatasetChanged: () => void;
}

const IRC_THRESHOLD_KEY = "kronos_irc_threshold";

export function SettingsView({
  warehouse,
  dataset,
  onNotify,
  onDatasetChanged,
}: SettingsViewProps) {
  const [settingsTab, setSettingsTab] = useState<"data" | "integrations">("data");
  const [config, setConfig] = useState<FontumiConfig | null>(null);
  const [assistants, setAssistants] = useState<FontumiAssistantItem[]>([]);
  const [recentCalls, setRecentCalls] = useState<FontumiCallRecord[]>([]);

  const [mcpUrl, setMcpUrl] = useState("https://agents.fontumi.ai/mcp");
  const [assistantId, setAssistantId] = useState<number>(24573);
  const [assistantName, setAssistantName] = useState("Kronos assistant");
  const [targetPhone, setTargetPhone] = useState("+573245032286");
  const [advisorPhone, setAdvisorPhone] = useState("+573016342812");
  const [tokenInput, setTokenInput] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [autoCallOnCritical, setAutoCallOnCritical] = useState(true);
  const [ircThreshold, setIrcThreshold] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(IRC_THRESHOLD_KEY)) || 65;
    } catch {
      return 65;
    }
  });

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showTelegramModal, setShowTelegramModal] = useState(false);

  const loadFontumi = async () => {
    try {
      const cfg = await fetchFontumiConfig();
      setConfig(cfg);
      setMcpUrl(cfg.mcp_url || "https://agents.fontumi.ai/mcp");
      setAssistantId(cfg.assistant_id || 24573);
      setAssistantName(cfg.assistant_name || "Kronos assistant");
      setTargetPhone(cfg.target_phone || "+573245032286");
      setAdvisorPhone(cfg.advisor_phone || "+573016342812");
      setEnabled(cfg.enabled);
      setAutoCallOnCritical(cfg.auto_call_on_critical);
      if (cfg.token_ready) {
        const [assts, calls] = await Promise.all([
          fetchFontumiAssistants().catch(() => []),
          fetchFontumiCalls(8).catch(() => []),
        ]);
        if (assts.length > 0) setAssistants(assts);
        setRecentCalls(calls);
      }
    } catch {
      setFeedback({ ok: false, text: "No se pudo consultar la configuración de Fontumi MCP." });
    }
  };

  useEffect(() => {
    void loadFontumi();
  }, []);

  const handleSaveFontumi = async (importLocal = false) => {
    setBusy(true);
    setFeedback(null);
    try {
      const selectedAsst = assistants.find((a) => a.id === assistantId);
      const updated = await saveFontumiConfig({
        mcp_url: mcpUrl.trim(),
        access_token: tokenInput.trim(),
        assistant_id: assistantId,
        assistant_name: selectedAsst?.name || assistantName.trim() || "Kronos assistant",
        target_phone: targetPhone.trim(),
        advisor_phone: advisorPhone.trim(),
        enabled,
        auto_call_on_critical: autoCallOnCritical,
        import_local_oauth: importLocal,
      });
      setConfig(updated);
      setTokenInput("");
      const msg = updated.token_ready
        ? "Integración Fontumi MCP guardada y activa."
        : "Preferencias guardadas. Ingresa el token Bearer o sincroniza OAuth local.";
      setFeedback({ ok: updated.token_ready, text: msg });
      onNotify(msg);
      if (updated.token_ready) {
        const calls = await fetchFontumiCalls(8).catch(() => []);
        setRecentCalls(calls);
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Error guardando credenciales Fontumi.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveThresholds = () => {
    try {
      localStorage.setItem(IRC_THRESHOLD_KEY, String(ircThreshold));
    } catch {
      // ignore
    }
    onNotify(`Umbral crítico IRC guardado en ≥ ${ircThreshold}.`);
  };

  const handleLoadOfficial = async () => {
    setBusy(true);
    try {
      const res = await loadOfficialDataset();
      onNotify(`Dataset oficial cargado (${res.dataset.total_skus} SKUs).`);
      onDatasetChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo cargar el dataset oficial.");
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setBusy(true);
    try {
      const res = await resetDemoDataset();
      onNotify(`Dataset demo restaurado (${res.dataset.total_skus} SKUs).`);
      onDatasetChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo restaurar el dataset demo.");
    } finally {
      setBusy(false);
    }
  };

  const kronosMcpUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/kronos-mcp`
      : "/api/kronos-mcp";

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Configuración</h1>
          <p className="page-sub">
            Datasets operativos, umbral de riesgo IRC e integraciones de voz y alertas.
          </p>
        </div>

        <div className="seg-toggle seg-toggle-inline" role="tablist" aria-label="Secciones de configuración">
          <button
            type="button"
            role="tab"
            aria-selected={settingsTab === "data"}
            className={settingsTab === "data" ? "is-active" : ""}
            onClick={() => setSettingsTab("data")}
          >
            Datos y Umbrales
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={settingsTab === "integrations"}
            className={settingsTab === "integrations" ? "is-active" : ""}
            onClick={() => setSettingsTab("integrations")}
          >
            Fontumi y Telegram
          </button>
        </div>
      </div>

      {settingsTab === "integrations" ? (
        <div className="settings-single-col">
          <section className="panel settings-card" aria-label="Integración Fontumi Voz MCP">
          <div className="panel-header">
            <div>
              <h2>Integraciones · Fontumi Voz (MCP)</h2>
              <span className="panel-meta">
                Configuración única del servidor MCP y reglas automáticas de llamada crítica
              </span>
            </div>
            <span className={`status-badge ${config?.token_ready ? "is-ok" : "is-warning"}`}>
              {config?.token_ready ? "Conectado" : "Token pendiente"}
            </span>
          </div>

          <div className="settings-form-body">
            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="cfg-mcp-url">URL del servidor MCP</label>
                <input
                  id="cfg-mcp-url"
                  type="url"
                  value={mcpUrl}
                  onChange={(e) => setMcpUrl(e.target.value)}
                  placeholder="https://agents.fontumi.ai/mcp"
                />
              </div>

              <div className="form-field">
                <label htmlFor="cfg-asst-id">Assistant ID (Fontumi)</label>
                {assistants.length > 0 ? (
                  <select
                    id="cfg-asst-id"
                    className="toolbar-select"
                    value={assistantId}
                    onChange={(e) => setAssistantId(Number(e.target.value))}
                  >
                    {assistants.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.id} — {a.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="cfg-asst-id"
                    type="number"
                    value={assistantId}
                    onChange={(e) => setAssistantId(Number(e.target.value) || 24573)}
                  />
                )}
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="cfg-phone">Teléfono destino por defecto (Bodega)</label>
                <input
                  id="cfg-phone"
                  type="tel"
                  value={targetPhone}
                  onChange={(e) => setTargetPhone(e.target.value)}
                  placeholder="+573245032286"
                />
              </div>

              <div className="form-field">
                <label htmlFor="cfg-advisor">Teléfono asesor transferencia (Compras)</label>
                <input
                  id="cfg-advisor"
                  type="tel"
                  value={advisorPhone}
                  onChange={(e) => setAdvisorPhone(e.target.value)}
                  placeholder="+573016342812"
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="cfg-token">Credencial Bearer / API Token MCP</label>
              <input
                id="cfg-token"
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder={
                  config?.token_ready
                    ? `Sesión activa (${config.masked_token}) · fuente: ${config.source}`
                    : "Pega aquí tu token Bearer de Fontumi MCP"
                }
              />
            </div>

            <label className="tg-check-row">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <span>Habilitar módulo de llamadas de voz Fontumi en Bodega y Grafo</span>
            </label>

            <label className="tg-check-row">
              <input
                type="checkbox"
                checked={autoCallOnCritical}
                onChange={(e) => setAutoCallOnCritical(e.target.checked)}
              />
              <span>
                Regla global: disparar llamada automática al detectar una salida que deje stock en estado crítico
              </span>
            </label>

            <div className="tg-steps-box">
              <strong>Endpoint MCP entrante de KRONOS:</strong>{" "}
              <code>{kronosMcpUrl}</code>
            </div>

            {feedback && (
              <div className={`impact-alert ${feedback.ok ? "is-ok" : "is-warn"}`}>
                {feedback.text}
              </div>
            )}

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => void handleSaveFontumi(false)}
              >
                {busy ? "Guardando..." : "Guardar credenciales Fontumi"}
              </button>
              {config?.local_oauth_available && (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => void handleSaveFontumi(true)}
                >
                  Sincronizar OAuth local (~/.mcp-auth)
                </button>
              )}
            </div>

            {recentCalls.length > 0 && (
              <div className="fontumi-calls-box">
                <span className="panel-meta">Últimas llamadas registradas</span>
                <div className="fontumi-calls-list">
                  {recentCalls.slice(0, 5).map((c) => (
                    <div key={c.id} className="fontumi-call-row">
                      <span className="mono-tag">#{c.id}</span>
                      <span>{c.phone_number || "Sin número"}</span>
                      <span className="mono-subtle">{c.status || "registrada"}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="panel settings-card" aria-label="Alertas Telegram Bot">
          <div className="panel-header">
            <div>
              <h2>Alertas Telegram Bot</h2>
              <span className="panel-meta">
                Notificaciones automáticas en grupo cuando un retiro deja stock bajo o crítico
              </span>
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setShowTelegramModal(true)}
            >
              Configurar Bot Telegram
            </button>
          </div>
        </section>
      </div>
      ) : (
      <div className="settings-single-col">
        <section className="panel settings-card" aria-label="Umbrales operativos y datos">
          <div className="panel-header">
            <div>
              <h2>Umbrales y Datasets Operativos</h2>
              <span className="panel-meta">
                Parámetros de riesgo operativo y carga de catálogos Ecopetrol
              </span>
            </div>
          </div>

          <div className="settings-form-body">
            <div className="form-field">
              <label htmlFor="cfg-irc">Umbral crítico de Índice de Riesgo Compuesto (IRC): <strong>≥ {ircThreshold}</strong></label>
              <input
                id="cfg-irc"
                type="range"
                min={50}
                max={85}
                step={5}
                value={ircThreshold}
                onChange={(e) => setIrcThreshold(Number(e.target.value))}
              />
              <div style={{ marginTop: 6 }}>
                <button type="button" className="btn-secondary btn-sm" onClick={handleSaveThresholds}>
                  Aplicar umbral IRC
                </button>
              </div>
            </div>

            <div className="settings-divider" />

            <div>
              <strong>Dataset activo: {dataset?.name || "Base operativa"}</strong>
              <p className="panel-meta" style={{ margin: "4px 0 10px" }}>
                {dataset ? `${dataset.total_skus} SKUs · moneda ${dataset.currency}` : "Gestiona los archivos de catálogo y consumos."}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => setShowUploadModal(true)}
                >
                  Cargar Excel / CSV personalizado
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => void handleLoadOfficial()}
                >
                  Cargar Dataset Oficial Ecopetrol
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => void handleResetDemo()}
                >
                  Restaurar Demo (24 SKUs)
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
      )}

      {showUploadModal && (
        <DatasetUploadModal
          onClose={() => setShowUploadModal(false)}
          onDatasetUpdated={(_ds, msg) => {
            onNotify(msg);
            onDatasetChanged();
          }}
        />
      )}

      {showTelegramModal && (
        <TelegramConfigModal
          warehouse={warehouse}
          onClose={() => setShowTelegramModal(false)}
          onUpdated={(_cfg, msg) => onNotify(msg)}
        />
      )}
    </main>
  );
}
