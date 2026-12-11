import { useEffect, useMemo, useState } from "react";
import { fetchFontumiConfig, triggerFontumiCall } from "../api";
import type { FontumiConfig, MaterialSummary } from "../types";

interface FontumiCallModalProps {
  materials: MaterialSummary[];
  warehouse: string;
  initialMaterialId?: string;
  bulkSkus?: string[];
  onClose: () => void;
  onNotified?: (msg: string) => void;
}

export function FontumiCallModal({
  materials,
  warehouse,
  initialMaterialId,
  bulkSkus = [],
  onClose,
  onNotified,
}: FontumiCallModalProps) {
  const [config, setConfig] = useState<FontumiConfig | null>(null);
  const [targetPhone, setTargetPhone] = useState("+573245032286");
  const [callMode, setCallMode] = useState<"sku" | "summary">(
    bulkSkus.length >= 2 ? "summary" : "sku"
  );
  const [selectedSku, setSelectedSku] = useState<string>(() => {
    if (initialMaterialId) return initialMaterialId;
    const firstCrit =
      materials.find((m) => m.status === "critical") ||
      materials.find((m) => m.status === "warning") ||
      materials[0];
    return firstCrit?.material_id || "";
  });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const sortedMaterials = useMemo(() => {
    const rank = (s: string) => (s === "critical" ? 0 : s === "warning" ? 1 : 2);
    return [...materials].sort(
      (a, b) => rank(a.status) - rank(b.status) || b.risk_index - a.risk_index
    );
  }, [materials]);

  useEffect(() => {
    fetchFontumiConfig()
      .then((cfg) => {
        setConfig(cfg);
        if (cfg.target_phone) setTargetPhone(cfg.target_phone);
      })
      .catch(() => {
        setFeedback({ ok: false, text: "Configura Fontumi MCP en Configuración > Integraciones." });
      });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const frequentContacts = [
    { label: "Técnico Bodega", phone: config?.target_phone || "+573245032286" },
    { label: "Asesor Compras", phone: config?.advisor_phone || "+573016342812" },
  ];

  const handleMakeCall = async () => {
    if (!targetPhone.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await triggerFontumiCall({
        material_id: callMode === "sku" ? selectedSku : undefined,
        warehouse,
        phone_number: targetPhone.trim(),
        assistant_id: config?.assistant_id,
      });
      setFeedback({ ok: res.ok, text: res.detail });
      onNotified?.(res.detail);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo iniciar la llamada.";
      setFeedback({ ok: false, text: msg });
      onNotified?.(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Llamar con Fontumi"
      onClick={onClose}
    >
      <div className="modal-card modal-card-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <span className="eyebrow">FONTUMI VOZ IA</span>
            <h2>Llamar con Fontumi</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>

        <div className="modal-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {/* Campo 1: Teléfono destino con contactos frecuentes */}
          <div className="form-field">
            <label htmlFor="fontumi-phone">1. Teléfono destino</label>
            <input
              id="fontumi-phone"
              type="tel"
              value={targetPhone}
              onChange={(e) => setTargetPhone(e.target.value)}
              placeholder="+573245032286"
            />
            <div className="contact-chips-row">
              {frequentContacts.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  className={`pill ${targetPhone === c.phone ? "is-active" : ""}`}
                  onClick={() => setTargetPhone(c.phone)}
                >
                  {c.label} ({c.phone})
                </button>
              ))}
            </div>
          </div>

          {/* Campo 2: Modo */}
          <div className="form-field">
            <label>2. Modo de alerta</label>
            <div className="seg-toggle">
              <button
                type="button"
                className={callMode === "sku" ? "is-active" : ""}
                onClick={() => setCallMode("sku")}
              >
                Material específico
              </button>
              <button
                type="button"
                className={callMode === "summary" ? "is-active" : ""}
                onClick={() => setCallMode("summary")}
              >
                Resumen de críticos
              </button>
            </div>

            {callMode === "sku" ? (
              <select
                id="fontumi-sku"
                aria-label="Seleccionar material"
                style={{ marginTop: 8 }}
                value={selectedSku}
                onChange={(e) => setSelectedSku(e.target.value)}
              >
                {sortedMaterials.map((m) => (
                  <option key={m.material_id} value={m.material_id}>
                    [{m.status_label}] {m.material_id} — {m.nombre} ({m.stock_actual}/{m.rop} {m.unidad_medida})
                  </option>
                ))}
              </select>
            ) : (
              <p className="panel-meta" style={{ marginTop: 8 }}>
                {bulkSkus.length >= 2
                  ? `Reportará alerta grupal sobre ${bulkSkus.length} materiales seleccionados (${bulkSkus.slice(0, 4).join(", ")}${bulkSkus.length > 4 ? "..." : ""}).`
                  : "Reportará el resumen priorizado de materiales críticos y preventivos activos."}
              </p>
            )}
          </div>

          {feedback && (
            <div className={`impact-alert ${feedback.ok ? "is-ok" : "is-warn"}`}>
              {feedback.text}
            </div>
          )}
        </div>

        {/* Campo 3: Botón Iniciar llamada */}
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={busy || !targetPhone.trim()}
            onClick={() => void handleMakeCall()}
          >
            {busy ? "Iniciando llamada..." : "Iniciar llamada"}
          </button>
        </div>
      </div>
    </div>
  );
}
