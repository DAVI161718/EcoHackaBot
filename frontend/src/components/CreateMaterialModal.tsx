import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { createMaterial } from "../api";
import type { MaterialCreateResponse } from "../types";
import { ProductPhotoPicker } from "./ProductPhotoPicker";

interface CreateMaterialModalProps {
  warehouses: string[];
  categories: string[];
  defaultWarehouse?: string;
  onClose: () => void;
  onCreated: (res: MaterialCreateResponse) => void;
}

const DEFAULT_CATEGORIES = [
  "Mecánico",
  "Eléctrico",
  "Instrumentación",
  "Válvulas",
  "Consumibles",
  "Lubricantes y Aceites",
];

const CLASS_OPTIONS: Array<{
  code: "B" | "A" | "C" | "D" | "E";
  title: string;
  hint: string;
}> = [
  { code: "B", title: "Clase B · Seguridad de procesos", hint: "Prioridad máxima (Vital)" },
  { code: "A", title: "Clase A · Equipo crítico", hint: "Disponibilidad operativa" },
  { code: "C", title: "Clase C · Alta rotación", hint: "Reposición recurrente" },
  { code: "D", title: "Clase D · Mant. programado", hint: "Compra según plan" },
  { code: "E", title: "Clase E · Parada de planta", hint: "Compra según fecha de parada" },
];

const STEPS = [
  { num: 1, title: "Producto y Foto" },
  { num: 2, title: "Bodega y Stock" },
  { num: 3, title: "Clasificación y Costo" },
] as const;

