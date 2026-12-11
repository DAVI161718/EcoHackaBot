import { useEffect, useState } from "react";
import {
  fetchMaterialDetail,
  formatMoney,
  sendTelegramLowStockAlert,
  simulateWhatIf,
  updateMaterialPhoto,
} from "../api";
import type { MaterialSummary, MovementRecord, WhatIfItemSimulation } from "../types";
import { ProductPhotoPicker } from "./ProductPhotoPicker";

interface PartInspectorProps {
  part: MaterialSummary | null;
  currency?: string;
  portfolioSimItem?: WhatIfItemSimulation | null;
  onJumpToWarehouse?: (sku: string) => void;
  onPhotoUpdated?: () => void;
}

export function statusBadgeClass(status: string): string {
  if (status === "critical") return "badge-danger";
  if (status === "warning") return "badge-warn";
  if (status === "overstock") return "badge-info";
  return "badge-ok";
}

export function PartInspector({
  part,
  currency = "COP",
  portfolioSimItem = null,
  onJumpToWarehouse,
  onPhotoUpdated,
}: PartInspectorProps) {
  const [delayDays, setDelayDays] = useState(0);
  const [demandMult, setDemandMult] = useState(1.0);
  const [whatIfResult, setWhatIfResult] = useState<WhatIfItemSimulation | null>(null);
  const [recentMovements, setRecentMovements] = useState<MovementRecord[]>([]);
  const [tgBusy, setTgBusy] = useState(false);
  const [tgFeedback, setTgFeedback] = useState<string | null>(null);
  const [editingPhoto, setEditingPhoto] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  useEffect(() => {
    setDelayDays(0);
    setDemandMult(1.0);
    setWhatIfResult(null);
    setTgFeedback(null);
    setEditingPhoto(false);
    if (!part) return;
    let cancelled = false;
    fetchMaterialDetail(part.material_id)
      .then((res) => {
        if (!cancelled) setRecentMovements(res.recent_movements);
      })
      .catch(() => {
        if (!cancelled) setRecentMovements([]);
      });
    return () => {
      cancelled = true;
    };
  }, [part?.material_id, part?.stock_actual]);

  useEffect(() => {
    if (!part) return;
    if (delayDays === 0 && demandMult === 1.0) {
      setWhatIfResult(null);
      return;
    }
    const timer = window.setTimeout(() => {
      simulateWhatIf({
        material_id: part.material_id,
        delay_days: delayDays,
        demand_multiplier: demandMult,
      })
        .then((res) => setWhatIfResult(res.item_result))
        .catch(() => setWhatIfResult(null));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [part?.material_id, delayDays, demandMult]);

  if (!part) {
    return (
      <aside className="panel inspector-panel" aria-label="Inspector del repuesto">
        <p className="panel-meta">Selecciona un repuesto de la tabla para ver su pronóstico y ubicación.</p>
      </aside>
    );
  }

  const effectiveSim = whatIfResult || portfolioSimItem;
  const activeRop = effectiveSim ? effectiveSim.sim_rop : part.rop;
  const activeSafety = effectiveSim ? effectiveSim.sim_safety_stock : part.safety_stock;
  const activeQty = effectiveSim ? effectiveSim.budget_approved_qty : part.order_qty;
  const activeStatus = effectiveSim ? effectiveSim.sim_status : part.status;
  const activeStatusLabel = effectiveSim ? effectiveSim.sim_status_label : part.status_label;
  const activeDeadline = effectiveSim ? effectiveSim.sim_deadline_label : part.deadline_label;

  const hist = part.history.slice(-12);
  const fc = part.forecast.slice(0, 6);
  const maxVal = Math.max(...hist, ...fc, activeRop, 4);
  const w = 360;
  const h = 136;
  const padL = 22;
  const padR = 10;
  const padT = 14;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const totalCols = hist.length + fc.length;
  const stepX = plotW / Math.max(totalCols, 1);
  const yPos = (val: number) => padT + plotH - (val / maxVal) * plotH;

  const predPts = fc.map((v, idx) => {
    const i = hist.length + idx;
    return {
      x: padL + i * stepX + stepX / 2,
      y: yPos(v),
      v,
    };
  });

  const lastHistX = padL + Math.max(hist.length - 1, 0) * stepX + stepX / 2;
  const lastHistY = yPos(hist[hist.length - 1] ?? 0);
  const linePath = [`M ${lastHistX.toFixed(1)} ${lastHistY.toFixed(1)}`]
    .concat(predPts.map((pt) => `L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`))
    .join(" ");

  const ropY = yPos(activeRop);
  const splitX = padL + hist.length * stepX;

  const aisles = ["A", "B", "C", "D", "E", "F"];
  const targetRowMatch = Math.min(Math.max(part.row_num, 1), 3);
  const expl = part.explanation;

  return (
    <aside className="panel inspector-panel" aria-label="Inspector del repuesto">
      <div className="inspector-head">
        <div className="inspector-head-main">
          {part.image_data && (
            <img
              src={part.image_data}
              alt={part.nombre}
              className="inspector-photo-img"
            />
          )}
          <div>
            <span className="mono-tag">{part.material_id}</span>
            <h2>{part.nombre}</h2>
            <span className="panel-meta">
              {part.categoria} · {part.bodega} · {part.tag_equipo || part.area_operativa}
            </span>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 30, fontSize: 12 }}
            disabled={photoBusy}
            onClick={() => setEditingPhoto((v) => !v)}
          >
            {part.image_data ? "Cambiar foto" : "+ Agregar foto"}
          </button>
          <span className={`status-badge ${statusBadgeClass(activeStatus)}`}>{activeStatusLabel}</span>
        </div>
      </div>

      {editingPhoto && (
        <ProductPhotoPicker
          value={part.image_data || ""}
          onChange={(dataUrl) => {
            setPhotoBusy(true);
            updateMaterialPhoto(part.material_id, dataUrl)
              .then(() => {
                setEditingPhoto(false);
                onPhotoUpdated?.();
              })
              .catch(() => {})
              .finally(() => setPhotoBusy(false));
          }}
        />
      )}

      <div className="inspector-body-grid">
        <div className="inspector-col">
          <div className="inspector-action-box">
        <div className="action-row">
          <span className="action-title">Decisión KRONOS MRO ({part.matrix_label})</span>
          <strong className="action-deadline">
            {activeQty > 0 ? `Pedir ${activeQty} ${part.unidad_medida} · ${activeDeadline}` : activeDeadline}
          </strong>
        </div>
        <p className="action-desc">{expl?.headline || part.reason}</p>
        {(activeStatus === "critical" || activeStatus === "warning") && (
          <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 30, fontSize: 12 }}
              disabled={tgBusy}
              onClick={() => {
                setTgBusy(true);
                setTgFeedback(null);
                sendTelegramLowStockAlert({ material_id: part.material_id })
                  .then((r) => setTgFeedback(r.detail))
                  .catch((err) =>
                    setTgFeedback(err instanceof Error ? err.message : "Error enviando alerta.")
                  )
                  .finally(() => setTgBusy(false));
              }}
            >
              {tgBusy ? "Enviando..." : "Enviar alerta Telegram"}
            </button>
            {tgFeedback && <span className="mono-subtle">{tgFeedback}</span>}
          </div>
        )}
      </div>

      <div className="metrics-mini-grid">
        <div className="mini-stat">
          <span>Físico + Tráns. / ROP</span>
          <strong>
            {part.stock_actual}+{part.stock_transito} / {activeRop}
          </strong>
        </div>
        <div className="mini-stat">
          <span>Stock Seguro</span>
          <strong>{activeSafety} uds</strong>
        </div>
        <div className="mini-stat">
          <span>Cobertura</span>
          <strong>{part.days_of_coverage > 900 ? ">2 años" : `${part.days_of_coverage} d`}</strong>
        </div>
        <div className="mini-stat">
          <span>Riesgo Evitado</span>
          <strong>
            {part.expected_downtime_risk_avoided > 0
              ? `${formatMoney(part.expected_downtime_risk_avoided, currency)}`
              : `${part.risk_index}/100`}
          </strong>
        </div>
      </div>

      {expl?.why_model && (
        <div className="explain-box">
          <strong>Explicabilidad del Copiloto Prescriptivo</strong>
          <p>{expl.why_model}</p>
          <p>{expl.why_quantity}</p>
          {expl.formula_summary && <div className="formula-pill">{expl.formula_summary}</div>}
        </div>
      )}

      {expl?.consequence_if_ignored && (
        <div
          className={`consequence-box ${
            activeStatus === "critical" ? "is-danger" : activeStatus === "overstock" ? "is-info" : ""
          }`}
        >
          <strong>Impacto si NO se ejecuta esta recomendación: </strong>
          {expl.consequence_if_ignored}
        </div>
      )}

      {expl?.transfer_suggestion && (
        <div className="transfer-box">
          <strong>Traspaso Inter-Planta: </strong>
          {expl.transfer_suggestion}
        </div>
      )}

      {part.static_erp_vulnerability !== "ALINEADO" && (
        <div className="erp-vuln-box">
          <strong style={{ color: "var(--danger-ink)" }}>
            {part.static_erp_vulnerability === "QUIEBRE_OCULTO"
              ? "Quiebre Oculto vs. ERP Tradicional: "
              : "Compra Excesiva vs. ERP Tradicional: "}
          </strong>
          {part.static_erp_note}
        </div>
      )}

      {(part.ecopetrol_class || part.planned_qty > 0 || part.shortage_months > 0) && (
        <div className="erp-vuln-box">
          <strong>Referencia Reto Ecopetrol: </strong>
          {part.ecopetrol_class ? `Clase ${part.ecopetrol_class} (${part.tipo_codigo}) · ` : ""}
          {part.ref_pp !== null && part.ref_sm !== null
            ? `PP oficial=${part.ref_pp} / SM=${part.ref_sm} uds (${part.horizonte_anios}a)`
            : part.planned_qty > 0
              ? `Plan ${part.plan_type || "D/E"}: ${part.planned_qty} uds (${part.next_plan_date})`
              : "Sin PP/SM permanente"}
          {part.shortage_months > 0 ? ` · ${part.shortage_months} mes(es) con faltante histórico` : ""}
        </div>
      )}

      {portfolioSimItem?.budget_cut && (
        <div className="transfer-box">
          <strong>Ajuste por Tope Presupuestal Knapsack: </strong>
          Cantidad óptima ({portfolioSimItem.sim_order_qty} uds) ajustada a{" "}
          <strong>{portfolioSimItem.budget_approved_qty} uds</strong> priorizando mayor Riesgo Evitado / {currency}.
        </div>
      )}
        </div>

        <div className="inspector-col">
          <div className="chart-block">
        <div className="block-title-row">
          <h3>Pronóstico vs Consumo Histórico</h3>
          <span className="mono-subtle">
            {part.model_used} · {part.pattern}
          </span>
        </div>
        <div className="svg-chart-wrap">
          <svg
            viewBox={`0 0 ${w} ${h}`}
            width="100%"
            height="136"
            role="img"
            aria-label="Gráfico de demanda histórica y pronóstico"
          >
            <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="var(--chart-axis)" strokeWidth="1" />
            <line
              x1={splitX}
              y1={padT}
              x2={splitX}
              y2={padT + plotH}
              stroke="var(--chart-axis)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <line
              x1={padL}
              y1={ropY}
              x2={w - padR}
              y2={ropY}
              stroke="var(--chart-rop)"
              strokeDasharray="4 3"
              strokeWidth="1.6"
            />
            <text
              x={padL + 2}
              y={Math.max(ropY - 4, 11)}
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
              fill="var(--chart-rop-ink)"
            >
              ROP ({activeRop})
            </text>
            {hist.map((v, i) => {
              const barH = Math.max((v / maxVal) * plotH, 2);
              const x = padL + i * stepX + 3;
              const y = padT + plotH - barH;
              return (
                <rect
                  key={i}
                  x={x}
                  y={y}
                  width={Math.max(stepX - 6, 3)}
                  height={barH}
                  rx="2"
                  fill="var(--chart-hist)"
                />
              );
            })}
            <path
              d={linePath}
              fill="none"
              stroke="var(--chart-pred)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {predPts.map((pt, idx) => (
              <circle
                key={idx}
                cx={pt.x}
                cy={pt.y}
                r="3.4"
                fill="var(--surface)"
                stroke="var(--chart-pred)"
                strokeWidth="2"
              />
            ))}
            <text x={padL} y={h - 6} fontSize="9" fontFamily="Public Sans, sans-serif" fill="var(--ink-3)">
              Últimos {hist.length} meses
            </text>
            <text
              x={splitX + 4}
              y={h - 6}
              fontSize="9"
              fontFamily="Public Sans, sans-serif"
              fill="var(--chart-pred)"
              fontWeight="600"
            >
              Pronóstico +{fc.length}m
            </text>
          </svg>
        </div>
        <div className="chart-legend">
          <span>
            <i className="leg-box leg-hist" /> Histórico
          </span>
          <span>
            <i className="leg-box leg-pred" /> {part.model_used}
          </span>
          <span>
            <i className="leg-box leg-rop" /> ROP ({activeRop})
          </span>
          <span className="mono-subtle">
            ADI {part.adi.toFixed(2)} · CV² {part.cv2.toFixed(2)} · p={Math.round(part.demand_probability * 100)}%
          </span>
        </div>
      </div>

      <div className="rack-block">
        <div className="block-title-row">
          <h3>Ubicación Física en Bodega</h3>
          <span className="mono-coord">{part.ubicacion}</span>
        </div>
        <div className="rack-grid" aria-label="Mapa de estantería">
          {[1, 2, 3].flatMap((row) =>
            aisles.map((a) => {
              const isTarget = a === part.aisle && row === targetRowMatch;
              const label = isTarget ? `${a}-F${part.row_num}` : `${a}${row}`;
              return (
                <div key={`${a}${row}`} className={`rack-cell ${isTarget ? "is-target" : ""}`}>
                  {label}
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="whatif-block">
        <div className="block-title-row">
          <h3>Simulador Local del SKU</h3>
          <span className="mono-subtle">
            +{delayDays}d entrega · Demanda x{demandMult.toFixed(2)}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={45}
          step={5}
          value={delayDays}
          onChange={(e) => setDelayDays(Number(e.target.value))}
          className="ecopetrol-slider"
          aria-label="Simular retraso de proveedor en días"
        />
        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
          {[1.0, 1.25, 1.5].map((m) => (
            <button
              key={m}
              type="button"
              className={`pill ${demandMult === m ? "is-active" : ""}`}
              style={{ padding: "4px 10px", fontSize: 12 }}
              onClick={() => setDemandMult(m)}
            >
              Demanda x{m.toFixed(2)}
            </button>
          ))}
        </div>
        <div className="whatif-result">
          {whatIfResult ? (
            <>
              <strong>{whatIfResult.sim_status_label}:</strong> {whatIfResult.summary} (Δ inversión:{" "}
              {formatMoney(whatIfResult.delta_order_cost, currency)} {currency}).
            </>
          ) : (
            <>
              Entrega nominal ({part.lead_time_dias}d): ROP <strong>{part.rop} uds</strong> y stock seguro{" "}
              <strong>{part.safety_stock} uds</strong> ({part.safety_stock_method}).
            </>
          )}
        </div>
      </div>

      {onJumpToWarehouse && (
        <div style={{ display: "flex", gap: 10 }}>
          <button
            type="button"
            className="btn-gold"
            style={{ flex: 1 }}
            onClick={() => onJumpToWarehouse(part.material_id)}
          >
            Abrir en Bodega Móvil / QR
          </button>
        </div>
      )}

      {recentMovements.length > 0 && (
        <div className="movements-log">
          <div className="block-title-row">
            <h3>Últimos movimientos en piso</h3>
            <span className="mono-subtle">{recentMovements.length} reg.</span>
          </div>
          <div className="movements-list">
            {recentMovements.slice(0, 8).map((mov) => (
              <div key={mov.id} className="movement-row">
                <span>
                  <strong>{mov.movement_type === "out" ? "Salida (-)" : "Entrada (+)"}</strong> {mov.quantity} uds ·{" "}
                  {mov.work_order}
                </span>
                <span className="mono-subtle">
                  {mov.stock_before} → {mov.stock_after} uds
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
        </div>
      </div>
    </aside>
  );
}
