import { useEffect, useState } from "react";
import { createMaterial, deleteMaterial, updateMaterial } from "../api";
import type { MaterialSummary } from "../types";
import { ProductPhotoPicker } from "./ProductPhotoPicker";

interface FichaTecnicaDrawerProps {
  material: MaterialSummary | null;
  warehouses: string[];
  categories: string[];
  defaultWarehouse?: string;
  isAdmin: boolean;
  onClose: () => void;
  onSaved: (saved: MaterialSummary, isNew: boolean) => void;
  onDeleted: (sku: string) => void;
}

type DrawerTab = "identificacion" | "parametros" | "ubicacion";

const DEFAULT_CATEGORIES = [
  "Mecánico",
  "Eléctrico",
  "Instrumentación",
  "Válvulas",
  "Consumibles",
];

function extractSpec(material: MaterialSummary | null, key: string): string {
  if (!material) return "";
  const found = material.specs.find((s) => s.k.toLowerCase() === key.toLowerCase());
  return found ? found.v : "";
}

export function FichaTecnicaDrawer({
  material,
  warehouses,
  categories,
  defaultWarehouse = "ALL",
  isAdmin,
  onClose,
  onSaved,
  onDeleted,
}: FichaTecnicaDrawerProps) {
  const isNew = material === null;
  const categoryOptions = Array.from(
    new Set([...DEFAULT_CATEGORIES, ...categories, material?.categoria || ""].filter(Boolean))
  );
  const warehouseOptions = Array.from(
    new Set([
      ...(warehouses.length > 0 ? warehouses : ["Bodega Principal"]),
      material?.bodega || "",
    ].filter(Boolean))
  );

  const [activeTab, setActiveTab] = useState<DrawerTab>("identificacion");
  const [materialId, setMaterialId] = useState(material?.material_id || "");
  const [nombre, setNombre] = useState(material?.nombre || "");
  const [categoriaSelect, setCategoriaSelect] = useState(
    material?.categoria || categoryOptions[0] || "Mecánico"
  );
  const [customCategory, setCustomCategory] = useState("");
  const [marca, setMarca] = useState(() => extractSpec(material, "Marca"));
  const [numeroParte, setNumeroParte] = useState(() => extractSpec(material, "N° Parte"));
  const [tipoCodigo, setTipoCodigo] = useState<"Nuevo" | "Existente">(
    material?.tipo_codigo === "Nuevo" ? "Nuevo" : isNew ? "Nuevo" : "Existente"
  );
  const [horizonteAnios, setHorizonteAnios] = useState<1 | 2>(
    material?.horizonte_anios === 2 ? 2 : 1
  );
  const [ecoClass, setEcoClass] = useState<"A" | "B" | "C" | "D" | "E">(
    (["A", "B", "C", "D", "E"].includes((material?.ecopetrol_class || "").toUpperCase())
      ? material!.ecopetrol_class.toUpperCase()
      : "A") as "A" | "B" | "C" | "D" | "E"
  );
  const [imageData, setImageData] = useState(material?.image_data || "");

  // Parámetros e Inventario
  const [stockActual, setStockActual] = useState(material?.stock_actual ?? 2);
  const [stockTransito, setStockTransito] = useState(material?.stock_transito ?? 0);
  const [unidadMedida, setUnidadMedida] = useState(material?.unidad_medida || "UND");
  const [ropPreview, setRopPreview] = useState(material?.rop ?? 1);
  const [leadTimeDias, setLeadTimeDias] = useState(material?.lead_time_dias ?? 30);
  const [costoUnitario, setCostoUnitario] = useState(material?.costo_unitario ?? 1500000);
  const [cantidadInstalada, setCantidadInstalada] = useState(material?.cantidad_instalada ?? 10);

  // Ubicación y Equipo
  const [bodegaSelect, setBodegaSelect] = useState(
    material?.bodega ||
      (defaultWarehouse !== "ALL" && warehouseOptions.includes(defaultWarehouse)
        ? defaultWarehouse
        : warehouseOptions[0])
  );
  const [customBodega, setCustomBodega] = useState("");
  const [ubicacion, setUbicacion] = useState(material?.ubicacion || "");
  const [tagEquipo, setTagEquipo] = useState(material?.tag_equipo || "");

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const effectiveCategoria =
    categoriaSelect === "__CUSTOM__" ? customCategory.trim() : categoriaSelect;
  const effectiveBodega =
    bodegaSelect === "__CUSTOM__" ? customBodega.trim() : bodegaSelect;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) {
      setActiveTab("identificacion");
      setError("El nombre del producto es obligatorio.");
      return;
    }
    if (!effectiveCategoria || !effectiveBodega) {
      setError("Indica una categoría y bodega válidas.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const commonPayload = {
        nombre: nombre.trim(),
        categoria: effectiveCategoria,
        unidad_medida: unidadMedida.trim() || "UND",
        bodega: effectiveBodega,
        ubicacion: ubicacion.trim(),
        ecopetrol_class: ecoClass,
        tipo_codigo: tipoCodigo,
        cantidad_instalada: Math.max(0, Number(cantidadInstalada) || 0),
        horizonte_anios: horizonteAnios,
        stock_actual: Math.max(0, Number(stockActual) || 0),
        stock_transito: Math.max(0, Number(stockTransito) || 0),
        lead_time_dias: Math.max(1, Number(leadTimeDias) || 30),
        costo_unitario: Math.max(0, Number(costoUnitario) || 0),
        tag_equipo: tagEquipo.trim(),
        marca: marca.trim(),
        numero_parte: numeroParte.trim(),
        image_data: imageData,
      };
      if (isNew) {
        const res = await createMaterial({
          material_id: materialId.trim(),
          ...commonPayload,
        });
        onSaved(res.material, true);
      } else {
        const res = await updateMaterial(material.material_id, commonPayload);
        onSaved(res.material, false);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron guardar los cambios.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!material || !isAdmin) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteMaterial(material.material_id);
      onDeleted(material.material_id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar el producto.");
      setDeleting(false);
    }
  };

  return (
    <div className="modal-backdrop modal-backdrop-top" role="dialog" aria-modal="true" aria-label="Ficha técnica de material" onClick={onClose}>
      <div className="modal-card modal-card-form" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <span className="mono-tag">{isNew ? "NUEVO SKU" : material.material_id}</span>
            <h2 style={{ margin: "4px 0 0" }}>{isNew ? "Nuevo material maestro" : "Ficha técnica del material"}</h2>
            {!isNew && (
              <p className="panel-meta" style={{ margin: "3px 0 0" }}>
                {material.matrix_label} · Riesgo {material.risk_index}/100 · {material.status_label}
              </p>
            )}
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>

        <div className="drawer-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "identificacion"}
            className={`drawer-tab-btn ${activeTab === "identificacion" ? "is-active" : ""}`}
            onClick={() => setActiveTab("identificacion")}
          >
            Identificación
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "parametros"}
            className={`drawer-tab-btn ${activeTab === "parametros" ? "is-active" : ""}`}
            onClick={() => setActiveTab("parametros")}
          >
            Parámetros e Inventario
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "ubicacion"}
            className={`drawer-tab-btn ${activeTab === "ubicacion" ? "is-active" : ""}`}
            onClick={() => setActiveTab("ubicacion")}
          >
            Ubicación y Equipo
          </button>
        </div>

        <form onSubmit={handleSave} className="floating-modal-form">
          <div className="drawer-body">
          {activeTab === "identificacion" && (
            <div className="drawer-tab-panel">
              <ProductPhotoPicker value={imageData} onChange={setImageData} />

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="ft-sku">SKU / Código</label>
                  <input
                    id="ft-sku"
                    type="text"
                    value={materialId}
                    disabled={!isNew}
                    onChange={(e) => setMaterialId(e.target.value)}
                    placeholder="Auto si queda vacío (ej. MAT-101)"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="ft-class">Clase Ecopetrol</label>
                  <select
                    id="ft-class"
                    value={ecoClass}
                    onChange={(e) => setEcoClass(e.target.value as "A" | "B" | "C" | "D" | "E")}
                  >
                    <option value="A">A — Disponibilidad operativa</option>
                    <option value="B">B — Seguridad de procesos</option>
                    <option value="C">C — Alta rotación</option>
                    <option value="D">D — Mantenimiento programado</option>
                    <option value="E">E — Parada de planta</option>
                  </select>
                </div>
              </div>

              <div className="form-field">
                <label htmlFor="ft-name">Nombre del material *</label>
                <input
                  id="ft-name"
                  type="text"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej. Sello mecánico bomba centrífuga"
                  required
                />
              </div>

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="ft-cat">Categoría</label>
                  <select
                    id="ft-cat"
                    value={categoriaSelect}
                    onChange={(e) => setCategoriaSelect(e.target.value)}
                  >
                    {categoryOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                    <option value="__CUSTOM__">+ Nueva categoría...</option>
                  </select>
                </div>
                {categoriaSelect === "__CUSTOM__" ? (
                  <div className="form-field">
                    <label htmlFor="ft-cat-custom">Nombre categoría</label>
                    <input
                      id="ft-cat-custom"
                      type="text"
                      value={customCategory}
                      onChange={(e) => setCustomCategory(e.target.value)}
                      placeholder="Ej. Hidráulica"
                    />
                  </div>
                ) : (
                  <div className="form-field">
                    <label htmlFor="ft-marca">Marca</label>
                    <input
                      id="ft-marca"
                      type="text"
                      value={marca}
                      onChange={(e) => setMarca(e.target.value)}
                      placeholder="Ej. Flowserve / SKF"
                    />
                  </div>
                )}
              </div>

              {categoriaSelect === "__CUSTOM__" && (
                <div className="form-field">
                  <label htmlFor="ft-marca-2">Marca</label>
                  <input
                    id="ft-marca-2"
                    type="text"
                    value={marca}
                    onChange={(e) => setMarca(e.target.value)}
                    placeholder="Ej. Flowserve / SKF"
                  />
                </div>
              )}

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="ft-np">N° de parte</label>
                  <input
                    id="ft-np"
                    type="text"
                    value={numeroParte}
                    onChange={(e) => setNumeroParte(e.target.value)}
                    placeholder="Ej. NP-S-042"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="ft-rca">Regla RCA</label>
                  <div className="rca-select-pair">
                    <select
                      id="ft-rca"
                      value={tipoCodigo}
                      onChange={(e) => setTipoCodigo(e.target.value as "Nuevo" | "Existente")}
                    >
                      <option value="Existente">Existente (20% o 3a)</option>
                      <option value="Nuevo">Nuevo (10% inst.)</option>
                    </select>
                    <select
                      aria-label="Horizonte"
                      value={horizonteAnios}
                      onChange={(e) => setHorizonteAnios(Number(e.target.value) === 2 ? 2 : 1)}
                    >
                      <option value={1}>1 año</option>
                      <option value={2}>2 años</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "parametros" && (
            <div className="drawer-tab-panel">
              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="ft-stock">Stock físico actual</label>
                  <input
                    id="ft-stock"
                    type="number"
                    min={0}
                    value={stockActual}
                    onChange={(e) => setStockActual(Math.max(0, Number(e.target.value) || 0))}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="ft-transit">Unidades en tránsito</label>
                  <input
                    id="ft-transit"
                    type="number"
                    min={0}
                    value={stockTransito}
                    onChange={(e) => setStockTransito(Math.max(0, Number(e.target.value) || 0))}
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="ft-unit">Unidad de medida</label>
                  <input
                    id="ft-unit"
                    type="text"
                    value={unidadMedida}
                    onChange={(e) => setUnidadMedida(e.target.value)}
                    placeholder="UND / KIT / JGO"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="ft-rop">ROP / Mínimo operativo</label>
                  <input
                    id="ft-rop"
                    type="number"
                    min={0}
                    value={ropPreview}
                    disabled={!isNew}
                    title="Calculado dinámicamente por el motor KRONOS tras guardar"
                    onChange={(e) => setRopPreview(Math.max(0, Number(e.target.value) || 0))}
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="ft-lt">Lead time (días)</label>
                  <input
                    id="ft-lt"
                    type="number"
                    min={1}
                    value={leadTimeDias}
                    onChange={(e) => setLeadTimeDias(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="ft-cost">Costo unitario (COP)</label>
                  <input
                    id="ft-cost"
                    type="number"
                    min={0}
                    step={1000}
                    value={costoUnitario}
                    onChange={(e) => setCostoUnitario(Math.max(0, Number(e.target.value) || 0))}
                  />
                </div>
              </div>

              <div className="form-field">
                <label htmlFor="ft-inst">Cantidad instalada en planta</label>
                <input
                  id="ft-inst"
                  type="number"
                  min={0}
                  value={cantidadInstalada}
                  onChange={(e) => setCantidadInstalada(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>

              {!isNew && (
                <div className="impact-alert impact-alert-inline is-ok">
                  <span>
                    Stock de seguridad actual: <strong>{material.safety_stock} {material.unidad_medida}</strong> · EOQ sugerido: <strong>{material.eoq}</strong> · Posición neta: <strong>{material.net_position}</strong>.
                  </span>
                </div>
              )}
            </div>
          )}

          {activeTab === "ubicacion" && (
            <div className="drawer-tab-panel">
              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="ft-wh">Bodega</label>
                  <select
                    id="ft-wh"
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
                </div>
                {bodegaSelect === "__CUSTOM__" ? (
                  <div className="form-field">
                    <label htmlFor="ft-wh-custom">Nombre bodega</label>
                    <input
                      id="ft-wh-custom"
                      type="text"
                      value={customBodega}
                      onChange={(e) => setCustomBodega(e.target.value)}
                      placeholder="Ej. Refinería Cartagena · B-02"
                    />
                  </div>
                ) : (
                  <div className="form-field">
                    <label htmlFor="ft-loc">Pasillo / Fila / Estante</label>
                    <input
                      id="ft-loc"
                      type="text"
                      value={ubicacion}
                      onChange={(e) => setUbicacion(e.target.value)}
                      placeholder="Ej. PAS-A · FIL-2 · EST-4"
                    />
                  </div>
                )}
              </div>

              {bodegaSelect === "__CUSTOM__" && (
                <div className="form-field">
                  <label htmlFor="ft-loc-2">Pasillo / Fila / Estante</label>
                  <input
                    id="ft-loc-2"
                    type="text"
                    value={ubicacion}
                    onChange={(e) => setUbicacion(e.target.value)}
                    placeholder="Ej. PAS-A · FIL-2 · EST-4"
                  />
                </div>
              )}

              <div className="form-field">
                <label htmlFor="ft-tag">Tag de equipo asociado</label>
                <input
                  id="ft-tag"
                  type="text"
                  value={tagEquipo}
                  onChange={(e) => setTagEquipo(e.target.value)}
                  placeholder="Ej. ACT-014 · Bomba Centrífuga P-101"
                />
              </div>

              {!isNew && isAdmin && (
                <div className="drawer-danger-zone">
                  <div>
                    <strong>Zona administrativa</strong>
                    <p className="panel-meta">
                      Eliminar este repuesto borra sus alertas y movimientos registrados.
                    </p>
                  </div>
                  {!confirmDelete ? (
                    <button
                      type="button"
                      className="btn-danger btn-sm"
                      onClick={() => setConfirmDelete(true)}
                    >
                      Eliminar producto
                    </button>
                  ) : (
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => setConfirmDelete(false)}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        className="btn-danger btn-sm"
                        disabled={deleting}
                        onClick={() => void handleDelete()}
                      >
                        {deleting ? "Eliminando..." : "Confirmar eliminación"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {error && <div className="impact-alert is-danger">{error}</div>}
          </div>

          <div className="modal-foot modal-foot-end">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cerrar
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? "Guardando..." : isNew ? "Crear material" : "Guardar cambios"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
