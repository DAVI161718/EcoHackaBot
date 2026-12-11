import { useEffect, useState } from "react";
import { deleteMaterial, updateMaterial } from "../api";
import type { MaterialSummary } from "../types";
import { ProductPhotoPicker } from "./ProductPhotoPicker";

interface EditMaterialModalProps {
  material: MaterialSummary;
  warehouses: string[];
  categories: string[];
  onClose: () => void;
  onSaved: (updated: MaterialSummary) => void;
  onDeleted: (sku: string) => void;
}

const DEFAULT_CATEGORIES = [
  "Mecánico",
  "Eléctrico",
  "Instrumentación",
  "Válvulas",
  "Consumibles",
];

function extractSpec(material: MaterialSummary, key: string): string {
  const found = material.specs.find((s) => s.k.toLowerCase() === key.toLowerCase());
  return found ? found.v : "";
}

export function EditMaterialModal({
  material,
  warehouses,
  categories,
  onClose,
  onSaved,
  onDeleted,
}: EditMaterialModalProps) {
  const categoryOptions = Array.from(
    new Set([...DEFAULT_CATEGORIES, ...categories, material.categoria].filter(Boolean))
  );
  const warehouseOptions = Array.from(
    new Set([...(warehouses.length > 0 ? warehouses : ["Bodega Principal"]), material.bodega].filter(Boolean))
  );

  const [nombre, setNombre] = useState(material.nombre);
  const [categoriaSelect, setCategoriaSelect] = useState(material.categoria || categoryOptions[0]);
  const [customCategory, setCustomCategory] = useState("");
  const [unidadMedida, setUnidadMedida] = useState(material.unidad_medida || "UND");
  const [bodegaSelect, setBodegaSelect] = useState(material.bodega || warehouseOptions[0]);
  const [customBodega, setCustomBodega] = useState("");
  const [ubicacion, setUbicacion] = useState(material.ubicacion || "");
  const [ecoClass, setEcoClass] = useState<"A" | "B" | "C" | "D" | "E">(
    (["A", "B", "C", "D", "E"].includes((material.ecopetrol_class || "").toUpperCase())
      ? material.ecopetrol_class.toUpperCase()
      : "A") as "A" | "B" | "C" | "D" | "E"
  );
  const [tipoCodigo, setTipoCodigo] = useState<"Nuevo" | "Existente">(
    material.tipo_codigo === "Nuevo" ? "Nuevo" : "Existente"
  );
  const [cantidadInstalada, setCantidadInstalada] = useState(material.cantidad_instalada || 0);
  const [stockActual, setStockActual] = useState(material.stock_actual);
  const [stockTransito, setStockTransito] = useState(material.stock_transito || 0);
  const [leadTimeDias, setLeadTimeDias] = useState(material.lead_time_dias || 30);
  const [costoUnitario, setCostoUnitario] = useState(material.costo_unitario || 0);
  const [tagEquipo, setTagEquipo] = useState(material.tag_equipo || "");
  const [marca, setMarca] = useState(() => extractSpec(material, "Marca"));
  const [numeroParte, setNumeroParte] = useState(() => extractSpec(material, "N° Parte"));
  const [imageData, setImageData] = useState(material.image_data || "");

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
      const res = await updateMaterial(material.material_id, {
        nombre: nombre.trim(),
        categoria: effectiveCategoria,
        unidad_medida: unidadMedida.trim() || "UND",
        bodega: effectiveBodega,
        ubicacion: ubicacion.trim(),
        ecopetrol_class: ecoClass,
        tipo_codigo: tipoCodigo,
        cantidad_instalada: Math.max(0, Number(cantidadInstalada) || 0),
        horizonte_anios: material.horizonte_anios || 1,
        stock_actual: Math.max(0, Number(stockActual) || 0),
        stock_transito: Math.max(0, Number(stockTransito) || 0),
        lead_time_dias: Math.max(1, Number(leadTimeDias) || 30),
        costo_unitario: Math.max(0, Number(costoUnitario) || 0),
        tag_equipo: tagEquipo.trim(),
        marca: marca.trim(),
        numero_parte: numeroParte.trim(),
        image_data: imageData,
      });
      onSaved(res.material);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron guardar los cambios.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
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
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Editar producto ${material.material_id}`}
      onClick={onClose}
    >
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>Editar Producto · {material.material_id}</h2>
            <span className="panel-meta">
              Corrige cualquier dato, cambia la foto o elimina el producto del inventario.
            </span>
          </div>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)}>
          <div className="modal-body">
            <ProductPhotoPicker value={imageData} onChange={setImageData} />

            <div className="create-form-grid">
              <div className="mapping-row">
                <label htmlFor="edit-mat-name">Nombre del producto *</label>
                <input
                  id="edit-mat-name"
                  type="text"
                  className="tg-input"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  required
                />
              </div>

              <div className="mapping-row">
                <label htmlFor="edit-mat-cat">Categoría / Familia *</label>
                <select
                  id="edit-mat-cat"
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
                <label htmlFor="edit-mat-wh">Bodega *</label>
                <select
                  id="edit-mat-wh"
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
                <label htmlFor="edit-mat-loc">Ubicación en bodega</label>
                <input
                  id="edit-mat-loc"
                  type="text"
                  className="tg-input"
                  value={ubicacion}
                  onChange={(e) => setUbicacion(e.target.value)}
                  placeholder="Ej. PAS-B · FIL-02 · EST-04"
                />
              </div>

              <div className="mapping-row">
                <label htmlFor="edit-mat-stock">Stock actual (en estantería)</label>
                <input
                  id="edit-mat-stock"
                  type="number"
                  min={0}
                  className="tg-input"
                  value={stockActual}
                  onChange={(e) => setStockActual(Number(e.target.value))}
                />
              </div>

              <div className="mapping-row">
                <label htmlFor="edit-mat-trans">En tránsito (pedidos en camino)</label>
                <input
                  id="edit-mat-trans"
                  type="number"
                  min={0}
                  className="tg-input"
                  value={stockTransito}
                  onChange={(e) => setStockTransito(Number(e.target.value))}
                />
              </div>

              <div className="mapping-row">
                <label htmlFor="edit-mat-class">Clase oficial Ecopetrol</label>
                <select
                  id="edit-mat-class"
                  value={ecoClass}
                  onChange={(e) => setEcoClass(e.target.value as "A" | "B" | "C" | "D" | "E")}
                >
                  <option value="B">B · Seguridad de procesos (Vital)</option>
                  <option value="A">A · Disponibilidad operativa (Crítico)</option>
                  <option value="C">C · Alta rotación</option>
                  <option value="D">D · Mantenimiento programado</option>
                  <option value="E">E · Parada de planta</option>
                </select>
              </div>

              <div className="mapping-row">
                <label htmlFor="edit-mat-tipo">Tipo de código</label>
                <select
                  id="edit-mat-tipo"
                  value={tipoCodigo}
                  onChange={(e) => setTipoCodigo(e.target.value as "Nuevo" | "Existente")}
                >
                  <option value="Nuevo">Nuevo (RCA = 10% × cant. instalada)</option>
                  <option value="Existente">Existente (RCA = 20% × cant. instalada)</option>
                </select>
              </div>

              <div className="mapping-row">
                <label htmlFor="edit-mat-unit">Unidad de medida</label>
                <select
                  id="edit-mat-unit"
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
                <label htmlFor="edit-mat-inst">Cantidad instalada en planta</label>
                <input
                  id="edit-mat-inst"
                  type="number"
                  min={0}
                  className="tg-input"
                  value={cantidadInstalada}
                  onChange={(e) => setCantidadInstalada(Number(e.target.value))}
                />
              </div>

              <div className="mapping-row">
                <label htmlFor="edit-mat-lt">Tiempo de entrega (días)</label>
                <input
                  id="edit-mat-lt"
                  type="number"
                  min={1}
                  max={365}
                  className="tg-input"
                  value={leadTimeDias}
                  onChange={(e) => setLeadTimeDias(Number(e.target.value))}
                />
              </div>

              <div className="mapping-row">
                <label htmlFor="edit-mat-cost">Costo unitario (COP)</label>
                <input
                  id="edit-mat-cost"
                  type="number"
                  min={0}
                  step={1000}
                  className="tg-input"
                  value={costoUnitario}
                  onChange={(e) => setCostoUnitario(Number(e.target.value))}
                />
              </div>

              <div className="mapping-row">
                <label htmlFor="edit-mat-tag">Tag de equipo</label>
                <input
                  id="edit-mat-tag"
                  type="text"
                  className="tg-input"
                  value={tagEquipo}
                  onChange={(e) => setTagEquipo(e.target.value)}
                />
              </div>

              <div className="mapping-row">
                <label htmlFor="edit-mat-part">Marca / N° Parte</label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    id="edit-mat-part"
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
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {!confirmDelete ? (
                <button
                  type="button"
                  className="btn-danger-outline"
                  disabled={saving || deleting}
                  onClick={() => setConfirmDelete(true)}
                >
                  Eliminar producto
                </button>
              ) : (
                <>
                  <span className="panel-meta" style={{ color: "var(--danger-ink)", fontWeight: 600 }}>
                    ¿Seguro de eliminar {material.material_id}?
                  </span>
                  <button
                    type="button"
                    className="btn-danger-solid"
                    disabled={deleting}
                    onClick={() => void handleDelete()}
                  >
                    {deleting ? "Eliminando..." : "Sí, eliminar"}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                  >
                    No
                  </button>
                </>
              )}
            </div>

            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" className="btn-secondary" onClick={onClose} disabled={saving || deleting}>
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={saving || deleting}>
                {saving ? "Guardando..." : "Guardar cambios"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
