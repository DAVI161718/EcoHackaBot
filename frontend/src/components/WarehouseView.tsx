import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import QRCode from "qrcode";
import { fetchMovementImpact, postMovement, updateMaterialPhoto } from "../api";
import type { AlertRecord, MaterialSummary, MovementImpactResponse, ThemeId } from "../types";
import { statusBadgeClass } from "./PartInspector";
import { ProductPhotoPicker } from "./ProductPhotoPicker";

interface WarehouseViewProps {
  materials: MaterialSummary[];
  selectedSku: string;
  theme?: ThemeId;
  onSelectSku: (sku: string) => void;
  onMovementCommitted: (alert: AlertRecord | null, msg: string) => void;
  onOpenQrLabels: () => void;
  onOpenCreateModal: () => void;
  onPhotoUpdated: () => void;
}

export function WarehouseView({
  materials,
  selectedSku,
  theme = "ecopetrol",
  onSelectSku,
  onMovementCommitted,
  onOpenQrLabels,
  onOpenCreateModal,
  onPhotoUpdated,
}: WarehouseViewProps) {
  const [mode, setMode] = useState<"out" | "in">("out");
  const [qty, setQty] = useState(1);
  const [workOrder, setWorkOrder] = useState("OT-450120");
  const [operator, setOperator] = useState("Operario Turno A");
  const [impact, setImpact] = useState<MovementImpactResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [editingPhoto, setEditingPhoto] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const part =
    materials.find((m) => m.material_id === selectedSku) || materials[0] || null;

  useEffect(() => {
    if (!part) return;
    QRCode.toDataURL(part.material_id, {
      width: 120,
      margin: 1,
      color: { dark: "#111C17", light: "#FFFFFF" },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(""));
  }, [part?.material_id]);

  useEffect(() => {
    setEditingPhoto(false);
  }, [part?.material_id]);

  useEffect(() => {
    if (!part) return;
    let cancelled = false;
    fetchMovementImpact(part.material_id, mode, qty)
      .then((res) => {
        if (!cancelled) setImpact(res);
      })
      .catch(() => {
        if (!cancelled) setImpact(null);
      });
    return () => {
      cancelled = true;
    };
  }, [part?.material_id, part?.stock_actual, mode, qty]);

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // ignore stop errors
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const handleDetectedQr = (decodedText: string) => {
    const clean = decodedText.trim();
    let candidate = clean;
    try {
      const parsed = JSON.parse(clean) as { sku?: string; material_id?: string };
      candidate = parsed.material_id || parsed.sku || clean;
    } catch {
      // plain SKU text
    }
    const found = materials.find(
      (m) => m.material_id.toUpperCase() === candidate.toUpperCase()
    );
    if (found) {
      onSelectSku(found.material_id);
      setQty(1);
      setCameraError(null);
      void stopCamera();
    } else {
      setCameraError(`QR leído ("${candidate}"), pero no corresponde a un SKU de la bodega activa.`);
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    try {
      const scanner = new Html5Qrcode("qr-reader-region");
      scannerRef.current = scanner;
      setCameraActive(true);
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decoded) => handleDetectedQr(decoded),
        () => {
          // ignore frame decode misses
        }
      );
    } catch (err) {
      setCameraActive(false);
      scannerRef.current = null;
      const msg = err instanceof Error ? err.message : String(err);
      setCameraError(
        `No se pudo iniciar la cámara web (${msg}). Puedes escanear una foto QR o usar el selector rápido.`
      );
    }
  };

  const handleScanImageFile = async (file: File) => {
    setCameraError(null);
    try {
      const scanner = new Html5Qrcode("qr-file-temp");
      const decoded = await scanner.scanFile(file, false);
      scanner.clear();
      handleDetectedQr(decoded);
    } catch {
      setCameraError("No se detectó un código QR válido en la imagen seleccionada.");
    }
  };

  const handleConfirm = async () => {
    if (!part) return;
    setSubmitting(true);
    try {
      const res = await postMovement({
        material_id: part.material_id,
        movement_type: mode,
        quantity: qty,
        work_order: workOrder,
        operator,
      });
      setQty(1);
      const actionVerb = mode === "out" ? "Salida registrada" : "Entrada registrada";
      const tgNote = res.telegram_notified ? " · Advertencia enviada a Telegram" : "";
      onMovementCommitted(
        res.alert_created,
        `${actionVerb}: ${res.movement.quantity} uds de ${part.material_id}. Nuevo stock: ${res.updated_material.stock_actual} uds.${tgNote}`
      );
    } catch (err) {
      onMovementCommitted(
        null,
        err instanceof Error ? err.message : "Error al registrar el movimiento."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!part) {
    return (
      <main className="view-container">
        <p className="panel-meta">No hay materiales disponibles en la bodega seleccionada.</p>
      </main>
    );
  }

  const afterQty =
    impact?.stock_after ??
    (mode === "out" ? Math.max(0, part.stock_actual - qty) : part.stock_actual + qty);
  const isInvalidOut = mode === "out" && qty > part.stock_actual;

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Operación en Piso de Bodega (Celular &amp; Cámara QR)</h1>
          <p className="page-sub">
            Escanea la etiqueta QR con la cámara o selecciona un material para consultar fila/estante y evaluar impacto
            antes de retirar.
          </p>
        </div>
        <div className="mode-switch" role="group" aria-label="Acciones de bodega">
          <button
            className="btn-primary"
            onClick={onOpenCreateModal}
            type="button"
          >
            + Nuevo producto
          </button>
          <button
            className={`pill ${mode === "out" ? "is-active" : ""}`}
            onClick={() => setMode("out")}
            type="button"
          >
            Registrar Salida (-)
          </button>
          <button
            className={`pill ${mode === "in" ? "is-active" : ""}`}
            onClick={() => setMode("in")}
            type="button"
          >
            Registrar Entrada (+)
          </button>
        </div>
      </div>

      <div className="warehouse-grid">
        <section className="panel scanner-panel">
          <div className="panel-header">
            <h2>Lector QR con Cámara Web</h2>
            <span className="mono-subtle">Sin hardware adicional · HTML5 Camera</span>
          </div>

          <div className="camera-controls">
            {!cameraActive ? (
              <button type="button" className="btn-primary" onClick={() => void startCamera()}>
                Activar Cámara QR
              </button>
            ) : (
              <button type="button" className="btn-secondary" onClick={() => void stopCamera()}>
                Detener Cámara
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => fileInputRef.current?.click()}
            >
              Escanear Imagen QR
            </button>
            <button type="button" className="btn-gold" onClick={onOpenQrLabels}>
              Imprimir Etiquetas QR
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleScanImageFile(file);
                e.target.value = "";
              }}
            />
          </div>

          <div id="qr-file-temp" style={{ display: "none" }} />

          <div className="camera-viewport">
            <div
              id="qr-reader-region"
              style={{ display: cameraActive ? "block" : "none" }}
            />
            {!cameraActive && (
              <div className="camera-hud">
                <svg className="scan-brackets" viewBox="0 0 360 210" fill="none" aria-hidden="true">
                  <path
                    d="M2 24V8a6 6 0 0 1 6-6h16"
                    stroke={theme === "econova" ? "#c4b5fd" : "#34d399"}
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                  <path
                    d="M336 2h16a6 6 0 0 1 6 6v16"
                    stroke={theme === "econova" ? "#c4b5fd" : "#34d399"}
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                  <path
                    d="M2 186v16a6 6 0 0 0 6 6h16"
                    stroke={theme === "econova" ? "#c4b5fd" : "#34d399"}
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                  <path
                    d="M336 208h16a6 6 0 0 0 6-6v-16"
                    stroke={theme === "econova" ? "#c4b5fd" : "#34d399"}
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="scan-beam" />
                <div className="qr-label-card">
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt={`QR ${part.material_id}`} width={76} height={76} />
                  ) : null}
                  <div className="qr-meta">
                    <span className="qr-detected">SKU activo en visor</span>
                    <strong>{part.material_id}</strong>
                    <span>{part.nombre}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {cameraError && (
            <div style={{ padding: "0 20px 12px", color: "var(--warn-ink)", fontSize: 13 }}>
              {cameraError}
            </div>
          )}

          <div className="quick-scan-list">
            <span className="quick-label">Acceso rápido o selección manual de repuesto:</span>
            <div className="quick-buttons">
              {materials.slice(0, 6).map((m) => (
                <button
                  key={m.material_id}
                  type="button"
                  className={`quick-btn ${m.material_id === part.material_id ? "is-active" : ""}`}
                  onClick={() => {
                    onSelectSku(m.material_id);
                    setQty(1);
                  }}
                >
                  {m.material_id}
                </button>
              ))}
            </div>
            <select
              className="manual-sku-select"
              aria-label="Seleccionar repuesto por SKU o nombre"
              value={part.material_id}
              onChange={(e) => {
                onSelectSku(e.target.value);
                setQty(1);
              }}
            >
              {materials.map((m) => (
                <option key={m.material_id} value={m.material_id}>
                  {m.material_id} — {m.nombre} ({m.stock_actual} uds)
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="mobile-preview-wrap" aria-label="Vista móvil de bodega">
          <div className="phone-frame">
            <div className="phone-notch" aria-hidden="true" />
            <div className="phone-screen">
              <div className="phone-top">
                <span className="phone-brand-wrap">
                  <img
                    src={theme === "econova" ? "/kronos-icon-econova.png" : "/kronos-icon-ecopetrol.png"}
                    alt=""
                    className="phone-brand-icon"
                  />
                  <span className="phone-brand">
                    {theme === "econova" ? "KRONOS · Econova" : "KRONOS · Ecopetrol"}
                  </span>
                </span>
                <span className={`status-badge ${statusBadgeClass(part.status)}`}>
                  {part.matrix_label}
                </span>
              </div>

              <div className="phone-part-head">
                <div className="phone-part-head-row">
                  <div>
                    <span className="mono-tag">{part.material_id}</span>
                    <h3>{part.nombre}</h3>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
                    disabled={photoBusy}
                    onClick={() => setEditingPhoto((v) => !v)}
                  >
                    {part.image_data ? "Cambiar foto" : "+ Foto"}
                  </button>
                </div>
                {part.image_data && (
                  <img
                    src={part.image_data}
                    alt={part.nombre}
                    className="phone-part-photo"
                  />
                )}
              </div>

              {editingPhoto && (
                <ProductPhotoPicker
                  value={part.image_data || ""}
                  onChange={(dataUrl) => {
                    setPhotoBusy(true);
                    updateMaterialPhoto(part.material_id, dataUrl)
                      .then(() => {
                        setEditingPhoto(false);
                        onPhotoUpdated();
                      })
                      .catch(() => {})
                      .finally(() => setPhotoBusy(false));
                  }}
                />
              )}

              <div className="location-banner">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
                <div>
                  <span className="loc-label">Ubicación exacta</span>
                  <strong className="loc-coord">
                    {part.bodega} · {part.ubicacion}
                  </strong>
                </div>
              </div>

              <div className="specs-list">
                {part.specs.map((s, idx) => (
                  <div key={idx} className="spec-item">
                    <span>{s.k}</span>
                    <strong>{s.v}</strong>
                  </div>
                ))}
              </div>

              <div className="impact-simulator">
                <div className="impact-qty-row">
                  <span>{mode === "out" ? "Cantidad a retirar:" : "Cantidad a ingresar:"}</span>
                  <div className="stepper">
                    <button
                      type="button"
                      aria-label="Disminuir"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                    >
                      -
                    </button>
                    <strong>{qty}</strong>
                    <button
                      type="button"
                      aria-label="Aumentar"
                      onClick={() => setQty((q) => Math.min(100, q + 1))}
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="ot-input-row">
                  <input
                    type="text"
                    value={workOrder}
                    onChange={(e) => setWorkOrder(e.target.value)}
                    placeholder="Orden de Trabajo (OT)"
                    aria-label="Orden de trabajo"
                  />
                  <input
                    type="text"
                    value={operator}
                    onChange={(e) => setOperator(e.target.value)}
                    placeholder="Operario / Técnico"
                    aria-label="Operario responsable"
                  />
                </div>

                <div className="impact-metrics">
                  <div>
                    <span>Stock actual</span>
                    <strong>
                      {part.stock_actual} {part.unidad_medida}
                    </strong>
                  </div>
                  <div className="arrow-sep" aria-hidden="true">
                    →
                  </div>
                  <div>
                    <span>Quedarían</span>
                    <strong
                      className={
                        impact?.severity === "danger"
                          ? "text-danger"
                          : impact?.severity === "warning"
                            ? "text-warn"
                            : "text-ok"
                      }
                    >
                      {afterQty} {part.unidad_medida}
                    </strong>
                  </div>
                  <div>
                    <span>Stock seguro</span>
                    <strong>
                      {part.safety_stock} {part.unidad_medida}
                    </strong>
                  </div>
                </div>

                <div
                  className={`impact-alert ${
                    impact?.severity === "danger"
                      ? "is-danger"
                      : impact?.severity === "warning"
                        ? "is-warning"
                        : "is-ok"
                  }`}
                >
                  <strong>
                    {impact?.severity === "danger"
                      ? "Impacto Crítico antes de confirmar:"
                      : impact?.severity === "warning"
                        ? "Advertencia Preventiva (ROP):"
                        : "Estado Operativo:"}
                  </strong>
                  <span>{impact?.message ?? "Calculando impacto en vivo..."}</span>
                </div>

                <button
                  className="btn-confirm-move"
                  type="button"
                  disabled={submitting || isInvalidOut}
                  onClick={() => void handleConfirm()}
                >
                  {submitting
                    ? "Procesando en tiempo real..."
                    : mode === "out"
                      ? impact?.will_trigger_order
                        ? "Confirmar Salida y Alertar al Planificador"
                        : "Confirmar Salida en Bodega"
                      : "Confirmar Entrada en Estantería"}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
