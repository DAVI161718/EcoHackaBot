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
];

const CLASS_HINTS: Record<string, string> = {
  A: "Clase A · Equipo crítico (reposición por PP/SM)",
  B: "Clase B · Seguridad de procesos (prioridad máxima, PP/SM)",
  C: "Clase C · Alta rotación (reposición recurrente, PP/SM)",
  D: "Clase D · Mantenimiento programado (compra según plan)",
  E: "Clase E · Parada de planta (compra según fecha de parada)",
};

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

  const [materialId, setMaterialId] = useState("");
  const [nombre, setNombre] = useState("");
  const [categoriaSelect, setCategoriaSelect] = useState(categoryOptions[0] || "Mecánico");
  const [customCategory, setCustomCategory] = useState("");
  const [unidadMedida, setUnidadMedida] = useState("UND");
  const [bodegaSelect, setBodegaSelect] = useState(
    defaultWarehouse !== "ALL" && warehouseOptions.includes(defaultWarehouse)
      ? defaultWarehouse
      : warehouseOptions[0]
  );
  const [customBodega, setCustomBodega] = useState("");
  const [ubicacion, setUbicacion] = useState("");
  const [ecoClass, setEcoClass] = useState<"A" | "B" | "C" | "D" | "E">("A");
  const [tipoCodigo, setTipoCodigo] = useState<"Nuevo" | "Existente">("Nuevo");
  const [cantidadInstalada, setCantidadInstalada] = useState(10);
  const [stockActual, setStockActual] = useState(2);
  const [leadTimeDias, setLeadTimeDias] = useState(30);
  const [costoUnitario, setCostoUnitario] = useState(1500000);
  const [tagEquipo, setTagEquipo] = useState("");
  const [marca, setMarca] = useState("");
  const [numeroParte, setNumeroParte] = useState("");
  const [imageData, setImageData] = useState("");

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) {
      setError("Escribe el nombre del producto.");
      return;
    }
    if (!effectiveCategoria) {
      setError("Indica una categoría para el producto.");
      return;
    }
    if (!effectiveBodega) {
      setError("Indica una bodega para el producto.");
      return;
    }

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
        lead_time_dias: Math.max(1, Number(leadTimeDias) || 30),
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
            <h2>{createdResult ? `Producto registrado · ${createdResult.material.material_id}` : "Registrar Nuevo Producto"}</h2>
            <span className="panel-meta">
              {createdResult
                ? "Disponible de inmediato en inventario, buscador y lector QR."
                : "Reglas de clasificación A/B/C/D/E y cálculo automático de punto de pedido."}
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
                  ROP: {createdResult.material.rop} uds · Matriz {createdResult.material.matrix_label}
                </div>
              </div>
              {qrUrl && (
                <div className="qr-print-card" style={{ flexShrink: 0 }}>
                  <img src={qrUrl} alt={`QR ${createdResult.material.material_id}`} />
                </div>
              )}
            </div>

            <div className="modal-foot" style={{ padding: "14px 0 0", borderTop: "1px solid var(--border)" }}>
              <span className="mono-subtle">Puedes imprimir esta etiqueta QR o seguir agregando productos.</span>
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
              <ProductPhotoPicker value={imageData} onChange={setImageData} />

              <div className="create-form-grid">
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
                  <label htmlFor="new-mat-name">Nombre del producto *</label>
                  <input
                    id="new-mat-name"
                    type="text"
                    className="tg-input"
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    placeholder="Ej. Sello mecánico bomba centrífuga"
                    required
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
                      placeholder="Nombre de nueva categoría"
                      required
                    />
                  )}
                </div>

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
                      placeholder="Nombre de bodega"
                      required
                    />
                  )}
                </div>

                <div className="mapping-row">
                  <label htmlFor="new-mat-class">Clase oficial Ecopetrol</label>
                  <select
                    id="new-mat-class"
                    value={ecoClass}
                    onChange={(e) => setEcoClass(e.target.value as "A" | "B" | "C" | "D" | "E")}
                  >
                    <option value="B">B · Seguridad de procesos (Vital)</option>
                    <option value="A">A · Disponibilidad operativa (Crítico)</option>
                    <option value="C">C · Alta rotación</option>
                    <option value="D">D · Mantenimiento programado</option>
                    <option value="E">E · Parada de planta</option>
                  </select>
                  <span className="panel-meta">{CLASS_HINTS[ecoClass]}</span>
                </div>

                <div className="mapping-row">
                  <label htmlFor="new-mat-tipo">Tipo de código (Regla RCA)</label>
                  <select
                    id="new-mat-tipo"
                    value={tipoCodigo}
                    onChange={(e) => setTipoCodigo(e.target.value as "Nuevo" | "Existente")}
                  >
                    <option value="Nuevo">Nuevo (RCA = 10% × cant. instalada)</option>
                    <option value="Existente">Existente (RCA = 20% × cant. instalada)</option>
                  </select>
                </div>

                <div className="mapping-row">
                  <label htmlFor="new-mat-stock">Stock inicial</label>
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
                    <option value="ROL">ROL (Rollo)</option>
                    <option value="MTS">MTS (Metros)</option>
                    <option value="GAL">GAL (Galones)</option>
                  </select>
                </div>

                <div className="mapping-row">
                  <label htmlFor="new-mat-inst">Cantidad instalada en planta</label>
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
                  <label htmlFor="new-mat-lt">Tiempo de entrega (días)</label>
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
                  <label htmlFor="new-mat-loc">Ubicación física (opcional)</label>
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
                  <label htmlFor="new-mat-tag">Tag de equipo (opcional)</label>
                  <input
                    id="new-mat-tag"
                    type="text"
                    className="tg-input"
                    value={tagEquipo}
                    onChange={(e) => setTagEquipo(e.target.value)}
                    placeholder="Ej. ACT-105 · Bomba P-201"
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

              {error && <div className="impact-alert is-danger">{error}</div>}
            </div>

            <div className="modal-foot">
              <span className="mono-subtle">
                Disponible para Administrador y Bodeguero
              </span>
              <div style={{ display: "flex", gap: 10 }}>
                <button type="button" className="btn-secondary" onClick={onClose}>
                  Cancelar
                </button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? "Guardando..." : "Guardar producto"}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
