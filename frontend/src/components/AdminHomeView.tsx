import { useState } from "react";
import type { AlertRecord, DashboardKPIs, MaterialSummary, UserProfile } from "../types";
import { statusBadgeClass } from "./PartInspector";

interface AdminHomeViewProps {
  user: UserProfile;
  materials: MaterialSummary[];
  warehouses: string[];
  kpis: DashboardKPIs;
  alerts: AlertRecord[];
  isAdmin: boolean;
  onOpenMaterials: (statusFilter?: string) => void;
  onOpenAssistant: () => void;
  onOpenGraph: () => void;
  onOpenOrders: () => void;
  onOpenFontumiModal: (sku?: string) => void;
  onInspectSku: (sku: string) => void;
  onAckAlert: (alertId: number) => void;
}

export function AdminHomeView({
  user,
  materials,
  warehouses,
  kpis,
  alerts,
  isAdmin,
  onOpenMaterials,
  onOpenAssistant,
  onOpenGraph,
  onOpenOrders,
  onOpenFontumiModal,
  onInspectSku,
  onAckAlert,
}: AdminHomeViewProps) {
  const [alertsExpanded, setAlertsExpanded] = useState(false);

  const priorityItems = materials
    .filter((m) => m.status === "critical" || m.status === "warning")
    .slice(0, 6);
  const shownItems = priorityItems.length > 0 ? priorityItems : materials.slice(0, 6);

  const transitUnits = materials.reduce((acc, m) => acc + (m.stock_transito || 0), 0);
  const transitSkus = materials.filter((m) => (m.stock_transito || 0) > 0).length;

  const warehouseHealth = warehouses.map((wh) => {
    const items = materials.filter((m) => m.bodega === wh);
    const crit = items.filter((m) => m.status === "critical").length;
    const warn = items.filter((m) => m.status === "warning").length;
    const tr = items.reduce((acc, m) => acc + (m.stock_transito || 0), 0);
    return { wh, total: items.length, crit, warn, tr };
  });

  const latestAlert = alerts[0] || null;

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Bienvenido, {user.display_name}</h1>
          <p className="page-sub">
            {isAdmin
              ? "Resumen operativo de criticidad, bodegas y decisiones MRO."
              : "Resumen diario de existencias críticas, preventivos y entradas en tránsito."}
          </p>
        </div>
        <div className="page-head-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onOpenFontumiModal(shownItems[0]?.material_id)}
          >
            Llamar (Fontumi)
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => onOpenMaterials("all")}
          >
            Ir a Bodega
          </button>
        </div>
      </div>

      {latestAlert && (
        <section className="alert-collapse-box" aria-label="Alertas activas de bodega">
          <div className="alert-collapse-head">
            <div className="alert-collapse-info">
              <span className="status-badge is-danger">
                {alerts.length} {alerts.length === 1 ? "alerta activa" : "alertas activas"}
              </span>
              <span className="alert-collapse-msg">{latestAlert.message}</span>
            </div>
            <div className="alert-collapse-actions">
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => onInspectSku(latestAlert.material_id)}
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
              {alerts.length > 1 && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  aria-expanded={alertsExpanded}
                  onClick={() => setAlertsExpanded((v) => !v)}
                >
                  {alertsExpanded ? "Ocultar" : `+${alerts.length - 1} más`}
                </button>
              )}
            </div>
          </div>

          {alertsExpanded && alerts.length > 1 && (
            <div className="alert-collapse-list">
              {alerts.slice(1, 5).map((al) => (
                <div key={al.id} className="alert-collapse-row">
                  <span className="alert-collapse-msg">{al.message}</span>
                  <div className="alert-collapse-actions">
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => onInspectSku(al.material_id)}
                    >
                      Ficha
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => onAckAlert(al.id)}
                    >
                      Revisada
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="home-summary-grid" aria-label="Resumen de inventario">
        <button
          type="button"
          className="home-stat-card"
          onClick={() => onOpenMaterials("all")}
        >
          <span className="home-stat-label">Total materiales</span>
          <strong className="home-stat-num">{kpis.total_skus}</strong>
          <span className="home-stat-meta">{warehouses.length} bodegas activas</span>
        </button>

        <button
          type="button"
          className="home-stat-card"
          onClick={() => onOpenMaterials("critical")}
        >
          <span className="home-stat-label">Críticos</span>
          <strong className="home-stat-num text-danger">{kpis.critical_count}</strong>
          <span className="home-stat-meta">Atención inmediata</span>
        </button>

        <button
          type="button"
          className="home-stat-card"
          onClick={() => onOpenMaterials("warning")}
        >
          <span className="home-stat-label">Preventivos</span>
          <strong className="home-stat-num text-warn">{kpis.warning_count}</strong>
          <span className="home-stat-meta">Próximos a reponer</span>
        </button>

        <button
          type="button"
          className="home-stat-card"
          onClick={() => onOpenMaterials("all")}
        >
          <span className="home-stat-label">En tránsito</span>
          <strong className="home-stat-num text-info">{transitUnits}</strong>
          <span className="home-stat-meta">{transitSkus} SKUs con orden</span>
        </button>
      </section>

      <div className="home-workspace-grid">
        <section className="panel" aria-label="Materiales con atención prioritaria">
          <div className="panel-header">
            <div>
              <h2>Atención prioritaria</h2>
              <span className="panel-meta">
                {priorityItems.length > 0
                  ? "Repuestos críticos o preventivos para revisar primero"
                  : "Todos los materiales están en rango operativo"}
              </span>
            </div>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => onOpenMaterials(priorityItems.length > 0 ? "critical" : "all")}
            >
              Ver todos
            </button>
          </div>

          <div className="home-priority-list">
            {shownItems.length === 0 ? (
              <p className="panel-meta" style={{ padding: "18px 20px", margin: 0 }}>
                No hay materiales registrados en el inventario actual.
              </p>
            ) : (
              shownItems.map((m) => (
                <button
                  key={m.material_id}
                  type="button"
                  className="home-priority-row"
                  onClick={() => onInspectSku(m.material_id)}
                >
                  <div className="home-priority-main">
                    <strong className="home-priority-name">{m.nombre}</strong>
                    <span className="home-priority-sub">
                      <span className="mono-tag">{m.material_id}</span> · {m.bodega} · {m.ubicacion}
                    </span>
                  </div>
                  <div className="home-priority-right">
                    <span className="mono-subtle">
                      <strong>{m.stock_actual}</strong> / {m.rop} {m.unidad_medida}
                    </span>
                    <span className={`status-badge ${statusBadgeClass(m.status)}`}>
                      {m.status_label}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>

        <div className="home-side-column">
          {warehouseHealth.length > 0 && (
            <section className="panel" aria-label="Salud por bodega">
              <div className="panel-header">
                <h2>Salud por bodega</h2>
                <span className="panel-meta">{warehouseHealth.length} sedes</span>
              </div>
              <div className="wh-health-list">
                {warehouseHealth.map((row) => (
                  <div key={row.wh} className="wh-health-row">
                    <div className="wh-health-row-title">
                      <strong>{row.wh}</strong>
                      <span className="panel-meta">{row.total} SKUs</span>
                    </div>
                    <div className="wh-health-metrics">
                      <span className="text-danger">{row.crit} crít.</span>
                      <span className="text-warn">{row.warn} prev.</span>
                      <span className="text-info">{row.tr} tráns.</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="panel" aria-label="Accesos directos">
            <div className="panel-header">
              <h2>Accesos rápidos</h2>
            </div>
            <div className="home-quick-links">
              <button
                type="button"
                className="home-quick-link-row"
                onClick={isAdmin ? onOpenGraph : onOpenOrders}
              >
                <div>
                  <strong>{isAdmin ? "Grafo & Simulador" : "Órdenes y Escenarios"}</strong>
                  <span>
                    {isAdmin
                      ? "Topología de riesgo XAI y simulación What-If"
                      : "Consulta escenarios y pedidos sugeridos"}
                  </span>
                </div>
                <span aria-hidden="true">→</span>
              </button>
              <button
                type="button"
                className="home-quick-link-row"
                onClick={onOpenAssistant}
              >
                <div>
                  <strong>Asistente IA</strong>
                  <span>Consulta existencias, alertas y ubicaciones en lenguaje natural</span>
                </div>
                <span aria-hidden="true">→</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
