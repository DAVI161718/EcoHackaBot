import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  embedded?: boolean;
}

function extractSkuFromQrText(rawText: string): string {
  const clean = rawText.trim();
  if (!clean) return "";
  try {
    const parsed = JSON.parse(clean) as { sku?: string; material_id?: string; id?: string };
    if (parsed.material_id || parsed.sku || parsed.id) {
      return String(parsed.material_id || parsed.sku || parsed.id).trim();
    }
  } catch {
    // Texto plano o URL
  }
  try {
    if (clean.startsWith("http://") || clean.startsWith("https://")) {
      const url = new URL(clean);
      const qp = url.searchParams.get("sku") || url.searchParams.get("material_id");
      if (qp) return qp.trim();
      const seg = url.pathname.split("/").filter(Boolean).pop();
      if (seg) return seg.trim();
    }
  } catch {
    // No es URL válida
  }
  return clean;
}

export function WarehouseView({
  materials,
  selectedSku,
  onSelectSku,
  onMovementCommitted,
  onOpenQrLabels,
  onOpenCreateModal,
  onPhotoUpdated,
  embedded = false,
}: WarehouseViewProps) {
  const [mode, setMode] = useState<"out" | "in">("out");
  const [qty, setQty] = useState(1);
  const [workOrder, setWorkOrder] = useState("OT-450120");
  const [operator, setOperator] = useState("Operario Turno A");
  const [impact, setImpact] = useState<MovementImpactResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [searchText, setSearchText] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<string>("");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [qrScanNotice, setQrScanNotice] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [editingPhoto, setEditingPhoto] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const materialsRef = useRef<MaterialSummary[]>(materials);
  materialsRef.current = materials;

  const part =
    materials.find((m) => m.material_id === selectedSku) || materials[0] || null;

  const filteredMatches = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [];
    return materials
      .filter(
        (m) =>
          m.material_id.toLowerCase().includes(q) ||
          m.nombre.toLowerCase().includes(q) ||
          m.ubicacion.toLowerCase().includes(q) ||
          m.categoria.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [materials, searchText]);

  useEffect(() => {
    setEditingPhoto(false);
  }, [part?.material_id]);

  useEffect(() => {
    if (!part) return;
    QRCode.toDataURL(part.material_id, {
      width: 96,
      margin: 1,
      color: { dark: "#111318", light: "#FFFFFF" },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(""));
  }, [part?.material_id]);

  useEffect(() => {
    if (!part) return;
    let cancelled = false;
    fetchMovementImpact(part.material_id, mode, Math.max(1, qty))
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

  const stopScannerInstance = useCallback(async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
      } catch {
        // ignore stop error
      }
      try {
        inst.clear();
      } catch {
        // ignore clear error
      }
    }
  }, []);

  const handleDetectedQr = useCallback(
    (decodedText: string) => {
      const candidate = extractSkuFromQrText(decodedText);
      const currentList = materialsRef.current;
      const found =
        currentList.find(
          (m) => m.material_id.toUpperCase() === candidate.toUpperCase()
        ) ||
        currentList.find((m) =>
          candidate.toUpperCase().includes(m.material_id.toUpperCase())
        );

      if (found) {
        onSelectSku(found.material_id);
        setQty(1);
        setSearchText("");
        setCameraError(null);
        setQrScanNotice(`QR escaneado: ${found.material_id} — ${found.nombre}`);
        setCameraActive(false);
      } else {
        setCameraError(
          `QR leído ("${candidate}"), pero no coincide con ningún producto en la base de datos.`
        );
      }
    },
    [onSelectSku]
  );

  // Inicia la cámara SOLO después de que React haya montado #qr-reader-region en el DOM
  useEffect(() => {
    if (!cameraActive) {
      void stopScannerInstance();
      return;
    }

    let cancelled = false;

    const bootCamera = async () => {
      setCameraError(null);
      setCameraStatus("Iniciando cámara...");

      if (!window.isSecureContext) {
        setCameraError(
          "El navegador bloquea la cámara fuera de HTTPS o localhost. Puedes usar 'Subir imagen QR' o buscar por código."
        );
        setCameraActive(false);
        return;
      }

      // Esperar un frame para asegurar layout de #qr-reader-region
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      if (cancelled) return;

      const hostEl = document.getElementById("qr-reader-region");
      if (!hostEl) {
        setCameraError("No se pudo preparar el visor de cámara en pantalla.");
        setCameraActive(false);
        return;
      }

      const scanner = new Html5Qrcode("qr-reader-region", false);
      scannerRef.current = scanner;

      const config = {
        fps: 10,
        qrbox: (viewW: number, viewH: number) => {
          const edge = Math.max(150, Math.min(240, Math.floor(Math.min(viewW, viewH) * 0.72)));
          return { width: edge, height: edge };
        },
      };

      try {
        await scanner.start(
          { facingMode: "environment" },
          config,
          (decoded) => handleDetectedQr(decoded),
          () => {}
        );
        if (!cancelled) setCameraStatus("Cámara activa · Apunta al código QR");
      } catch {
        // Fallback para laptops o PCs donde facingMode: environment no existe
        try {
          const cams = await Html5Qrcode.getCameras();
          if (!cams || cams.length === 0) {
            throw new Error("No se detectaron cámaras disponibles en este dispositivo.");
          }
          const preferred =
            cams.find((c) => /back|rear|environment|trasera/i.test(c.label)) ||
            cams[0];
          await scanner.start(
            preferred.id,
            config,
            (decoded) => handleDetectedQr(decoded),
            () => {}
          );
          if (!cancelled) setCameraStatus(`Cámara activa (${preferred.label || "Webcam"})`);
        } catch (err2) {
          if (!cancelled) {
            const msg = err2 instanceof Error ? err2.message : String(err2);
            setCameraError(
              `No se pudo abrir la cámara (${msg}). Revisa permisos del navegador o usa 'Subir imagen QR'.`
            );
            setCameraActive(false);
          }
        }
      }
    };

    void bootCamera();
    return () => {
      cancelled = true;
      void stopScannerInstance();
    };
  }, [cameraActive, handleDetectedQr, stopScannerInstance]);

  const handleScanImageFile = async (file: File) => {
    setCameraError(null);
    setQrScanNotice(null);
    let scanner: Html5Qrcode | null = null;
    try {
      scanner = new Html5Qrcode("qr-file-temp", false);
      const decoded = await scanner.scanFile(file, false);
      handleDetectedQr(decoded);
      return;
    } catch {
      // Fallback nativo BarcodeDetector (Chrome/Edge) si existe
      try {
        const BD = (window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (img: ImageBitmap) => Promise<Array<{ rawValue?: string }>>;
          };
        }).BarcodeDetector;
        if (BD) {
          const bmp = await createImageBitmap(file);
          const detector = new BD({ formats: ["qr_code"] });
          const results = await detector.detect(bmp);
          bmp.close();
          if (results.length > 0 && results[0].rawValue) {
            handleDetectedQr(results[0].rawValue);
            return;
          }
        }
      } catch {
        // continuar al mensaje de error
      }
      setCameraError("No se detectó un código QR válido en la imagen seleccionada.");
    } finally {
      if (scanner) {
        try {
          scanner.clear();
        } catch {
          // ignore cleanup error
        }
      }
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && filteredMatches.length > 0) {
      e.preventDefault();
      onSelectSku(filteredMatches[0].material_id);
      setQty(1);
      setSearchText("");
      setQrScanNotice(null);
    }
  };

  const handleConfirm = async () => {
    if (!part) return;
    const safeQty = Math.max(1, Math.round(qty || 1));
    setSubmitting(true);
    try {
      const res = await postMovement({
        material_id: part.material_id,
        movement_type: mode,
        quantity: safeQty,
        work_order: workOrder,
        operator,
      });
      setQty(1);
      setQrScanNotice(null);
      const actionVerb = mode === "out" ? "Salida registrada" : "Entrada registrada";
      const tgNote = res.telegram_notified ? " · Advertencia enviada a Telegram" : "";
      const fmNote = res.fontumi_called ? " · Llamada Fontumi iniciada" : "";
      onMovementCommitted(
        res.alert_created,
        `${actionVerb}: ${res.movement.quantity} ${part.unidad_medida} de ${part.material_id}. Stock actual: ${res.updated_material.stock_actual} ${part.unidad_medida}.${tgNote}${fmNote}`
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
    if (embedded) {
      return (
        <section className="panel warehouse-single-panel">
          <p className="page-sub">No hay materiales disponibles en la bodega seleccionada.</p>
        </section>
      );
    }
    return (
      <main className="view-container">
        <div className="page-head">
          <div>
            <h1>Entradas y Salidas de Bodega</h1>
            <p className="page-sub">No hay materiales disponibles en la bodega seleccionada.</p>
          </div>
          <button type="button" className="btn-primary" onClick={onOpenCreateModal}>
            + Nuevo producto
          </button>
        </div>
      </main>
    );
  }

  const safeQty = Math.max(1, Math.round(qty || 1));
  const afterQty =
    impact?.stock_after ??
    (mode === "out" ? Math.max(0, part.stock_actual - safeQty) : part.stock_actual + safeQty);
  const isInvalidOut = mode === "out" && safeQty > part.stock_actual;

  const panelContent = (
    <section className="panel warehouse-single-panel" aria-label="Registro de movimiento de bodega">
      {embedded && (
        <div className="wh-embedded-modebar">
          <span className="wh-section-kicker" style={{ marginBottom: 0 }}>
            Tipo de movimiento en bodega
          </span>
          <div className="mode-switch" role="group" aria-label="Tipo de movimiento">
            <button
              className={`mode-btn ${mode === "out" ? "is-active" : ""}`}
              onClick={() => setMode("out")}
              type="button"
            >
              Salida (-)
            </button>
            <button
              className={`mode-btn ${mode === "in" ? "is-active" : ""}`}
              onClick={() => setMode("in")}
              type="button"
            >
              Entrada (+)
            </button>
          </div>
        </div>
      )}
      {/* Sección 1: Ubicar material */}
        <div className="wh-lookup-block">
          <div className="wh-section-kicker">Ubicar material</div>
          <div className="wh-lookup-row">
            <div className="search-field wh-search-input">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Buscar por código SKU, nombre, categoría o ubicación..."
                aria-label="Buscar producto en la base de datos"
              />
            </div>

            <div className="wh-qr-actions">
              <button
                type="button"
                className={cameraActive ? "btn-primary" : "btn-secondary"}
                onClick={() => setCameraActive((v) => !v)}
              >
                {cameraActive ? "Cerrar cámara" : "Escanear QR"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => fileInputRef.current?.click()}
              >
                Subir imagen QR
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={onOpenQrLabels}
              >
                Etiquetas QR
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
          </div>

          <div id="qr-file-temp" style={{ display: "none" }} />

          {filteredMatches.length > 0 && (
            <div className="wh-search-results" role="listbox" aria-label="Resultados de búsqueda">
              {filteredMatches.map((m) => (
                <button
                  key={m.material_id}
                  type="button"
                  className={`wh-search-item ${m.material_id === part.material_id ? "is-selected" : ""}`}
                  onClick={() => {
                    onSelectSku(m.material_id);
                    setQty(1);
                    setSearchText("");
                    setQrScanNotice(null);
                  }}
                >
                  <div className="wh-search-item-main">
                    <span className="mono-tag">{m.material_id}</span>
                    <strong>{m.nombre}</strong>
                  </div>
                  <span className="panel-meta">
                    {m.bodega} · {m.ubicacion} · Stock: <strong>{m.stock_actual}</strong> {m.unidad_medida}
                  </span>
                </button>
              ))}
            </div>
          )}

          {!searchText && (
            <select
              className="manual-sku-select"
              style={{ marginTop: 10 }}
              aria-label="O selecciona un producto de la lista"
              value={part.material_id}
              onChange={(e) => {
                onSelectSku(e.target.value);
                setQty(1);
                setQrScanNotice(null);
              }}
            >
              {materials.map((m) => (
                <option key={m.material_id} value={m.material_id}>
                  {m.material_id} — {m.nombre} ({m.stock_actual} {m.unidad_medida}) · {m.ubicacion}
                </option>
              ))}
            </select>
          )}

          {cameraActive && (
            <div className="wh-camera-drawer">
              <div id="qr-reader-region" />
              <span className="panel-meta">
                {cameraStatus || "Apunta la cámara al código QR del repuesto."}
              </span>
            </div>
          )}

          {qrScanNotice && <div className="impact-alert is-ok">{qrScanNotice}</div>}
          {cameraError && <div className="impact-alert is-warning">{cameraError}</div>}
        </div>

        {/* Sección 2: Ficha del producto y registro */}
        <div className="wh-selected-card">
          <div className="wh-section-kicker">
            Detalle y {mode === "out" ? "salida" : "entrada"}
          </div>
          <div className="wh-selected-head">
            <div className="wh-selected-identity">
              {part.image_data && (
                <img
                  src={part.image_data}
                  alt={part.nombre}
                  className="wh-selected-photo"
                />
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className="mono-tag">{part.material_id}</span>
                  <span className={`status-badge ${statusBadgeClass(part.status)}`}>
                    {part.status_label}
                  </span>
                </div>
                <h2 style={{ marginTop: 4 }}>{part.nombre}</h2>
                <span className="panel-meta">
                  {part.categoria} · {part.bodega} · <strong>{part.ubicacion}</strong>
                </span>
              </div>
            </div>

            <div className="wh-selected-head-right">
              <button
                type="button"
                className="btn-secondary"
                style={{ height: 32, fontSize: 12 }}
                disabled={photoBusy}
                onClick={() => setEditingPhoto((v) => !v)}
              >
                {part.image_data ? "Cambiar foto" : "+ Agregar foto"}
              </button>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={`QR ${part.material_id}`}
                  className="wh-mini-qr"
                  title={`Código QR de ${part.material_id}`}
                />
              )}
            </div>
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

          <div className="wh-move-grid">
            <div className="wh-move-fields">
              <div className="wh-qty-box">
                <label htmlFor="wh-qty-input">
                  {mode === "out" ? "Cantidad a sacar" : "Cantidad a ingresar"} ({part.unidad_medida})
                </label>
                <div className="stepper wh-stepper">
                  <button
                    type="button"
                    aria-label="Disminuir cantidad"
                    onClick={() => setQty((q) => Math.max(1, (q || 1) - 1))}
                  >
                    -
                  </button>
                  <input
                    id="wh-qty-input"
                    type="number"
                    min={1}
                    max={100000}
                    className="wh-qty-input"
                    value={qty}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setQty(Number.isNaN(val) ? 1 : Math.max(1, val));
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Aumentar cantidad"
                    onClick={() => setQty((q) => Math.min(100000, (q || 1) + 1))}
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="ot-input-row">
                <div className="mapping-row">
                  <label htmlFor="wh-ot">Orden de trabajo (OT)</label>
                  <input
                    id="wh-ot"
                    type="text"
                    value={workOrder}
                    onChange={(e) => setWorkOrder(e.target.value)}
                    placeholder="OT-450120"
                  />
                </div>
                <div className="mapping-row">
                  <label htmlFor="wh-op">Responsable</label>
                  <input
                    id="wh-op"
                    type="text"
                    value={operator}
                    onChange={(e) => setOperator(e.target.value)}
                    placeholder="Nombre del operario"
                  />
                </div>
              </div>
            </div>

            <div className="wh-impact-box">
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
                  <span>Mínimo</span>
                  <strong>
                    {part.rop} {part.unidad_medida}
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
                    ? "Alerta crítica:"
                    : impact?.severity === "warning"
                      ? "Advertencia preventiva:"
                      : "Estado operativo:"}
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
                  ? "Registrando movimiento..."
                  : mode === "out"
                    ? `Confirmar Salida (-${safeQty} ${part.unidad_medida})`
                    : `Confirmar Entrada (+${safeQty} ${part.unidad_medida})`}
              </button>
            </div>
          </div>
        </div>
      </section>
  );

  if (embedded) {
    return panelContent;
  }

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Entradas y Salidas de Bodega</h1>
          <p className="page-sub">
            Escanea el QR o busca un producto para registrar su{" "}
            {mode === "out" ? "salida de estantería" : "entrada a inventario"}.
          </p>
        </div>
        <div className="wh-head-actions">
          <button type="button" className="btn-primary" onClick={onOpenCreateModal}>
            + Nuevo producto
          </button>
          <div className="mode-switch" role="group" aria-label="Tipo de movimiento">
            <button
              className={`mode-btn ${mode === "out" ? "is-active" : ""}`}
              onClick={() => setMode("out")}
              type="button"
            >
              Salida (-)
            </button>
            <button
              className={`mode-btn ${mode === "in" ? "is-active" : ""}`}
              onClick={() => setMode("in")}
              type="button"
            >
              Entrada (+)
            </button>
          </div>
        </div>
      </div>
      {panelContent}
    </main>
  );
}
