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
  const priorityItems = materials
    .filter((m) => m.status === "critical" || m.status === "warning")
    .slice(0, 5);
  const shownItems = priorityItems.length > 0 ? priorityItems : materials.slice(0, 5);

  const transitUnits = materials.reduce((acc, m) => acc + (m.stock_transito || 0), 0);
  const transitSkus = materials.filter((m) => (m.stock_transito || 0) > 0).length;

  const warehouseHealth = warehouses.map((wh) => {
    const items = materials.filter((m) => m.bodega === wh);
    const crit = items.filter((m) => m.status === "critical").length;
    const warn = items.filter((m) => m.status === "warning").length;
    const tr = items.reduce((acc, m) => acc + (m.stock_transito || 0), 0);
    return { wh, total: items.length, crit, warn, tr };
  });

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Bienvenido, {user.display_name}</h1>
          <p className="page-sub">
            {isAdmin
              ? "Vista ejecutiva de salud por bodega, repuestos críticos, tránsito y decisiones MRO."
              : "Vista operativa diaria de bodega: críticos, preventivos y unidades en tránsito."}
          </p>
        </div>
      </div>

      {alerts.length > 0 && (
        <section className="live-alerts-stack" aria-label="Alertas recientes desde bodega">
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
                  className="btn-secondary btn-sm"
                  onClick={() => onInspectSku(al.material_id)}
                >
                  Ver ficha
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => onOpenFontumiModal(al.material_id)}
                >
                  Llamar (Fontumi)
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

      <section className="home-summary-grid" aria-label="Resumen de inventario">
        <button
          type="button"
          className="home-stat-card"
          onClick={() => onOpenMaterials("all")}
        >
          <span className="home-stat-label">Total de materiales</span>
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
          <span className="home-stat-meta">{transitSkus} SKUs con orden abierta</span>
        </button>
      </section>

      {warehouseHealth.length > 0 && (
        <section className="panel" aria-label="Salud por bodega">
          <div className="panel-header">
            <div>
              <h2>Salud por bodega</h2>
              <span className="panel-meta">Distribución de críticos, preventivos y unidades en tránsito</span>
            </div>
          </div>
          <div className="wh-health-grid">
            {warehouseHealth.map((row) => (
              <div key={row.wh} className="wh-health-card">
                <strong>{row.wh}</strong>
                <div className="wh-health-metrics">
                  <span>{row.total} SKUs</span>
                  <span className="text-danger">{row.crit} críticos</span>
                  <span className="text-warn">{row.warn} prev.</span>
                  <span className="text-info">{row.tr} tránsito</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="home-actions-grid" aria-label="Accesos rápidos">
        <button
          type="button"
          className="home-action-card"
          onClick={() => onOpenMaterials("all")}
        >
          <div className="home-action-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M3 10h18" />
              <path d="M9 10v10" />
            </svg>
          </div>
          <div className="home-action-body">
            <strong>Bodega · Materiales</strong>
            <span>Registra entradas/salidas rápidas, consulta ubicaciones y fichas técnicas.</span>
          </div>
          <span className="home-action-arrow" aria-hidden="true">→</span>
        </button>

        {isAdmin ? (
          <button type="button" className="home-action-card" onClick={onOpenGraph}>
            <div className="home-action-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="5" cy="12" r="2.5" />
                <circle cx="12" cy="6" r="2.5" />
                <circle cx="12" cy="18" r="2.5" />
                <circle cx="19" cy="12" r="2.5" />
                <path d="M7.2 10.6 9.8 7.4M7.2 13.4 9.8 16.6M14.2 7.4 16.8 10.6M14.2 16.6 16.8 13.4" />
              </svg>
            </div>
            <div className="home-action-body">
              <strong>Grafo &amp; Simulador</strong>
              <span>Topología XAI, simulador What-If Knapsack y depuración MDM de duplicados.</span>
            </div>
            <span className="home-action-arrow" aria-hidden="true">→</span>
          </button>
        ) : (
          <button type="button" className="home-action-card" onClick={onOpenOrders}>
            <div className="home-action-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
            </div>
            <div className="home-action-body">
              <strong>Órdenes y Escenarios</strong>
              <span>Consulta en solo lectura los escenarios guardados y pedidos sugeridos.</span>
            </div>
            <span className="home-action-arrow" aria-hidden="true">→</span>
          </button>
        )}

        <button type="button" className="home-action-card" onClick={onOpenAssistant}>
          <div className="home-action-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <path d="M8 10h8" />
              <path d="M8 14h5" />
            </svg>
          </div>
          <div className="home-action-body">
            <strong>Asistente IA</strong>
            <span>Pregunta en lenguaje natural sobre existencias, alertas y ubicaciones.</span>
          </div>
          <span className="home-action-arrow" aria-hidden="true">→</span>
        </button>

        <button type="button" className="home-action-card" onClick={() => onOpenFontumiModal()}>
          <div className="home-action-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
            </svg>
          </div>
          <div className="home-action-body">
            <strong>Llamadas IA · Fontumi Voz</strong>
            <span>Alerta telefónica inmediata a bodega o compras sobre materiales críticos.</span>
          </div>
          <span className="home-action-arrow" aria-hidden="true">→</span>
        </button>
      </section>

      <section className="panel" aria-label="Materiales con atención prioritaria">
        <div className="panel-header">
          <div>
            <h2>Atención prioritaria</h2>
            <span className="panel-meta">
              {priorityItems.length > 0
                ? "Repuestos con stock crítico o preventivo para revisar primero"
                : "Todos los materiales se encuentran en rango operativo"}
            </span>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onOpenMaterials("all")}
          >
            Ver tabla completa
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
                    Stock: <strong>{m.stock_actual}</strong> / ROP {m.rop} {m.unidad_medida}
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
    </main>
  );
}