export function CreateMaterialModal({
  warehouses,
  categories,
  defaultWarehouse = "ALL",
  onClose,
  onCreated,
}: CreateMaterialModalProps) {
  const categoryOptions = Array.from(
    new Set([...DEFAULT_CATEGORIES, ...categories].filter(Boolean))
  );
  const warehouseOptions = warehouses.length > 0 ? warehouses : ["Bodega Principal"];

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Paso 1
  const [nombre, setNombre] = useState("");
  const [categoriaSelect, setCategoriaSelect] = useState(categoryOptions[0] || "Mecánico");
  const [customCategory, setCustomCategory] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [marca, setMarca] = useState("");
  const [numeroParte, setNumeroParte] = useState("");
  const [imageData, setImageData] = useState("");

  // Paso 2
  const [bodegaSelect, setBodegaSelect] = useState(
    defaultWarehouse !== "ALL" && warehouseOptions.includes(defaultWarehouse)
      ? defaultWarehouse
      : warehouseOptions[0]
  );
  const [customBodega, setCustomBodega] = useState("");
  const [ubicacion, setUbicacion] = useState("");
  const [stockActual, setStockActual] = useState(2);
  const [unidadMedida, setUnidadMedida] = useState("UND");
  const [leadTimeDias, setLeadTimeDias] = useState(15);

  // Paso 3
  const [ecoClass, setEcoClass] = useState<"A" | "B" | "C" | "D" | "E">("B");
  const [tipoCodigo, setTipoCodigo] = useState<"Nuevo" | "Existente">("Nuevo");
  const [cantidadInstalada, setCantidadInstalada] = useState(4);
  const [costoUnitario, setCostoUnitario] = useState(450000);
  const [tagEquipo, setTagEquipo] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<MaterialCreateResponse | null>(null);
  const [qrUrl, setQrUrl] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!createdResult) return;
    QRCode.toDataURL(createdResult.material.material_id, {
      width: 160,
      margin: 1,
      color: { dark: "#111318", light: "#FFFFFF" },
    })
      .then(setQrUrl)
      .catch(() => setQrUrl(""));
  }, [createdResult]);

  const effectiveCategoria =
    categoriaSelect === "__CUSTOM__" ? customCategory.trim() : categoriaSelect;
  const effectiveBodega =
    bodegaSelect === "__CUSTOM__" ? customBodega.trim() : bodegaSelect;

  const validateStep = (targetStep: number): boolean => {
    setError(null);
    if (targetStep === 1) {
      if (!nombre.trim()) {
        setError("Escribe el nombre del producto para continuar.");
        return false;
      }
      if (!effectiveCategoria) {
        setError("Selecciona o escribe una categoría.");
        return false;
      }
    }
    if (targetStep === 2) {
      if (!effectiveBodega) {
        setError("Selecciona o escribe la bodega donde estará almacenado.");
        return false;
      }
    }
    return true;
  };

  const goToStep = (next: 1 | 2 | 3) => {
    if (next > step) {
      for (let s = step; s < next; s++) {
        if (!validateStep(s)) return;
      }
    }
    setError(null);
    setStep(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 3) {
      goToStep((step + 1) as 2 | 3);
      return;
    }
    if (!validateStep(1) || !validateStep(2)) return;

    setSaving(true);
    setError(null);
    try {
      const res = await createMaterial({
        material_id: materialId.trim(),
        nombre: nombre.trim(),
        categoria: effectiveCategoria,
        unidad_medida: unidadMedida.trim() || "UND",
        bodega: effectiveBodega,
        ubicacion: ubicacion.trim(),
        ecopetrol_class: ecoClass,
        tipo_codigo: tipoCodigo,
        cantidad_instalada: Math.max(0, Number(cantidadInstalada) || 0),
        horizonte_anios: 1,
        stock_actual: Math.max(0, Number(stockActual) || 0),
        lead_time_dias: Math.max(1, Number(leadTimeDias) || 15),
        costo_unitario: Math.max(0, Number(costoUnitario) || 0),
        tag_equipo: tagEquipo.trim(),
        marca: marca.trim(),
        numero_parte: numeroParte.trim(),
        image_data: imageData,
      });
      setCreatedResult(res);
      onCreated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo registrar el producto.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Registrar nuevo producto"
      onClick={onClose}
    >
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>
              {createdResult
                ? `Producto registrado · ${createdResult.material.material_id}`
                : "Registrar Nuevo Producto"}
            </h2>
            <span className="panel-meta">
              {createdResult
                ? "Disponible inmediatamente en Bodega, Admin y Lector QR."
                : `Paso ${step} de 3 · ${STEPS[step - 1].title}`}
            </span>
          </div>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>

        {createdResult ? (
          <div className="modal-body">
            <div className="created-product-card">
              {createdResult.material.image_data && (
                <img
                  src={createdResult.material.image_data}
                  alt={createdResult.material.nombre}
                  className="created-product-photo"
                />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <span className="mono-tag">{createdResult.material.material_id}</span>
                <h3 style={{ margin: "4px 0" }}>{createdResult.material.nombre}</h3>
                <p className="panel-meta" style={{ margin: "0 0 8px" }}>
                  {createdResult.material.categoria} · {createdResult.material.bodega} ·{" "}
                  {createdResult.material.ubicacion}
                </p>
                <div className="mono-subtle">
                  Stock: {createdResult.material.stock_actual} {createdResult.material.unidad_medida} ·
                  ROP: {createdResult.material.rop} {createdResult.material.unidad_medida}
                </div>
              </div>
              {qrUrl && (
                <div className="qr-print-card" style={{ flexShrink: 0 }}>
                  <img src={qrUrl} alt={`QR ${createdResult.material.material_id}`} />
                </div>
              )}
            </div>

            <div className="modal-foot" style={{ padding: "14px 0 0", borderTop: "1px solid var(--border)" }}>
              <span className="mono-subtle">Guardado en la base de datos compartida de KRONOS.</span>
              <div style={{ display: "flex", gap: 10 }}>
                {qrUrl && (
                  <a
                    className="btn-secondary"
                    href={qrUrl}
                    download={`QR-${createdResult.material.material_id}.png`}
                  >
                    Descargar QR
                  </a>
                )}
                <button type="button" className="btn-primary" onClick={onClose}>
                  Listo
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)}>
            <div className="modal-body">
              {/* Stepper visual */}
              <div className="wizard-stepper" role="tablist" aria-label="Pasos de registro">
                {STEPS.map((s) => {
                  const isActive = step === s.num;
                  const isDone = step > s.num;
                  return (
                    <button
                      key={s.num}
                      type="button"
                      className={`wizard-step ${isActive ? "is-active" : ""} ${isDone ? "is-done" : ""}`}
                      onClick={() => goToStep(s.num)}
                    >
                      <span className="wizard-step-num">{isDone ? "✓" : s.num}</span>
                      <span className="wizard-step-title">{s.title}</span>
                    </button>
                  );
                })}
              </div>

              {step === 1 && (
                <div className="wizard-pane">
                  <div className="wizard-grid-2">
                    <div className="mapping-row">
                      <label htmlFor="new-mat-name">Nombre del producto *</label>
                      <input
                        id="new-mat-name"
                        type="text"
                        className="tg-input"
                        value={nombre}
                        onChange={(e) => setNombre(e.target.value)}
                        placeholder="Ej. Pimpina Aceite Lubricante 20L / Sello Mecánico"
                        autoFocus
                      />
                    </div>

                    <div className="mapping-row">
                      <label htmlFor="new-mat-cat">Categoría / Familia *</label>
                      <select
                        id="new-mat-cat"
                        value={categoriaSelect}
                        onChange={(e) => setCategoriaSelect(e.target.value)}
                      >
                        {categoryOptions.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                        <option value="__CUSTOM__">+ Escribir nueva categoría...</option>
                      </select>
                      {categoriaSelect === "__CUSTOM__" && (
                        <input
                          type="text"
                          className="tg-input"
                          style={{ marginTop: 6 }}
                          value={customCategory}
                          onChange={(e) => setCustomCategory(e.target.value)}
                          placeholder="Nombre de la nueva categoría"
                        />
                      )}
                    </div>

                    <div className="mapping-row">
                      <label htmlFor="new-mat-sku">Código / SKU (opcional)</label>
                      <input
                        id="new-mat-sku"
                        type="text"
                        className="tg-input"
                        value={materialId}
                        onChange={(e) => setMaterialId(e.target.value)}
                        placeholder="Vacío = autogenerar (ej. MAT-101)"
                      />
                    </div>

                    <div className="mapping-row">
                      <label htmlFor="new-mat-part">Marca / N° Parte (opcional)</label>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input
                          id="new-mat-part"
                          type="text"
                          className="tg-input"
                          value={marca}
                          onChange={(e) => setMarca(e.target.value)}
                          placeholder="Marca"
                        />
                        <input
                          type="text"
                          className="tg-input"
                          value={numeroParte}
                          onChange={(e) => setNumeroParte(e.target.value)}
                          placeholder="N° Parte"
                          aria-label="Número de parte"
                        />
                      </div>
                    </div>
                  </div>

                  <ProductPhotoPicker value={imageData} onChange={setImageData} />
                </div>
              )}

              {step === 2 && (
                <div className="wizard-pane">
                  <div className="wizard-grid-2">
                    <div className="mapping-row">
                      <label htmlFor="new-mat-wh">Bodega *</label>
                      <select
                        id="new-mat-wh"
                        value={bodegaSelect}
                        onChange={(e) => setBodegaSelect(e.target.value)}
                      >
                        {warehouseOptions.map((w) => (
                          <option key={w} value={w}>
                            {w}
                          </option>
                        ))}
                        <option value="__CUSTOM__">+ Nueva bodega...</option>
                      </select>
                      {bodegaSelect === "__CUSTOM__" && (
                        <input
                          type="text"
                          className="tg-input"
                          style={{ marginTop: 6 }}
                          value={customBodega}
                          onChange={(e) => setCustomBodega(e.target.value)}
                          placeholder="Nombre de la nueva bodega"
                        />
                      )}
                    </div>

                    <div className="mapping-row">
                      <label htmlFor="new-mat-loc">Ubicación en estantería (opcional)</label>
                      <input
                        id="new-mat-loc"
                        type="text"
                        className="tg-input"
                        value={ubicacion}
                        onChange={(e) => setUbicacion(e.target.value)}
                        placeholder="Ej. PAS-B · FIL-02 · EST-04"
                      />
                    </div>

                    <div className="mapping-row">
                      <label htmlFor="new-mat-stock">Stock inicial en bodega *</label>
                      <input
                        id="new-mat-stock"
                        type="number"
                        min={0}
                        className="tg-input"
                        value={stockActual}
                        onChange={(e) => setStockActual(Number(e.target.value))}
                      />
                    </div>

                    <div className="mapping-row">
                      <label htmlFor="new-mat-unit">Unidad de medida</label>
                      <select
                        id="new-mat-unit"
                        value={unidadMedida}
                        onChange={(e) => setUnidadMedida(e.target.value)}
                      >
                        <option value="UND">UND (Unidad)</option>
                        <option value="KIT">KIT (Juego / Kit)</option>
                        <option value="LT">LT (Litros)</option>
                        <option value="GAL">GAL (Galones)</option>
                        <option value="ROL">ROL (Rollo)</option>
                        <option value="MTS">MTS (Metros)</option>
                      </select>
                    </div>

                    <div className="mapping-row">
                      <label htmlFor="new-mat-lt">Tiempo de entrega del proveedor (días)</label>
                      <input
                        id="new-mat-lt"
                        type="number"
                        min={1}
                        max={365}
                        className="tg-input"
                        value={leadTimeDias}
                        onChange={(e) => setLeadTimeDias(Number(e.target.value))}
                      />
                    </div>

                    <div className="mapping-row">
                      <label htmlFor="new-mat-tag">Máquina o equipo asociado (opcional)</label>
                      <input
                        id="new-mat-tag"
                        type="text"
                        className="tg-input"
                        value={tagEquipo}
                        onChange={(e) => setTagEquipo(e.target.value)}
                        placeholder="Ej. Bomba P-201A / Compresor K-301"
                      />
                    </div>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="wizard-pane">
                  <div className="mapping-row">
                    <label>Criticidad / Clase Operativa</label>
                    <div className="wizard-class-grid">
                      {CLASS_OPTIONS.map((opt) => (
                        <button
                          key={opt.code}
                          type="button"
                          className={`wizard-class-card ${ecoClass === opt.code ? "is-selected" : ""}`}
                          onClick={() => setEcoClass(opt.code)}
                        >
                          <strong>{opt.title}</strong>
                          <span>{opt.hint}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="wizard-grid-3">
                    <div className="mapping-row">
                      <label htmlFor="new-mat-cost">Costo unitario (COP)</label>
                      <input
                        id="new-mat-cost"
                        type="number"
                        min={0}
                        step={1000}
                        className="tg-input"
                        value={costoUnitario}
                        onChange={(e) => setCostoUnitario(Number(e.target.value))}
                      />
                    </div>

                    <div className="mapping-row">
                      <label htmlFor="new-mat-inst">Cant. instalada en planta</label>
                      <input
                        id="new-mat-inst"
                        type="number"
                        min={0}
                        className="tg-input"
                        value={cantidadInstalada}
                        onChange={(e) => setCantidadInstalada(Number(e.target.value))}
                      />
                    </div>

                    <div className="mapping-row">
                      <label htmlFor="new-mat-tipo">Tipo de código (RCA)</label>
                      <select
                        id="new-mat-tipo"
                        value={tipoCodigo}
                        onChange={(e) => setTipoCodigo(e.target.value as "Nuevo" | "Existente")}
                      >
                        <option value="Nuevo">Nuevo (10% instalada)</option>
                        <option value="Existente">Existente (20% instalada)</option>
                      </select>
                    </div>
                  </div>

                  <div className="wizard-summary-box">
                    <strong>Resumen antes de guardar:</strong>
                    <span>
                      {nombre} ({effectiveCategoria}) · {effectiveBodega} · Stock inicial:{" "}
                      <b>{stockActual} {unidadMedida}</b> · Clase {ecoClass}
                    </span>
                  </div>
                </div>
              )}

              {error && <div className="impact-alert is-danger">{error}</div>}
            </div>

            <div className="modal-foot">
              <div>
                {step > 1 ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => goToStep((step - 1) as 1 | 2)}
                  >
                    ← Anterior
                  </button>
                ) : (
                  <span className="mono-subtle">Paso 1 de 3</span>
                )}
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button type="button" className="btn-secondary" onClick={onClose}>
                  Cancelar
                </button>
                {step < 3 ? (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => goToStep((step + 1) as 2 | 3)}
                  >
                    Siguiente →
                  </button>
                ) : (
                  <button type="submit" className="btn-primary" disabled={saving}>
                    {saving ? "Guardando..." : "Guardar producto"}
                  </button>
                )}
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
