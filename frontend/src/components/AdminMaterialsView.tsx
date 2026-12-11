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
  onMaterialUpdated,
  onMaterialDeleted,
}: AdminMaterialsViewProps) {
  const [subMode, setSubMode] = useState<"table" | "qr">("table");
  const [fichaMaterial, setFichaMaterial] = useState<MaterialSummary | null | undefined>(undefined);
  const [movementMaterial, setMovementMaterial] = useState<MaterialSummary | null>(null);
  const [openMenuSku, setOpenMenuSku] = useState<string | null>(null);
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
    const closeMenu = () => setOpenMenuSku(null);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, []);

  const visibleIds = useMemo(() => new Set(materials.map((m) => m.material_id)), [materials]);
  const selectedList = useMemo(
    () => materials.filter((m) => selectedIds.has(m.material_id) && visibleIds.has(m.material_id)),
    [materials, selectedIds, visibleIds]
  );

  const allChecked = materials.length > 0 && selectedList.length === materials.length;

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

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Bodega · Materiales</h1>
          <p className="page-sub">
            Mostrando {materials.length} de {totalCount} repuestos. Opera movimientos diarios con <strong>+ / -</strong> o abre la ficha técnica.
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
                Tabla SKUs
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
          <button
            type="button"
            className="btn-secondary"
            onClick={onOpenQrLabels}
          >
            Etiquetas QR
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onOpenFontumiModal(selectedPart?.material_id)}
          >
            Llamada Fontumi
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setFichaMaterial(null)}
          >
            + Nuevo producto
          </button>
        </div>
      </div>

      {subMode === "qr" && !isAdmin ? (
        <WarehouseView
          materials={materials}
          selectedSku={selectedSku}
          theme={theme}
          onSelectSku={onSelectSku}
          onMovementCommitted={onMovementCommitted}
          onOpenQrLabels={onOpenQrLabels}
          onOpenCreateModal={() => setFichaMaterial(null)}
          onPhotoUpdated={() => onMaterialUpdated("Foto actualizada.")}
        />
      ) : (
        <>
          {alerts.length > 0 && (
            <section className="live-alerts-stack" aria-label="Alertas en vivo desde bodega">
              {alerts.slice(0, 2).map((al) => (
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
                      className="btn-secondary btn-sm"
                      onClick={() => {
                        const found = materials.find((m) => m.material_id === al.material_id);
                        if (found) setFichaMaterial(found);
                      }}
                    >
                      Ver ficha
                    </button>
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={() => onAckAlert(al.id)}
                    >
                      Marcar revisada
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}

          <section className="panel table-panel" aria-label="Tabla de materiales sin scroll horizontal">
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
                    placeholder="Buscar por SKU, nombre, marca o ubicación..."
                    aria-label="Buscar material"
                  />
                </div>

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

            <div className="materials-table-fit-wrap">
              <table className="data-table materials-table-5col">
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
                    <th>Material / SKU</th>
                    <th>Ubicación</th>
                    <th>Clasificación</th>
                    <th>Stock vs. Mínimo (ROP)</th>
                    <th>Estado y Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {materials.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: "center", padding: 28, color: "var(--ink-3)" }}>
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

                          <td className="col-material" data-label="Material / SKU">
                            <div className="part-primary-row">
                              {p.image_data && (
                                <img src={p.image_data} alt={p.nombre} className="part-thumb" />
                              )}
                              <div className="mat-title-stack">
                                <strong className="part-cell-name">{p.nombre}</strong>
                                <span className="mat-sub-line">
                                  <span className="mono-tag">{p.material_id}</span> · {p.categoria} · {getBrand(p)}
                                </span>
                              </div>
                            </div>
                          </td>

                          <td className="col-loc" data-label="Ubicación">
                            <span className="wh-subtle-badge">{p.bodega}</span>
                            <span className="mono-coord loc-sub">{p.ubicacion}</span>
                          </td>

                          <td className="col-class" data-label="Clasificación">
                            <span className="matrix-tag" title={ecoTip}>
                              {p.abc_class}-{p.xyz_class} · {p.ved_class}
                            </span>
                            <span className="class-sub" title={ecoTip}>
                              {ecoCode ? `Clase ${ecoCode}` : p.pattern}
                            </span>
                          </td>

                          <td className="col-stock" data-label="Stock vs. Mínimo (ROP)">
                            <div className="stock-bar-meta">
                              <strong>
                                {p.stock_actual} / {p.rop} {p.unidad_medida}
                              </strong>
                              {p.stock_transito > 0 && (
                                <span className="transit-pill">En tránsito +{p.stock_transito}</span>
                              )}
                            </div>
                            <div className="stock-progress-track" aria-hidden="true">
                              <div
                                className={`stock-progress-fill ${progressToneClass(p.status)}`}
                                style={{ width: `${fillPct}%` }}
                              />
                            </div>
                          </td>

                          <td className="col-action" data-label="Estado y Acción" onClick={(e) => e.stopPropagation()}>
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
                              <div className="kebab-wrap">
                                <button
                                  type="button"
                                  className="kebab-btn"
                                  aria-label={`Más opciones para ${p.material_id}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuSku((cur) =>
                                      cur === p.material_id ? null : p.material_id
                                    );
                                  }}
                                >
                                  ⋮
                                </button>
                                {openMenuSku === p.material_id && (
                                  <div className="kebab-menu-pop" role="menu">
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuSku(null);
                                        setFichaMaterial(p);
                                      }}
                                    >
                                      Ver ficha técnica
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuSku(null);
                                        onOpenFontumiModal(p.material_id);
                                      }}
                                    >
                                      Llamar Fontumi
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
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
