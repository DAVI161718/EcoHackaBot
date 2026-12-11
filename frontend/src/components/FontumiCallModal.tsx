import { useEffect, useMemo, useState } from "react";
import {
  fetchFontumiAssistants,
  fetchFontumiCalls,
  fetchFontumiConfig,
  saveFontumiConfig,
  triggerFontumiCall,
} from "../api";
import type {
  FontumiAssistantItem,
  FontumiCallRecord,
  FontumiConfig,
  MaterialSummary,
} from "../types";

interface FontumiCallModalProps {
  materials: MaterialSummary[];
  warehouse: string;
  initialMaterialId?: string;
  onClose: () => void;
  onNotified?: (msg: string) => void;
}

export function FontumiCallModal({
  materials,
  warehouse,
  initialMaterialId,
  onClose,
  onNotified,
}: FontumiCallModalProps) {
  const [config, setConfig] = useState<FontumiConfig | null>(null);
  const [assistants, setAssistants] = useState<FontumiAssistantItem[]>([]);
  const [recentCalls, setRecentCalls] = useState<FontumiCallRecord[]>([]);
  const [targetPhone, setTargetPhone] = useState("+573245032286");
  const [assistantId, setAssistantId] = useState<number>(24573);
  const [callMode, setCallMode] = useState<"sku" | "summary">(
    initialMaterialId ? "sku" : "sku"
  );
  const [selectedSku, setSelectedSku] = useState<string>(() => {
    if (initialMaterialId) return initialMaterialId;
    const firstCrit =
      materials.find((m) => m.status === "critical") ||
      materials.find((m) => m.status === "warning") ||
      materials[0];
    return firstCrit?.material_id || "";
  });
  const [enabled, setEnabled] = useState(true);
  const [autoCallOnCritical, setAutoCallOnCritical] = useState(true);
  const [tokenInput, setTokenInput] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const sortedMaterials = useMemo(() => {
    const rank = (s: string) =>
      s === "critical" ? 0 : s === "warning" ? 1 : 2;
    return [...materials].sort(
      (a, b) => rank(a.status) - rank(b.status) || b.risk_index - a.risk_index
    );
  }, [materials]);

  const loadRemoteFontumiData = async () => {
    try {
      const [asstList, callList] = await Promise.all([
        fetchFontumiAssistants().catch(() => []),
        fetchFontumiCalls(6).catch(() => []),
      ]);
      if (asstList.length > 0) {
        setAssistants(asstList);
      }
      setRecentCalls(callList);
    } catch {
      // Silencioso si no hay token aún
    }
  };

  useEffect(() => {
    fetchFontumiConfig()
      .then((cfg) => {
        setConfig(cfg);
        setTargetPhone(cfg.target_phone || "");
        setAssistantId(cfg.assistant_id || 24573);
        setEnabled(cfg.enabled);
        setAutoCallOnCritical(cfg.auto_call_on_critical);
        if (cfg.token_ready) {
          void loadRemoteFontumiData();
        }
      })
      .catch(() => {
        setFeedback({
          ok: false,
          text: "No se pudo consultar la configuración de Fontumi MCP.",
        });
      });
  }, []);

  const selectedAsstName = useMemo(() => {
    const found = assistants.find((a) => a.id === assistantId);
    return found?.name || config?.assistant_name || "Kronos assistant";
  }, [assistants, assistantId, config?.assistant_name]);

  const handleSave = async (importLocal = false) => {
    setBusy(true);
    setFeedback(null);
    try {
      const updated = await saveFontumiConfig({
        access_token: tokenInput.trim(),
        assistant_id: assistantId,
        assistant_name: selectedAsstName,
        target_phone: targetPhone.trim(),
        enabled,
        auto_call_on_critical: autoCallOnCritical,
        import_local_oauth: importLocal,
      });
      setConfig(updated);
      setTargetPhone(updated.target_phone || targetPhone);
      setTokenInput("");
      const msg = updated.token_ready
        ? "Configuración de Fontumi guardada."
        : "Preferencias guardadas. Falta conectar OAuth o ingresar token.";
      setFeedback({ ok: updated.token_ready, text: msg });
      if (updated.token_ready) {
        void loadRemoteFontumiData();
      }
      onNotified?.(msg);
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : "Error guardando configuración de Fontumi.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleMakeCall = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      if (
        tokenInput.trim() ||
        (targetPhone.trim() && targetPhone.trim() !== config?.target_phone) ||
        assistantId !== config?.assistant_id
      ) {
        const saved = await saveFontumiConfig({
          access_token: tokenInput.trim(),
          assistant_id: assistantId,
          assistant_name: selectedAsstName,
          target_phone: targetPhone.trim(),
          enabled,
          auto_call_on_critical: autoCallOnCritical,
        });
        setConfig(saved);
        setTokenInput("");
      }

      const res = await triggerFontumiCall({
        material_id: callMode === "sku" && selectedSku ? selectedSku : undefined,
        warehouse,
        phone_number: targetPhone.trim(),
        assistant_id: assistantId,
      });
      setFeedback({ ok: res.ok, text: res.detail });
      if (res.ok) {
        onNotified?.(res.detail);
        void loadRemoteFontumiData();
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : "No se pudo iniciar la llamada con Fontumi.",
      });
    } finally {
      setBusy(false);
    }
  };

  const kronosMcpUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/kronos-mcp`
      : "/api/kronos-mcp";

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Llamadas de Alerta Crítica con Fontumi"
    >
      <div className="modal-card modal-card-wide">
        <div className="modal-head">
          <h2>Llamada IA de Voz · Fontumi MCP</h2>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div className="modal-body">
          <div className={`tg-status-banner ${config?.token_ready ? "is-ok" : ""}`}>
            <div>
              <strong>
                {config?.token_ready
                  ? `Conectado a Fontumi MCP · ${selectedAsstName} (#${assistantId})`
                  : "Fontumi MCP pendiente de autorización"}
              </strong>
              <div className="mono-subtle" style={{ marginTop: 2 }}>
                Servidor: <code>{config?.mcp_url || "https://agents.fontumi.ai/mcp"}</code>
                {config?.masked_token ? ` · Sesión: ${config.source} (${config.masked_token})` : ""}
              </div>
            </div>
            <span className={`status-badge ${config?.configured ? "is-optimal" : "is-warning"}`}>
              {config?.configured
                ? "Listo para llamar"
                : config?.token_ready
                ? "Falta teléfono destino"
                : "Sin token"}
            </span>
          </div>

          <div className="fontumi-form-grid">
            <div className="form-field">
              <label htmlFor="fontumi-phone">Teléfono del Técnico (alerta automática)</label>
              <input
                id="fontumi-phone"
                type="tel"
                value={targetPhone}
                onChange={(e) => setTargetPhone(e.target.value)}
                placeholder="+573245032286"
              />
              <small className="mono-subtle">
                Transferencia automática al asesor si el técnico acepta: {config?.advisor_phone || "+573016342812"}
              </small>
            </div>

            <div className="form-field">
              <label htmlFor="fontumi-assistant">Asistente de voz (Outbound)</label>
              {assistants.length > 0 ? (
                <select
                  id="fontumi-assistant"
                  value={assistantId}
                  onChange={(e) => setAssistantId(Number(e.target.value))}
                >
                  {assistants.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} (#{a.id})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="fontumi-assistant"
                  type="number"
                  min={1}
                  value={assistantId}
                  onChange={(e) => setAssistantId(Number(e.target.value) || 24573)}
                />
              )}
            </div>
          </div>

          <div className="fontumi-scope-box">
            <div className="fontumi-scope-tabs">
              <button
                type="button"
                className={`mode-btn ${callMode === "sku" ? "is-active" : ""}`}
                onClick={() => setCallMode("sku")}
              >
                Reportar material específico
              </button>
              <button
                type="button"
                className={`mode-btn ${callMode === "summary" ? "is-active" : ""}`}
                onClick={() => setCallMode("summary")}
              >
                Reportar resumen crítico ({sortedMaterials.filter((m) => m.status === "critical").length})
              </button>
            </div>

            {callMode === "sku" && (
              <div className="form-field" style={{ marginTop: 10 }}>
                <label htmlFor="fontumi-sku">Material crítico o preventivo a reportar</label>
                <select
                  id="fontumi-sku"
                  value={selectedSku}
                  onChange={(e) => setSelectedSku(e.target.value)}
                >
                  {sortedMaterials.map((m) => (
                    <option key={m.material_id} value={m.material_id}>
                      [{m.status_label}] {m.material_id} — {m.nombre} (Stock {m.stock_actual}/{m.rop} {m.unidad_medida})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <label className="tg-check-row">
            <input
              type="checkbox"
              checked={autoCallOnCritical}
              onChange={(e) => setAutoCallOnCritical(e.target.checked)}
            />
            <span>
              Llamar automáticamente al detectar una salida en bodega que deje un repuesto en estado crítico
            </span>
          </label>

          <div className="fontumi-adv-wrap">
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setShowAdvanced((v) => !v)}
            >
              {showAdvanced ? "Ocultar credenciales y MCP KRONOS ↑" : "Credenciales / URL MCP para Fontumi ↓"}
            </button>

            {showAdvanced && (
              <div className="fontumi-adv-panel">
                <div className="form-field">
                  <label htmlFor="fontumi-token">Token Bearer de Fontumi (opcional para servidor en nube / Vercel)</label>
                  <input
                    id="fontumi-token"
                    type="password"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder={
                      config?.token_ready
                        ? `Sesión activa (${config.masked_token})`
                        : "Pega aquí tu token si no usas sesión OAuth local"
                    }
                  />
                </div>

                {config?.local_oauth_available && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => void handleSave(true)}
                  >
                    Sincronizar sesión OAuth local (~/.mcp-auth)
                  </button>
                )}

                <div className="tg-steps-box">
                  <strong>MCP entrante de KRONOS para conectar dentro de Fontumi:</strong>
                  <div className="mono-subtle" style={{ marginTop: 4, overflowWrap: "anywhere" }}>
                    <code>{kronosMcpUrl}</code> (herramientas: <code>get-critical-materials</code>,{" "}
                    <code>get-material-detail</code>, <code>acknowledge-alert</code>)
                  </div>
                </div>
              </div>
            )}
          </div>

          {recentCalls.length > 0 && (
            <div className="fontumi-calls-box">
              <span className="panel-meta">Últimas llamadas en Fontumi</span>
              <div className="fontumi-calls-list">
                {recentCalls.slice(0, 4).map((c) => (
                  <div key={c.id} className="fontumi-call-row">
                    <span className="mono-tag">#{c.id}</span>
                    <span>{c.phone_number || "Sin número"}</span>
                    <span className="mono-subtle">{c.status || "registrada"}</span>
                    {c.summary && <span className="fontumi-call-summary">{c.summary}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {feedback && (
            <div className={`impact-alert ${feedback.ok ? "is-ok" : "is-warn"}`}>
              {feedback.text}
            </div>
          )}
        </div>

        <div className="modal-foot">
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => void handleSave(false)}
          >
            Guardar configuración
          </button>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cerrar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy || !targetPhone.trim()}
              onClick={() => void handleMakeCall()}
            >
              {busy ? "Conectando llamada..." : "Llamar Ahora con Fontumi"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
