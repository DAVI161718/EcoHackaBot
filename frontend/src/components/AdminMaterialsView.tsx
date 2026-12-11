import { useEffect, useState } from "react";
import type { AlertRecord, DashboardKPIs, MaterialSummary } from "../types";
import { PartInspector, statusBadgeClass } from "./PartInspector";

interface AdminMaterialsViewProps {
  materials: MaterialSummary[];
  totalCount: number;
  warehouses: string[];
  warehouse: string;
  onWarehouseChange: (w: string) => void;
  categories: string[];
  categoryFilter: string;
  onCategoryFilterChange: (c: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  statusFilter: string;
  onStatusFilterChange: (s: string) => void;
  kpis: DashboardKPIs;
  alerts: AlertRecord[];
  selectedSku: string;
  inspectRequestNonce: number;
  onSelectSku: (sku: string) => void;
  onAckAlert: (alertId: number) => void;
  onOpenCreateModal: () => void;
  onMaterialUpdated: () => void;
}

export function AdminMaterialsView({
  materials,
  totalCount,
  warehouses,
  warehouse,
  onWarehouseChange,
  categories,
  categoryFilter,
  onCategoryFilterChange,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  kpis,
  alerts,
  selectedSku,
  inspectRequestNonce,
  onSelectSku,
  onAckAlert,
  onOpenCreateModal,
  onMaterialUpdated,
}: AdminMaterialsViewProps) {
  const [detailOpen, setDetailOpen] = useState(false);

  const currency = kpis.currency || "COP";
  const selectedPart =
    materials.find((m) => m.material_id === selectedSku) || materials[0] || null;

  useEffect(() => {
    if (inspectRequestNonce > 0 && selectedSku) {
      setDetailOpen(true);
    }
  }, [inspectRequestNonce, selectedSku]);

  useEffect(() => {
    if (!detailOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDetailOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detailOpen]);

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Bodega · Materiales</h1>
          <p className="page-sub">
            Mostrando {materials.length} de {totalCount} repuestos registrados. Haz clic en cualquier material para ver su detalle.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={onOpenCreateModal}>
          + Nuevo producto
        </button>
      </div>

      {alerts.length > 0 && (
        <section className="live-alerts-stack" aria-label="Alertas en vivo desde bodega">
          {alerts.slice(0, 3).map((al) => (
            <div
              key={al.id}
              className={`live-alert-banner ${al.severity === "warning" ? "is-warning" : ""}`}
            >
              <div>
                <strong>Alerta desde bodega:</strong> {al.message}
              </div>
              <div className="live-alert-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ height: 30, fontSize: 12 }}
                  onClick={() => {
                    onSelectSku(al.material_id);
                    setDetailOpen(true);
                  }}
                >
                  Ver detalle
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ height: 30, fontSize: 12 }}
                  onClick={() => onAckAlert(al.id)}
                >
                  Marcar revisada
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="panel table-panel" aria-label="Tabla de materiales">
        <div className="materials-toolbar">
          <div className="materials-toolbar-controls">
            <div className="search-field materials-search">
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
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Buscar por SKU, nombre, pasillo o equipo..."
                aria-label="Buscar material"
              />
            </div>

            <select
              className="plant-select"
              aria-label="Filtrar por bodega"
              value={warehouse}
              onChange={(e) => onWarehouseChange(e.target.value)}
            >
              <option value="ALL">Todas las bodegas ({warehouses.length})</option>
              {warehouses.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>

            <select
              className="plant-select"
              aria-label="Filtrar por categoría"
              value={categoryFilter}
              onChange={(e) => onCategoryFilterChange(e.target.value)}
            >
              <option value="ALL">Todas las categorías ({categories.length})</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-pills materials-toolbar-filters" role="group" aria-label="Filtrar por estado">
            <button
              className={`pill ${statusFilter === "all" ? "is-active" : ""}`}
              onClick={() => onStatusFilterChange("all")}
              type="button"
            >
              Todos ({totalCount})
            </button>
            <button
              className={`pill ${statusFilter === "critical" ? "is-active" : ""}`}
              onClick={() => onStatusFilterChange("critical")}
              type="button"
            >
              Crítico ({kpis.critical_count})
            </button>
            <button
              className={`pill ${statusFilter === "warning" ? "is-active" : ""}`}
              onClick={() => onStatusFilterChange("warning")}
              type="button"
            >
              Preventivo ({kpis.warning_count})
            </button>
            <button
              className={`pill ${statusFilter === "overstock" ? "is-active" : ""}`}
              onClick={() => onStatusFilterChange("overstock")}
              type="button"
            >
              Sobrestock ({kpis.overstock_count})
            </button>
          </div>
        </div>

        <div className="table-scroll materials-table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Material / SKU</th>
                <th>Ubicación</th>
                <th>Matriz ABC-XYZ</th>
                <th>Stock (+Tráns.) / ROP</th>
                <th>Lead Time</th>
                <th>Recomendación IA</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {materials.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", padding: 28, color: "var(--ink-3)" }}>
                    No hay materiales que coincidan con el filtro o búsqueda actual.
                  </td>
                </tr>
              ) : (
                materials.map((p) => (
                  <tr
                    key={p.material_id}
                    className={detailOpen && selectedPart?.material_id === p.material_id ? "is-selected" : ""}
                    onClick={() => {
                      onSelectSku(p.material_id);
                      setDetailOpen(true);
                    }}
                  >
                    <td className="td-primary">
                      <div className="part-primary-row">
                        {p.image_data && (
                          <img
                            src={p.image_data}
                            alt={p.nombre}
                            className="part-thumb"
                          />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <span className="part-cell-name">
                            {p.nombre}
                            {p.static_erp_vulnerability === "QUIEBRE_OCULTO" && (
                              <span className="hidden-stockout-badge">Quiebre Oculto ERP</span>
                            )}
                          </span>
                          <span className="mono-tag">{p.material_id}</span>
                          <span className="part-cell-sub">
                            {p.categoria} · {p.bodega} · {p.pattern}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td data-label="Ubicación">
                      <span className="mono-coord">{p.ubicacion}</span>
                    </td>
                    <td data-label="Matriz">
                      <span className="matrix-tag">{p.matrix_label}</span>
                    </td>
                    <td data-label="Stock / ROP">
                      <strong>{p.stock_actual}</strong>
                      {p.stock_transito > 0 ? (
                        <span className="mono-subtle"> (+{p.stock_transito})</span>
                      ) : null}{" "}
                      / {p.rop} {p.unidad_medida}
                    </td>
                    <td data-label="Lead Time">{p.lead_time_dias} días</td>
                    <td data-label="Recomendación IA" className="td-rec">
                      {p.order_qty > 0 ? (
                        <>
                          <span className="rec-strong">
                            Pedir {p.order_qty} {p.unidad_medida}
                          </span>
                          <span className="rec-date">Antes: {p.deadline_label}</span>
                        </>
                      ) : (
                        <>
                          <span className="rec-strong">{p.deadline_label}</span>
                          <span className="rec-date">No generar orden</span>
                        </>
                      )}
                    </td>
                    <td data-label="Estado" className="td-status">
                      <span className={`status-badge ${statusBadgeClass(p.status)}`}>
                        {p.status_label}
                      </span>
                      <button
                        type="button"
                        className="mobile-inspect-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectSku(p.material_id);
                          setDetailOpen(true);
                        }}
                      >
                        Ver detalle
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {detailOpen && selectedPart && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Detalle de ${selectedPart.material_id}`}
          onClick={() => setDetailOpen(false)}
        >
          <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h2>Detalle de Material · {selectedPart.material_id}</h2>
                <span className="panel-meta">{selectedPart.nombre}</span>
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setDetailOpen(false)}
              >
                Cerrar
              </button>
            </div>
            <div className="modal-body modal-inspector-host">
              <PartInspector
                part={selectedPart}
                currency={currency}
                onPhotoUpdated={onMaterialUpdated}
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
