import { useEffect, useMemo, useState } from "react";
import type { AlertRecord, DashboardKPIs, MaterialSummary, ThemeId } from "../types";
import { BulkActionBar } from "./BulkActionBar";
import { FichaTecnicaDrawer } from "./FichaTecnicaDrawer";
import { MovimientoRapidoDrawer } from "./MovimientoRapidoDrawer";
import { statusBadgeClass } from "./PartInspector";
import { WarehouseView } from "./WarehouseView";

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
  isAdmin: boolean;
  operatorName: string;
  theme?: ThemeId;
  onSelectSku: (sku: string) => void;
  onAckAlert: (alertId: number) => void;
  onMovementCommitted: (alert: AlertRecord | null, msg: string) => void;
  onOpenFontumiModal: (sku?: string) => void;
  onOpenFontumiBulk: (skus: string[]) => void;
  onFilterInGraph: (skus: string[]) => void;
  onOpenQrLabels: () => void;
  onOpenCreateModal: () => void;
  onMaterialUpdated: (msg?: string) => void;
  onMaterialDeleted: (sku: string) => void;
}

const CLASS_TOOLTIPS: Record<string, string> = {
  A: "Clase A · Disponibilidad operativa (equipo crítico)",
  B: "Clase B · Seguridad de procesos (máxima prioridad)",
  C: "Clase C · Alta rotación (reposición recurrente)",
  D: "Clase D · Mantenimiento programado (por plan)",
  E: "Clase E · Parada de planta (por fecha/alcance)",
};

function getBrand(m: MaterialSummary): string {
  const found = m.specs.find((s) => s.k.toLowerCase() === "marca");
  return found?.v?.trim() || "Genérico";
}

