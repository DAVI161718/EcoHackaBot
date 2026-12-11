import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import type { MaterialSummary } from "../types";

interface QrLabelsModalProps {
  materials: MaterialSummary[];
  initialSelectedSku?: string;
  onClose: () => void;
}

interface LabelEntry {
  part: MaterialSummary;
  qrUrl: string;
}

export function QrLabelsModal({
  materials,
  initialSelectedSku,
  onClose,
}: QrLabelsModalProps) {
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [warehouseFilter, setWarehouseFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (
      initialSelectedSku &&
      materials.some((m) => m.material_id === initialSelectedSku)
    ) {
      return [initialSelectedSku];
    }
    return materials.length > 0 ? [materials[0].material_id] : [];
  });
  const [labels, setLabels] = useState<LabelEntry[]>([]);

  const categories = useMemo(
    () =>
      Array.from(
        new Set(materials.map((m) => m.categoria).filter((c) => Boolean(c)))
      ).sort((a, b) => a.localeCompare(b, "es")),
    [materials]
  );

  const warehouses = useMemo(
    () =>
      Array.from(
        new Set(materials.map((m) => m.bodega).filter((b) => Boolean(b)))
      ).sort((a, b) => a.localeCompare(b, "es")),
    [materials]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filteredMaterials = useMemo(() => {
    const q = query.trim().toLowerCase();
    return materials.filter((m) => {
      if (categoryFilter !== "ALL" && m.categoria !== categoryFilter) {
        return false;
      }
      if (warehouseFilter !== "ALL" && m.bodega !== warehouseFilter) {
        return false;
      }
      if (!q) return true;
      return (
        m.material_id.toLowerCase().includes(q) ||
        m.nombre.toLowerCase().includes(q) ||
        m.categoria.toLowerCase().includes(q) ||
        m.bodega.toLowerCase().includes(q) ||
        m.ubicacion.toLowerCase().includes(q)
      );
    });
  }, [materials, query, categoryFilter, warehouseFilter]);

  const selectedParts = useMemo(() => {
    const byId = new Map(materials.map((m) => [m.material_id, m]));
    return selectedIds
      .map((id) => byId.get(id))
      .filter((item): item is MaterialSummary => Boolean(item));
  }, [materials, selectedIds]);

  useEffect(() => {
    let cancelled = false;
    if (selectedParts.length === 0) {
      setLabels([]);
      return;
    }
    Promise.all(
      selectedParts.map(async (part) => {
        const qrUrl = await QRCode.toDataURL(part.material_id, {
          width: 160,
          margin: 1,
          color: { dark: "#111318", light: "#FFFFFF" },
        });
        return { part, qrUrl };
      })
    )
      .then((entries) => {
        if (!cancelled) setLabels(entries);
      })
      .catch(() => {
        if (!cancelled) setLabels([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedParts]);

  const toggleSku = (sku: string) => {
    setSelectedIds((prev) =>
      prev.includes(sku) ? prev.filter((id) => id !== sku) : [...prev, sku]
    );
  };

  const selectFiltered = () => {
    setSelectedIds((prev) => {
      const next = [...prev];
      for (const m of filteredMaterials) {
        if (!next.includes(m.material_id)) {
          next.push(m.material_id);
        }
      }
      return next;
    });
  };

  const selectOnlyCurrent = () => {
    if (
      initialSelectedSku &&
      materials.some((m) => m.material_id === initialSelectedSku)
    ) {
      setSelectedIds([initialSelectedSku]);
    }
  };

  const selectTopPriority = () => {
    setSelectedIds(materials.slice(0, 6).map((m) => m.material_id));
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Etiquetas QR imprimibles"
    >
      <div className="modal-card modal-card-wide">
        <div className="modal-head">
          <h2>Imprimir Etiquetas QR Específicas</h2>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div className="modal-body">
          <div className="qr-picker-box no-print">
            <div className="qr-picker-filters">
              <input
                type="search"
                className="qr-picker-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar SKU, nombre, categoría o ubicación..."
                aria-label="Buscar repuesto para etiqueta QR"
              />
              <select
                className="qr-picker-select"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filtrar por categoría"
              >
                <option value="ALL">Todas las categorías</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                className="qr-picker-select"
                value={warehouseFilter}
                onChange={(e) => setWarehouseFilter(e.target.value)}
                aria-label="Filtrar por bodega"
              >
                <option value="ALL">Todas las bodegas</option>
                {warehouses.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>

            <div className="qr-picker-actions">
              <div className="qr-picker-quick-btns">
                {initialSelectedSku && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={selectOnlyCurrent}
                  >
                    Solo actual ({initialSelectedSku})
                  </button>
                )}
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={selectFiltered}
                  disabled={filteredMaterials.length === 0}
                >
                  Agregar filtrados ({filteredMaterials.length})
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={selectTopPriority}
                  disabled={materials.length === 0}
                >
                  Top 6 prioridad
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => setSelectedIds([])}
                  disabled={selectedIds.length === 0}
                >
                  Limpiar selección
                </button>
              </div>
              <span className="mono-subtle">
                {selectedIds.length} seleccionada(s)
              </span>
            </div>

            <div
              className="qr-picker-list"
              role="listbox"
              aria-label="Materiales disponibles para etiqueta QR"
            >
              {filteredMaterials.length === 0 ? (
                <div className="qr-picker-empty">
                  No hay materiales que coincidan con el filtro.
                </div>
              ) : (
                filteredMaterials.map((m) => {
                  const checked = selectedSet.has(m.material_id);
                  return (
                    <label
                      key={m.material_id}
                      className={`qr-picker-row ${checked ? "is-checked" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSku(m.material_id)}
                      />
                      <span className="mono-tag">{m.material_id}</span>
                      <span className="qr-picker-name">{m.nombre}</span>
                      <span className="mono-subtle qr-picker-meta">
                        {m.bodega} · {m.ubicacion}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div className="qr-preview-head no-print">
            <span className="panel-meta">
              Vista previa de impresión ({labels.length} etiqueta(s))
            </span>
          </div>

          {labels.length === 0 ? (
            <div className="qr-preview-empty no-print">
              Marca uno o más repuestos arriba para generar solo las etiquetas QR que necesitas imprimir.
            </div>
          ) : (
            <div className="qr-labels-grid">
              {labels.map(({ part, qrUrl }) => (
                <div key={part.material_id} className="qr-print-card">
                  <img src={qrUrl} alt={`Código QR ${part.material_id}`} />
                  <div className="qr-print-info">
                    <span className="mono-tag">{part.material_id}</span>
                    <h3>{part.nombre}</h3>
                    <div className="mono-coord">{part.ubicacion}</div>
                    <div className="mono-subtle">
                      {part.bodega} · {part.categoria}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="qr-card-remove no-print"
                    onClick={() => toggleSku(part.material_id)}
                    title={`Quitar ${part.material_id}`}
                    aria-label={`Quitar etiqueta ${part.material_id}`}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="modal-foot">
          <span className="mono-subtle">
            {labels.length === 0
              ? "Selecciona al menos 1 etiqueta para imprimir"
              : `Se imprimirán ${labels.length} etiqueta(s) seleccionada(s)`}
          </span>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cerrar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={labels.length === 0}
              onClick={() => window.print()}
            >
              Imprimir Etiquetas ({labels.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
