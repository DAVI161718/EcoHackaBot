import { useEffect, useState } from "react";
import { exportPurchaseOrdersUrl, fetchGraphAuditDecisions, formatCop } from "../api";
import type { MaterialSummary, SimulationAuditRecord } from "../types";
import { statusBadgeClass } from "./PartInspector";

interface OrdersScenariosViewProps {
  materials: MaterialSummary[];
  warehouse: string;
  isAdmin: boolean;
  onInspectSku?: (sku: string) => void;
}

export function OrdersScenariosView({
  materials,
  warehouse,
  isAdmin,
  onInspectSku,
}: OrdersScenariosViewProps) {
  const [activeTab, setActiveTab] = useState<"orders" | "scenarios">("orders");
  const [scenarios, setScenarios] = useState<SimulationAuditRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchGraphAuditDecisions(50)
      .then((rows) => {
        if (!cancelled) setScenarios(rows);
      })
      .catch(() => {
        if (!cancelled) setScenarios([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const recommendedOrders = materials
    .filter((m) => m.order_qty > 0)
    .sort((a, b) => b.risk_index - a.risk_index);

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h1>Órdenes y Escenarios</h1>
            {!isAdmin && <span className="status-badge is-info">Solo lectura</span>}
          </div>
          <p className="page-sub">
            Pre-órdenes SAP priorizadas y trazabilidad de simulaciones What-If guardadas.
          </p>
        </div>

        <div className="page-head-actions">
          <div className="seg-toggle seg-toggle-inline" role="tablist" aria-label="Vista de órdenes">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "orders"}
              className={activeTab === "orders" ? "is-active" : ""}
              onClick={() => setActiveTab("orders")}
            >
              Pre-órdenes ({recommendedOrders.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "scenarios"}
              className={activeTab === "scenarios" ? "is-active" : ""}
              onClick={() => setActiveTab("scenarios")}
            >
              Escenarios ({scenarios.length})
            </button>
          </div>

          {isAdmin && (
            <>
              <a
                className="btn-secondary"
                href={exportPurchaseOrdersUrl("csv", warehouse)}
                download
              >
                SAP (.csv)
              </a>
              <a
                className="btn-primary"
                href={exportPurchaseOrdersUrl("xlsx", warehouse)}
                download
              >
                Pre-Órdenes (.xlsx)
              </a>
            </>
          )}
        </div>
      </div>

      {activeTab === "orders" ? (
        <section className="panel table-panel" aria-label="Pre-órdenes recomendadas">
          <div className="panel-header">
            <div>
              <h2>Pre-órdenes accionables ({recommendedOrders.length})</h2>
              <span className="panel-meta">
                Priorizadas por índice de riesgo operativo y criticidad B &gt; A &gt; C
              </span>
            </div>
          </div>

          <div className="table-scroll">
            <table className="data-table responsive-card-table">
              <thead>
                <tr>
                  <th>SKU / Material</th>
                  <th>Bodega</th>
                  <th>Stock / ROP</th>
                  <th>Pedir</th>
                  <th>Fecha límite</th>
                  <th>Costo estimado</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {recommendedOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", padding: 28, color: "var(--ink-3)" }}>
                      No hay órdenes sugeridas pendientes en este momento.
                    </td>
                  </tr>
                ) : (
                  recommendedOrders.map((m) => (
                    <tr
                      key={m.material_id}
                      onClick={() => isAdmin && onInspectSku?.(m.material_id)}
                      style={{ cursor: isAdmin && onInspectSku ? "pointer" : "default" }}
                    >
                      <td className="td-card-title" data-label="SKU / Material">
                        <strong>{m.nombre}</strong>
                        <div>
                          <span className="mono-tag">{m.material_id}</span>
                        </div>
                      </td>
                      <td data-label="Bodega">{m.bodega}</td>
                      <td data-label="Stock / ROP">
                        <strong>{m.stock_actual}</strong> / {m.rop} {m.unidad_medida}
                      </td>
                      <td data-label="Pedir">
                        <strong>
                          {m.order_qty} {m.unidad_medida}
                        </strong>
                      </td>
                      <td data-label="Fecha límite">{m.deadline_label}</td>
                      <td data-label="Costo estimado">{formatCop(m.estimated_order_cost)}</td>
                      <td className="td-card-status" data-label="Estado">
                        <span className={`status-badge ${statusBadgeClass(m.status)}`}>
                          {m.status_label}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="panel table-panel" aria-label="Historial de escenarios guardados">
          <div className="panel-header">
            <div>
              <h2>Escenarios guardados ({scenarios.length})</h2>
              <span className="panel-meta">
                Trazabilidad de simulaciones What-If y decisiones auditadas
              </span>
            </div>
          </div>

          <div className="table-scroll">
            <table className="data-table responsive-card-table">
              <thead>
                <tr>
                  <th>ID / Fecha</th>
                  <th>Tipo</th>
                  <th>Parámetros clave</th>
                  <th>Resultado</th>
                  <th>Responsable</th>
                  <th>Decisión</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: "center", padding: 28, color: "var(--ink-3)" }}>
                      Cargando historial de escenarios...
                    </td>
                  </tr>
                ) : scenarios.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: "center", padding: 28, color: "var(--ink-3)" }}>
                      Aún no hay escenarios guardados. Usa &quot;Guardar Escenario&quot; en Grafo &amp; Simulador.
                    </td>
                  </tr>
                ) : (
                  scenarios.map((sc) => {
                    const delay = sc.params.delay_days ?? 0;
                    const mountQty = sc.params.mount_qty ?? 1;
                    const crit = sc.result_summary.sim_critical_skus ?? "-";
                    const ready = sc.result_summary.ready_kits_count;
                    const blocked = sc.result_summary.blocked_kits_count;
                    return (
                      <tr key={sc.sim_id}>
                        <td className="td-card-title" data-label="ID / Fecha">
                          <span className="mono-tag">ESC-{sc.sim_id}</span>
                          <div className="panel-meta">{sc.fecha_simulacion}</div>
                        </td>
                        <td data-label="Tipo">
                          <span className="matrix-tag">{sc.tipo_escenario}</span>
                        </td>
                        <td data-label="Parámetros">
                          Retraso +{String(delay)}d · Montaje ×{String(mountQty)}
                        </td>
                        <td data-label="Resultado">
                          Críticos: <strong>{String(crit)}</strong>
                          {ready !== undefined && blocked !== undefined
                            ? ` · Listos: ${String(ready)} / Bloqueados: ${String(blocked)}`
                            : ""}
                        </td>
                        <td data-label="Responsable">{sc.responsible_user}</td>
                        <td data-label="Decisión">{sc.human_decision}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