function progressToneClass(status: string): string {
  if (status === "critical") return "is-critical";
  if (status === "warning") return "is-warning";
  if (status === "overstock") return "is-overstock";
  return "is-ok";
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
  isAdmin,
  operatorName,
  theme,
  onSelectSku,
  onAckAlert,
  onMovementCommitted,
  onOpenFontumiModal,
  onOpenFontumiBulk,
  onFilterInGraph,
  onOpenQrLabels,
  onOpenCreateModal,
  onMaterialUpdated,
  onMaterialDeleted,
}: AdminMaterialsViewProps) {
  const [subMode, setSubMode] = useState<"table" | "qr">(isAdmin ? "table" : "qr");
  const [fichaMaterial, setFichaMaterial] = useState<MaterialSummary | null | undefined>(undefined);
  const [movementMaterial, setMovementMaterial] = useState<MaterialSummary | null>(null);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const selectedPart =
    materials.find((m) => m.material_id === selectedSku) || materials[0] || null;

  useEffect(() => {
    if (inspectRequestNonce > 0 && selectedSku) {
      const target = materials.find((m) => m.material_id === selectedSku);
      if (target) {
        setSubMode("table");
        setFichaMaterial(target);
      }
    }
  }, [inspectRequestNonce, selectedSku, materials]);

  useEffect(() => {
    const closeMenu = () => setActionsMenuOpen(false);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, []);

  const visibleIds = useMemo(() => new Set(materials.map((m) => m.material_id)), [materials]);
  const selectedList = useMemo(
    () => materials.filter((m) => selectedIds.has(m.material_id) && visibleIds.has(m.material_id)),
    [materials, selectedIds, visibleIds]
  );

  const allChecked = materials.length > 0 && selectedList.length === materials.length;
  const activeExtraFiltersCount =
    (warehouse !== "ALL" ? 1 : 0) + (categoryFilter !== "ALL" ? 1 : 0);

  const toggleAll = () => {
    if (allChecked) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(materials.map((m) => m.material_id)));
    }
  };

  const toggleRow = (sku: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(sku)) next.delete(sku);
      else next.add(sku);
      return next;
    });
  };

  const handleExportSelectionCsv = () => {
    const headers = [
      "SKU",
      "Nombre",
      "Categoria",
      "Marca",
      "Bodega",
      "Ubicacion",
      "Matriz",
      "Clase_Ecopetrol",
      "Stock_Actual",
      "En_Transito",
      "ROP_Minimo",
      "Unidad",
      "Estado",
      "Pedido_Sugerido",
    ];
    const escapeCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = selectedList.map((m) =>
      [
        m.material_id,
        m.nombre,
        m.categoria,
        getBrand(m),
        m.bodega,
        m.ubicacion,
        m.matrix_label,
        m.ecopetrol_class || "-",
        m.stock_actual,
        m.stock_transito || 0,
        m.rop,
        m.unidad_medida,
        m.status_label,
        m.order_qty,
      ]
        .map(escapeCell)
        .join(",")
    );
    const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kronos_seleccion_${selectedList.length}_skus.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const latestAlert = alerts[0] || null;

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Bodega · Materiales</h1>
          <p className="page-sub">
            {materials.length} de {totalCount} repuestos visibles. Haz clic en una fila para ver la ficha técnica.
          </p>
        </div>

        <div className="page-head-actions">
          {!isAdmin && (
            <div className="seg-toggle seg-toggle-inline">
              <button
                type="button"
                className={subMode === "table" ? "is-active" : ""}
                onClick={() => setSubMode("table")}
              >
                Lista
              </button>
              <button
                type="button"
                className={subMode === "qr" ? "is-active" : ""}
                onClick={() => setSubMode("qr")}
              >
                Escáner QR
              </button>
            </div>
          )}

          <div className="actions-dropdown-wrap" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="btn-secondary"
              aria-expanded={actionsMenuOpen}
              onClick={() => setActionsMenuOpen((v) => !v)}
            >
              Acciones ▾
            </button>
            {actionsMenuOpen && (
              <div className="actions-dropdown-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    onOpenQrLabels();
                  }}
                >
                  Etiquetas QR
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    onOpenFontumiModal(selectedPart?.material_id);
                  }}
                >
                  Llamar (Fontumi)
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn-primary"
            onClick={onOpenCreateModal}
          >
            + Nuevo producto
          </button>
        </div>
      </div>

      {subMode === "qr" && !isAdmin ? (
        <WarehouseView
          embedded
          materials={materials}
          selectedSku={selectedSku}
          theme={theme}
          onSelectSku={onSelectSku}
          onMovementCommitted={onMovementCommitted}
          onOpenQrLabels={onOpenQrLabels}
          onOpenCreateModal={onOpenCreateModal}
          onPhotoUpdated={() => onMaterialUpdated("Foto actualizada.")}
        />
      ) : (
        <>
          {latestAlert && (
            <section className="alert-collapse-box" aria-label="Alerta reciente de bodega">
              <div className="alert-collapse-head">
                <div className="alert-collapse-info">
                  <span className="status-badge is-danger">
                    {alerts.length} {alerts.length === 1 ? "alerta" : "alertas"}
                  </span>
                  <span className="alert-collapse-msg">{latestAlert.message}</span>
                </div>
                <div className="alert-collapse-actions">
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => {
                      const found = materials.find((m) => m.material_id === latestAlert.material_id);
                      if (found) setFichaMaterial(found);
                    }}
                  >
                    Ver ficha
                  </button>
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={() => onAckAlert(latestAlert.id)}
                  >
                    Revisada
                  </button>
                </div>
              </div>
            </section>
          )}

          <section className="panel table-panel" aria-label="Catálogo de materiales">
            <div className="materials-toolbar">
              <div className="materials-toolbar-top">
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
                    placeholder="Buscar SKU, nombre, marca o ubicación..."
                    aria-label="Buscar material"
                  />
                </div>

                <button
                  type="button"
                  className={`btn-secondary mobile-filter-toggle ${mobileFiltersOpen ? "is-open" : ""}`}
                  aria-expanded={mobileFiltersOpen}
                  onClick={() => setMobileFiltersOpen((v) => !v)}
                >
                  Filtros{activeExtraFiltersCount > 0 ? ` (${activeExtraFiltersCount})` : ""}
                </button>

                <div className={`materials-selects-group ${mobileFiltersOpen ? "is-open" : ""}`}>
                  <select
                    className="toolbar-select"
                    aria-label="Filtrar por bodega"
                    value={warehouse}
                    onChange={(e) => onWarehouseChange(e.target.value)}
                  >
                    <option value="ALL">Todas las bodegas</option>
                    {warehouses.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>

                  <select
                    className="toolbar-select"
                    aria-label="Filtrar por categoría"
                    value={categoryFilter}
                    onChange={(e) => onCategoryFilterChange(e.target.value)}
                  >
                    <option value="ALL">Todas las categorías</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="filter-pills" role="tablist" aria-label="Filtrar por estado">
                {[
                  { id: "all", label: `Todos (${kpis.total_skus})` },
                  { id: "critical", label: `Críticos (${kpis.critical_count})` },
                  { id: "warning", label: `Preventivos (${kpis.warning_count})` },
                  { id: "ok", label: `Óptimos (${kpis.ok_count})` },
                  { id: "overstock", label: `Sobrestock (${kpis.overstock_count})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === f.id}
                    className={`pill ${statusFilter === f.id ? "is-active" : ""}`}
                    onClick={() => onStatusFilterChange(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Vista Escritorio: Tabla holgada de 5 columnas */}
            <div className="materials-desktop-table">
              <table className="data-table materials-table-v4">
                <thead>
                  <tr>
                    <th className="col-check">
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todos los materiales"
                        checked={allChecked}
                        onChange={toggleAll}
                      />
                    </th>
                    <th className="col-material">Material / SKU</th>
                    <th className="col-loc">Ubicación</th>
                    <th className="col-stock">Stock vs. Mínimo</th>
                    <th className="col-action">Estado y Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {materials.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: "center", padding: 32, color: "var(--ink-3)" }}>
                        No hay materiales que coincidan con el filtro actual.
                      </td>
                    </tr>
                  ) : (
                    materials.map((p) => {
                      const denom = Math.max(1, p.rop * 2, p.stock_actual);
                      const fillPct = Math.min(100, Math.max(4, Math.round((p.stock_actual / denom) * 100)));
                      const ecoCode = (p.ecopetrol_class || "").toUpperCase();
                      const ecoTip = CLASS_TOOLTIPS[ecoCode] || "Clasificación ABC-XYZ × VED";
                      const isChecked = selectedIds.has(p.material_id);

                      return (
                        <tr
                          key={p.material_id}
                          className={isChecked ? "is-selected" : ""}
                          onClick={() => {
                            onSelectSku(p.material_id);
                            setFichaMaterial(p);
                          }}
                        >
                          <td className="col-check" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              aria-label={`Seleccionar ${p.material_id}`}
                              checked={isChecked}
                              onChange={() => toggleRow(p.material_id)}
                            />
                          </td>

                          <td className="col-material">
                            <div className="part-primary-row">
                              {p.image_data && (
                                <img src={p.image_data} alt={p.nombre} className="part-thumb" />
                              )}
                              <div className="mat-title-stack">
                                <strong className="mat-name-wrap">{p.nombre}</strong>
                                <span className="mat-sub-line">
                                  <span className="mono-tag">{p.material_id}</span>
                                  <span>· {p.categoria}</span>
                                  <span>· {getBrand(p)}</span>
                                  <span className="inline-class-chip" title={ecoTip}>
                                    {p.abc_class}-{p.xyz_class} · {p.ved_class}
                                    {ecoCode ? ` · Cl.${ecoCode}` : ""}
                                  </span>
                                </span>
                              </div>
                            </div>
                          </td>

                          <td className="col-loc">
                            <span className="wh-subtle-badge">{p.bodega}</span>
                            <span className="mono-coord loc-sub">{p.ubicacion}</span>
                          </td>

                          <td className="col-stock">
                            <div className="stock-bar-meta">
                              <strong>
                                {p.stock_actual} / {p.rop} {p.unidad_medida}
                              </strong>
                              {p.stock_transito > 0 && (
                                <span className="transit-pill">+{p.stock_transito} tráns.</span>
                              )}
                            </div>
                            <div className="stock-progress-track" aria-hidden="true">
                              <div
                                className={`stock-progress-fill ${progressToneClass(p.status)}`}
                                style={{ width: `${fillPct}%` }}
                              />
                            </div>
                          </td>

                          <td className="col-action" onClick={(e) => e.stopPropagation()}>
                            <div className="row-action-cluster">
                              <span className={`status-badge ${statusBadgeClass(p.status)}`}>
                                {p.status_label}
                              </span>
                              <button
                                type="button"
                                className="btn-secondary btn-xs"
                                title="Registrar entrada, salida o tránsito"
                                onClick={() => setMovementMaterial(p)}
                              >
                                + / -
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Vista Teléfono (<= 768px): Tarjetas limpias sin scroll horizontal */}
            <div className="sku-mobile-cards">
              {materials.length === 0 ? (
                <p className="panel-meta" style={{ textAlign: "center", padding: 24, margin: 0 }}>
                  No hay materiales que coincidan con el filtro actual.
                </p>
              ) : (
                materials.map((p) => {
                  const denom = Math.max(1, p.rop * 2, p.stock_actual);
                  const fillPct = Math.min(100, Math.max(4, Math.round((p.stock_actual / denom) * 100)));
                  const ecoCode = (p.ecopetrol_class || "").toUpperCase();
                  const isChecked = selectedIds.has(p.material_id);

                  return (
                    <article
                      key={p.material_id}
                      className={`sku-mobile-card ${isChecked ? "is-selected" : ""}`}
                      onClick={() => {
                        onSelectSku(p.material_id);
                        setFichaMaterial(p);
                      }}
                    >
                      <div className="sku-mobile-card-top">
                        <div className="sku-mobile-card-id" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Seleccionar ${p.material_id}`}
                            checked={isChecked}
                            onChange={() => toggleRow(p.material_id)}
                          />
                          <span className="mono-tag">{p.material_id}</span>
                        </div>
                        <span className={`status-badge ${statusBadgeClass(p.status)}`}>
                          {p.status_label}
                        </span>
                      </div>

                      <div className="sku-mobile-card-body">
                        {p.image_data && (
                          <img src={p.image_data} alt={p.nombre} className="part-thumb" />
                        )}
                        <div className="sku-mobile-card-info">
                          <strong className="sku-mobile-card-title">{p.nombre}</strong>
                          <span className="sku-mobile-card-meta">
                            {p.bodega} · {p.ubicacion} · {p.abc_class}-{p.xyz_class} {p.ved_class}
                            {ecoCode ? ` · Cl.${ecoCode}` : ""}
                          </span>
                        </div>
                      </div>

                      <div className="sku-mobile-card-stock">
                        <div className="stock-bar-meta">
                          <span>
                            Stock: <strong>{p.stock_actual}</strong> / Mín. {p.rop} {p.unidad_medida}
                          </span>
                          {p.stock_transito > 0 && (
                            <span className="transit-pill">+{p.stock_transito} tráns.</span>
                          )}
                        </div>
                        <div className="stock-progress-track" aria-hidden="true">
                          <div
                            className={`stock-progress-fill ${progressToneClass(p.status)}`}
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="sku-mobile-card-foot" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => setMovementMaterial(p)}
                        >
                          + / - Movimiento
                        </button>
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => {
                            onSelectSku(p.material_id);
                            setFichaMaterial(p);
                          }}
                        >
                          Ver ficha →
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>

          <BulkActionBar
            selectedMaterials={selectedList}
            isAdmin={isAdmin}
            onClearSelection={() => setSelectedIds(new Set())}
            onExportCsv={handleExportSelectionCsv}
            onBulkFontumiCall={() =>
              onOpenFontumiBulk(selectedList.map((m) => m.material_id))
            }
            onFilterInGraph={() => onFilterInGraph(selectedList.map((m) => m.material_id))}
          />
        </>
      )}

      {movementMaterial && (
        <MovimientoRapidoDrawer
          material={movementMaterial}
          operatorName={operatorName}
          onClose={() => setMovementMaterial(null)}
          onCommitted={onMovementCommitted}
          onOpenFontumiForSku={(sku) => onOpenFontumiModal(sku)}
        />
      )}

      {fichaMaterial !== undefined && (
        <FichaTecnicaDrawer
          material={fichaMaterial}
          warehouses={warehouses}
          categories={categories}
          defaultWarehouse={warehouse}
          isAdmin={isAdmin}
          onClose={() => setFichaMaterial(undefined)}
          onSaved={(saved, isNew) =>
            onMaterialUpdated(
              isNew
                ? `Producto ${saved.material_id} registrado correctamente.`
                : `Ficha de ${saved.material_id} actualizada.`
            )
          }
          onDeleted={(sku) => onMaterialDeleted(sku)}
        />
      )}
    </main>
  );
}
