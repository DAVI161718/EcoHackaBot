import { useEffect, useMemo, useState } from "react";
import { formatMoney, simulateWhatIf } from "../api";
import type {
  AlertRecord,
  DashboardKPIs,
  MaterialSummary,
  WhatIfItemSimulation,
  WhatIfResponse,
} from "../types";
import { BenchmarkView } from "./BenchmarkView";
import { PartInspector, statusBadgeClass } from "./PartInspector";
import { SyntetosBoylanChart } from "./SyntetosBoylanChart";
import {
  DEFAULT_PORTFOLIO_PARAMS,
  WhatIfPortfolioBar,
  type PortfolioSimParams,
} from "./WhatIfPortfolioBar";

type PlannerSubTab = "plan" | "matrix" | "benchmark";

interface PlannerViewProps {
  materials: MaterialSummary[];
  allCount: number;
  kpis: DashboardKPIs;
  warehouse: string;
  alerts: AlertRecord[];
  activeFilter: string;
  onFilterChange: (filter: string) => void;
  classFilter: string;
  onClassFilterChange: (cls: string) => void;
  selectedSku: string;
  onSelectSku: (sku: string) => void;
  onAckAlert: (alertId: number) => void;
  onJumpToWarehouse: (sku: string) => void;
}

export function PlannerView({
  materials,
  allCount,
  kpis,
  warehouse,
  alerts,
  activeFilter,
  onFilterChange,
  classFilter,
  onClassFilterChange,
  selectedSku,
  onSelectSku,
  onAckAlert,
  onJumpToWarehouse,
}: PlannerViewProps) {
  const [subTab, setSubTab] = useState<PlannerSubTab>("plan");
  const [simParams, setSimParams] = useState<PortfolioSimParams>(DEFAULT_PORTFOLIO_PARAMS);
  const [simResult, setSimResult] = useState<WhatIfResponse | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  const currency = kpis.currency || "COP";

  const isSimModified =
    simParams.delayDays !== 0 ||
    Math.abs(simParams.vitalServiceLevel - 0.99) > 0.0005 ||
    simParams.demandSurgePct !== 0 ||
    simParams.budgetCap !== null;

  useEffect(() => {
    if (!isSimModified) {
      setSimResult(null);
      setSimLoading(false);
      return;
    }
    let cancelled = false;
    setSimLoading(true);
    const timer = window.setTimeout(() => {
      simulateWhatIf({
        warehouse,
        delay_days: simParams.delayDays,
        demand_multiplier: Math.max(0.5, 1 + simParams.demandSurgePct / 100),
        vital_service_level: simParams.vitalServiceLevel,
        budget_cap: simParams.budgetCap,
      })
        .then((res) => {
          if (!cancelled) setSimResult(res);
        })
        .catch(() => {
          if (!cancelled) setSimResult(null);
        })
        .finally(() => {
          if (!cancelled) setSimLoading(false);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    warehouse,
    isSimModified,
    simParams.delayDays,
    simParams.vitalServiceLevel,
    simParams.demandSurgePct,
    simParams.budgetCap,
  ]);

  const simMap = useMemo(() => {
    const map = new Map<string, WhatIfItemSimulation>();
    if (simResult?.simulated_items) {
      for (const it of simResult.simulated_items) {
        map.set(it.material_id, it);
      }
    }
    return map;
  }, [simResult]);

  const selectedPart =
    materials.find((m) => m.material_id === selectedSku) || materials[0] || null;
  const selectedSimItem = selectedPart ? simMap.get(selectedPart.material_id) || null : null;

  const displayedCritical = simResult ? simResult.simulated_critical_count : kpis.critical_count;
  const displayedPurchase = simResult ? simResult.approved_purchase_cop : kpis.recommended_purchase_cop;
  const displayedRiskAvoided = simResult
    ? simResult.total_downtime_risk_avoided
    : kpis.total_downtime_risk_avoided;
  const hasOfficialClasses = Object.keys(kpis.class_counts || {}).length > 0;

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Centro Prescriptivo KRONOS MRO · Planificación</h1>
          <p className="page-sub">
            Matriz ABC-XYZ × VED con cuantiles compuestos (Poisson / Binomial Negativa), optimizador Knapsack y alertas
            en tiempo real desde bodega.
            {hasOfficialClasses && kpis.on_time_delivery_pct > 0 ? (
              <>
                {" "}
                · Valor bodega: <strong>{formatMoney(kpis.total_inventory_value_cop, currency)} {currency}</strong> ·
                Entregas proveedor a tiempo: <strong>{kpis.on_time_delivery_pct.toFixed(1)}%</strong> · Planes
                pendientes D/E: <strong>{kpis.pending_plans_count}</strong>
              </>
            ) : null}
          </p>
        </div>
        <div className="page-head-filters">
          <div className="filter-pills" role="group" aria-label="Filtrar por estado">
            <button
              className={`pill ${activeFilter === "all" ? "is-active" : ""}`}
              onClick={() => onFilterChange("all")}
              type="button"
            >
              Todos ({allCount})
            </button>
            <button
              className={`pill ${activeFilter === "critical" ? "is-active" : ""}`}
              onClick={() => onFilterChange("critical")}
              type="button"
            >
              Crítico · Pedir Ya ({kpis.critical_count})
            </button>
            <button
              className={`pill ${activeFilter === "warning" ? "is-active" : ""}`}
              onClick={() => onFilterChange("warning")}
              type="button"
            >
              Preventivo ({kpis.warning_count})
            </button>
            <button
              className={`pill ${activeFilter === "overstock" ? "is-active" : ""}`}
              onClick={() => onFilterChange("overstock")}
              type="button"
            >
              Sobrestock ({kpis.overstock_count})
            </button>
          </div>
          {hasOfficialClasses && (
            <div className="filter-pills" role="group" aria-label="Filtrar por clase oficial Ecopetrol">
              {[
                { key: "ALL", label: "Todas Clases" },
                { key: "B", label: `B · Seguridad (${kpis.class_counts.B || 0})` },
                { key: "A", label: `A · Operativo (${kpis.class_counts.A || 0})` },
                { key: "C", label: `C · Rotación (${kpis.class_counts.C || 0})` },
                { key: "D", label: `D · Manto (${kpis.class_counts.D || 0})` },
                { key: "E", label: `E · Parada (${kpis.class_counts.E || 0})` },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`pill ${classFilter === item.key ? "is-active" : ""}`}
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  onClick={() => onClassFilterChange(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {alerts.length > 0 && (
        <section className="live-alerts-stack" aria-label="Alertas en vivo desde bodega">
          {alerts.slice(0, 3).map((al) => (
            <div
              key={al.id}
              className={`live-alert-banner ${al.severity === "warning" ? "is-warning" : ""}`}
            >
              <div>
                <strong>Alerta automática desde piso de bodega:</strong> {al.message}
              </div>
              <div className="live-alert-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ height: 30, fontSize: 12 }}
                  onClick={() => {
                    onSelectSku(al.material_id);
                    setSubTab("plan");
                  }}
                >
                  Inspeccionar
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

      <section className="ledger-strip" aria-label="Resumen operativo">
        <div className="ledger-cell">
          <span className="ledger-label">Materiales en riesgo de quiebre</span>
          <div className="ledger-value-row">
            <strong className="ledger-num text-danger">{displayedCritical}</strong>
            <span className="ledger-delta badge-danger">
              {kpis.vital_protected_count}/{kpis.vital_total_count} Vitales cubiertos
            </span>
          </div>
          <span className="ledger-note">
            {kpis.static_hidden_stockouts_count} quiebres ocultos detectados vs ERP tradicional
          </span>
        </div>
        <div className="ledger-cell">
          <span className="ledger-label">
            {simParams.budgetCap !== null ? "OC Aprobada (Knapsack)" : "Compra recomendada este ciclo"}
          </span>
          <div className="ledger-value-row">
            <strong className="ledger-num">{formatMoney(displayedPurchase, currency)}</strong>
            <span className="ledger-unit">{currency}</span>
          </div>
          <span className="ledger-note">
            Riesgo parada evitado: {formatMoney(displayedRiskAvoided, currency)} {currency}
          </span>
        </div>
        <div className="ledger-cell">
          <span className="ledger-label">Capital inmovilizado en sobrestock</span>
          <div className="ledger-value-row">
            <strong className="ledger-num text-info">
              {formatMoney(kpis.immobilized_capital_cop, currency)}
            </strong>
            <span className="ledger-unit">{currency}</span>
          </div>
          <span className="ledger-note">
            Ahorro bodega 22%: {formatMoney(kpis.annual_holding_cost_saved, currency)} {currency}/año
          </span>
        </div>
        <div className="ledger-cell">
          <span className="ledger-label">Precisión pronóstico (Backtesting)</span>
          <div className="ledger-value-row">
            <strong className="ledger-num text-ok">{kpis.avg_accuracy_pct.toFixed(1)}%</strong>
            <span className="ledger-delta badge-ok">-{kpis.avg_mae_reduction_pct.toFixed(1)}% MAE</span>
          </div>
          <span className="ledger-note">
            IA ({kpis.avg_accuracy_pct.toFixed(1)}%) vs Promedio Móvil ({kpis.avg_sma_accuracy_pct.toFixed(1)}%)
          </span>
        </div>
      </section>

      <WhatIfPortfolioBar
        params={simParams}
        onChange={setSimParams}
        basePurchaseTotal={kpis.recommended_purchase_cop}
        simResult={simResult}
        currency={currency}
        loading={simLoading}
      />

      <div className="subtabs-bar" role="tablist" aria-label="Vistas analíticas del Planificador">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "plan"}
          className={`subtab-btn ${subTab === "plan" ? "is-active" : ""}`}
          onClick={() => setSubTab("plan")}
        >
          1. Plan Prescriptivo &amp; OC ({materials.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "matrix"}
          className={`subtab-btn ${subTab === "matrix" ? "is-active" : ""}`}
          onClick={() => setSubTab("matrix")}
        >
          2. Mapa Syntetos-Boylan (ADI vs. CV²)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "benchmark"}
          className={`subtab-btn ${subTab === "benchmark" ? "is-active" : ""}`}
          onClick={() => setSubTab("benchmark")}
        >
          3. Antes vs. Después (ERP vs. Motor IA)
        </button>
      </div>

      {subTab === "matrix" ? (
        <SyntetosBoylanChart
          materials={materials}
          selectedSku={selectedPart?.material_id || ""}
          onSelectSku={(sku) => {
            onSelectSku(sku);
            setSubTab("plan");
          }}
        />
      ) : subTab === "benchmark" ? (
        <BenchmarkView
          materials={materials}
          kpis={kpis}
          onSelectSku={(sku) => {
            onSelectSku(sku);
            setSubTab("plan");
          }}
        />
      ) : (
        <div className="planner-grid">
          <section className="panel table-panel" aria-label="Órdenes sugeridas">
            <div className="panel-header">
              <h2>Qué pedir, cuánto y cuándo</h2>
              <span className="panel-meta">
                Ordenado por Índice de Riesgo Operativo · Clic en una fila para inspeccionar
              </span>
            </div>

            <div className="table-scroll">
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
                        No hay repuestos que coincidan con el filtro o búsqueda actual.
                      </td>
                    </tr>
                  ) : (
                    materials.map((p) => {
                      const sim = simMap.get(p.material_id);
                      const effRop = sim ? sim.sim_rop : p.rop;
                      const effQty = sim ? sim.budget_approved_qty : p.order_qty;
                      const effStatus = sim ? sim.sim_status : p.status;
                      const effStatusLabel = sim ? sim.sim_status_label : p.status_label;
                      const effDeadline = sim ? sim.sim_deadline_label : p.deadline_label;
                      const effRisk = sim ? sim.sim_risk_index : p.risk_index;
                      const effLt = Math.max(2, p.lead_time_dias + simParams.delayDays);

                      return (
                        <tr
                          key={p.material_id}
                          className={selectedPart?.material_id === p.material_id ? "is-selected" : ""}
                          onClick={() => onSelectSku(p.material_id)}
                        >
                          <td className="td-primary">
                            <span className="part-cell-name">
                              {p.nombre}
                              {p.static_erp_vulnerability === "QUIEBRE_OCULTO" && (
                                <span className="hidden-stockout-badge">Quiebre Oculto ERP</span>
                              )}
                            </span>
                            <span className="mono-tag">{p.material_id}</span>
                            <span className="part-cell-sub">
                              Riesgo {effRisk}/100 · {p.pattern}
                            </span>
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
                            / {effRop} {p.unidad_medida}
                          </td>
                          <td data-label="Lead Time">{effLt} días</td>
                          <td data-label="Recomendación IA" className="td-rec">
                            {effQty > 0 ? (
                              <>
                                <span className="rec-strong">
                                  Pedir {effQty} {p.unidad_medida}
                                </span>
                                <span className="rec-date">Antes: {effDeadline}</span>
                                {sim?.budget_cut && (
                                  <span className="knapsack-badge">
                                    Knapsack: {sim.sim_order_qty} → {sim.budget_approved_qty} uds
                                  </span>
                                )}
                              </>
                            ) : sim?.budget_cut ? (
                              <>
                                <span className="rec-strong">Postergado por Tope</span>
                                <span className="knapsack-badge">
                                  Óptimo: {sim.sim_order_qty} uds
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="rec-strong">{effDeadline}</span>
                                <span className="rec-date">No generar orden</span>
                              </>
                            )}
                          </td>
                          <td data-label="Estado" className="td-status">
                            <span className={`status-badge ${statusBadgeClass(effStatus)}`}>
                              {effStatusLabel}
                            </span>
                            {selectedPart?.material_id === p.material_id && (
                              <button
                                type="button"
                                className="mobile-inspect-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  document
                                    .getElementById("part-inspector-anchor")
                                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                                }}
                              >
                                Ver detalle ↓
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div id="part-inspector-anchor">
            <PartInspector
              part={selectedPart}
              currency={currency}
              portfolioSimItem={selectedSimItem}
              onJumpToWarehouse={onJumpToWarehouse}
            />
          </div>
        </div>
      )}
    </main>
  );
}
