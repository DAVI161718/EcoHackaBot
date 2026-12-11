import { useEffect, useMemo, useRef, useState } from "react";
import {
  auditGraphDecision,
  fetchOperationalGraph,
  runGraphWhatIf,
  simulateGraphFailure,
} from "../api";
import type {
  GraphFailureResponse,
  GraphNode,
  GraphWhatIfResponse,
  OperationalGraphResponse,
} from "../types";

interface ImpactGraphViewProps {
  warehouses: string[];
  warehouse: string;
  userDisplayName: string;
  onNotify: (msg: string) => void;
  onOpenFontumiForSku?: (sku: string) => void;
}

const LAYER_ORDER: Array<{ key: GraphNode["layer"]; label: string; x: number }> = [
  { key: "ABASTECIMIENTO", label: "Bodegas & Mamonal", x: 115 },
  { key: "CATEGORIA", label: "Categorías", x: 350 },
  { key: "SKU", label: "Repuestos (IRC)", x: 605 },
  { key: "MAQUINA", label: "Máquinas SAP PM", x: 865 },
  { key: "PROCESO", label: "Procesos Reficar", x: 1105 },
];

function fmtCop(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B COP`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M COP`;
  return `${sign}$${Math.round(abs).toLocaleString("es-CO")} COP`;
}

export function ImpactGraphView({
  warehouses,
  warehouse,
  userDisplayName,
  onNotify,
  onOpenFontumiForSku,
}: ImpactGraphViewProps) {
  const [whFilter, setWhFilter] = useState<string>(warehouse || "ALL");
  const [procFilter, setProcFilter] = useState<string>("ALL");
  const [onlyCritical, setOnlyCritical] = useState<boolean>(false);
  const [onlyFrozen, setOnlyFrozen] = useState<boolean>(false);
  const [collapseSkus, setCollapseSkus] = useState<boolean>(false);
  const [maxSkus, setMaxSkus] = useState<number>(22);

  // Parámetros What-If
  const [delayDays, setDelayDays] = useState<number>(0);
  const [budgetUnlimited, setBudgetUnlimited] = useState<boolean>(true);
  const [budgetMillions, setBudgetMillions] = useState<number>(1200);
  const [corrosivity, setCorrosivity] = useState<number>(0.35);
  const [serviceTarget, setServiceTarget] = useState<number>(0.95);

  const [graphData, setGraphData] = useState<OperationalGraphResponse | null>(null);
  const [whatIfData, setWhatIfData] = useState<GraphWhatIfResponse | null>(null);
  const [failureData, setFailureData] = useState<GraphFailureResponse | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [whatIfTab, setWhatIfTab] = useState<"buy" | "alt" | "postpone">("buy");

  // Zoom / Pan en SVG
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  // Reloj financiero simulado en vivo
  const [clockRunning, setClockRunning] = useState<boolean>(false);
  const [clockSpeed, setClockSpeed] = useState<1 | 60 | 3600>(60);
  const [elapsedSimSeconds, setElapsedSimSeconds] = useState<number>(0);

  const [loading, setLoading] = useState<boolean>(true);
  const [simBusy, setSimBusy] = useState<boolean>(false);

  // Cargar grafo ante filtros y sliders What-If
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const budgetCap = budgetUnlimited ? null : budgetMillions * 1_000_000;
    Promise.all([
      fetchOperationalGraph({
        warehouse: whFilter,
        process_filter: procFilter,
        only_critical: onlyCritical,
        only_frozen: onlyFrozen,
        delay_days: delayDays,
        corrosivity_index: corrosivity,
        service_level_target: serviceTarget,
        max_skus: maxSkus,
      }),
      runGraphWhatIf({
        delay_days: delayDays,
        budget_cap: budgetCap,
        corrosivity_index: corrosivity,
        service_level_target: serviceTarget,
        warehouse: whFilter,
        process_filter: procFilter,
      }),
    ])
      .then(([gRes, wRes]) => {
        if (cancelled) return;
        setGraphData(gRes);
        setWhatIfData(wRes);
        setSelectedNodeId((prev) => {
          if (prev && gRes.nodes.some((n) => n.id === prev)) return prev;
          const firstCrit =
            gRes.nodes.find((n) => n.layer === "SKU" && n.irc_score >= 65) ||
            gRes.nodes.find((n) => n.layer === "SKU") ||
            gRes.nodes.find((n) => n.layer === "MAQUINA");
          return firstCrit?.id || "";
        });
      })
      .catch(() => {
        if (!cancelled) onNotify("No se pudo recalcular el grafo operativo.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    whFilter,
    procFilter,
    onlyCritical,
    onlyFrozen,
    delayDays,
    budgetUnlimited,
    budgetMillions,
    corrosivity,
    serviceTarget,
    maxSkus,
    onNotify,
  ]);

  // Ticker del reloj financiero en vivo (actualización cada 1s)
  useEffect(() => {
    if (!clockRunning || !failureData) return;
    const timer = window.setInterval(() => {
      setElapsedSimSeconds((s) => s + clockSpeed);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [clockRunning, clockSpeed, failureData]);

  // Posicionamiento automático por capas + soporte para colapsar SKUs por categoría
  const layout = useMemo(() => {
    if (!graphData) {
      return { nodes: [] as Array<GraphNode & { x: number; y: number }>, edges: [] as Array<{ id: string; sourceX: number; sourceY: number; targetX: number; targetY: number; type: string; active: boolean }> };
    }
    const visibleNodes = collapseSkus
      ? graphData.nodes.filter((n) => n.layer !== "SKU")
      : graphData.nodes;

    const byLayer: Record<string, GraphNode[]> = {};
    for (const n of visibleNodes) {
      (byLayer[n.layer] ||= []).push(n);
    }

    const posMap = new Map<string, { x: number; y: number; node: GraphNode }>();
    const positioned: Array<GraphNode & { x: number; y: number }> = [];
    const svgHeight = 660;

    for (const layerDef of LAYER_ORDER) {
      const list = byLayer[layerDef.key] || [];
      const count = list.length;
      const topPad = 76;
      const usableH = svgHeight - topPad - 36;
      const step = count > 1 ? usableH / (count - 1) : 0;
      list.forEach((n, idx) => {
        const y = count === 1 ? svgHeight / 2 : topPad + idx * step;
        const p = { ...n, x: layerDef.x, y };
        positioned.push(p);
        posMap.set(n.id, { x: layerDef.x, y, node: p });
      });
    }

    const activeEdgeSet = new Set(failureData?.highlighted_edges || []);
    const edgesOut: Array<{
      id: string;
      sourceX: number;
      sourceY: number;
      targetX: number;
      targetY: number;
      type: string;
      active: boolean;
    }> = [];

    if (collapseSkus) {
      // Al colapsar SKUs, sintetizar enlaces Categoría -> Máquina sin duplicar
      const skuToCat = new Map<string, string>();
      graphData.nodes.forEach((n) => {
        if (n.layer === "SKU" && n.category_id) skuToCat.set(n.id, n.category_id);
      });
      const seenSynth = new Set<string>();
      for (const e of graphData.edges) {
        const src = skuToCat.get(e.source) || e.source;
        const dst = skuToCat.get(e.target) || e.target;
        if (src === dst) continue;
        const pSrc = posMap.get(src);
        const pDst = posMap.get(dst);
        if (!pSrc || !pDst) continue;
        const synthKey = `${src}->${dst}`;
        if (seenSynth.has(synthKey)) continue;
        seenSynth.add(synthKey);
        edgesOut.push({
          id: e.id,
          sourceX: pSrc.x,
          sourceY: pSrc.y,
          targetX: pDst.x,
          targetY: pDst.y,
          type: e.type,
          active: activeEdgeSet.has(e.id),
        });
      }
    } else {
      for (const e of graphData.edges) {
        const pSrc = posMap.get(e.source);
        const pDst = posMap.get(e.target);
        if (!pSrc || !pDst) continue;
        edgesOut.push({
          id: e.id,
          sourceX: pSrc.x,
          sourceY: pSrc.y,
          targetX: pDst.x,
          targetY: pDst.y,
          type: e.type,
          active: activeEdgeSet.has(e.id),
        });
      }
    }

    return { nodes: positioned, edges: edgesOut };
  }, [graphData, collapseSkus, failureData]);

  const selectedNode = useMemo(
    () => graphData?.nodes.find((n) => n.id === selectedNodeId) || null,
    [graphData, selectedNodeId]
  );

  const handleSimulateFailure = async (targetNodeId?: string) => {
    const id = targetNodeId || selectedNodeId;
    if (!id) return;
    setSimBusy(true);
    try {
      const res = await simulateGraphFailure({
        node_id: id,
        delay_days: delayDays,
        corrosivity_index: corrosivity,
      });
      setFailureData(res);
      setElapsedSimSeconds(0);
      setClockRunning(true);
      onNotify(`Cascada calculada en ${res.compute_ms} ms sobre ${res.origin_label}.`);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : "Selecciona una Máquina o Repuesto (SKU) para simular falla."
      );
    } finally {
      setSimBusy(false);
    }
  };

  const handleAuditDecision = async (
    scenarioType: "WHAT_IF" | "FALLA_CASCADA",
    decision: string
  ) => {
    try {
      const summary =
        scenarioType === "FALLA_CASCADA" && failureData
          ? {
              origin: failureData.origin_node_id,
              loss_per_hour_cop: failureData.loss_per_hour_cop,
              recommended_action: failureData.recommended_action,
            }
          : {
              deltas: whatIfData?.deltas || {},
              prioritize_count: whatIfData?.prioritize_buy.length || 0,
            };
      const res = await auditGraphDecision({
        scenario_type: scenarioType,
        params: {
          delay_days: delayDays,
          budget_cap: budgetUnlimited ? null : budgetMillions * 1_000_000,
          corrosivity_index: corrosivity,
          service_level_target: serviceTarget,
        },
        result_summary: summary,
        responsible_user: userDisplayName || "Planificador MRO",
        human_decision: decision,
      });
      onNotify(`Decisión Human-in-the-Loop auditada (#${res.sim_id}).`);
    } catch {
      onNotify("No se pudo registrar la auditoría (requiere rol administrador).");
    }
  };

  const liveAccumulatedLoss = failureData
    ? (failureData.loss_per_hour_cop / 3600) * elapsedSimSeconds
    : 0;

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Grafo de Impacto Operativo · KRONOS V2</h1>
          <p className="page-sub">
            Topología multicapa en vivo (Bodegas/Mamonal → Categorías → SKUs → Máquinas SAP PM → Procesos Reficar) con simulador What-If y cascada de fallas.
          </p>
        </div>
        <div className="page-head-actions">
          {graphData && (
            <span className="status-badge is-optimal">
              Motor {graphData.compute_ms} ms · C5-M {graphData.environment.corrosivity_used} ({graphData.environment.fuente})
            </span>
          )}
          {failureData && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setFailureData(null);
                setClockRunning(false);
                setElapsedSimSeconds(0);
              }}
            >
              Limpiar Cascada
            </button>
          )}
        </div>
      </div>

      {/* KPIs Ejecutivos del Grafo */}
      {graphData && (
        <section className="graph-kpi-strip" aria-label="Indicadores del grafo">
          <div className="graph-kpi-card">
            <span>SKUs IRC Alto / Crítico (≥65)</span>
            <strong className="text-danger">{graphData.summary.critical_irc_skus}</strong>
            <small>De {graphData.summary.evaluated_skus} evaluados · Máx IRC {graphData.summary.max_irc}</small>
          </div>
          <div className="graph-kpi-card">
            <span>Capital Congelado (Slow-Moving)</span>
            <strong className="text-info">{fmtCop(graphData.summary.frozen_capital_cop)}</strong>
            <small>{graphData.summary.frozen_capital_skus} SKUs aptos para STO inter-bodega</small>
          </div>
          <div className="graph-kpi-card">
            <span>Sustitución Local Mamonal</span>
            <strong style={{ color: "var(--ok-ink)" }}>{graphData.summary.local_sourcing_candidates} SKUs</strong>
            <small>{graphData.local_suppliers_count} proveedores certificados (&lt;15 días)</small>
          </div>
          <div className="graph-kpi-card">
            <span>Duplicados MDM NLP</span>
            <strong>{graphData.summary.duplicate_pairs} pares</strong>
            <small>Ahorro potencial {fmtCop(graphData.summary.duplicate_savings_cop)}</small>
          </div>
        </section>
      )}

      {/* Reloj Financiero + Propagación de Cascada cuando está activo */}
      {failureData && (
        <section className="cascade-banner" aria-label="Simulación de falla en cascada">
          <div className="cascade-top">
            <div>
              <span className="mono-tag">MODO CASCADA ACTIVO · ORIGEN: {failureData.origin_label}</span>
              <h2 style={{ margin: "4px 0" }}>
                {failureData.processes_stopped_count} proceso(s) en pausa · {failureData.processes_degraded_count} degradado(s) · {failureData.blocked_tasks_count} órdenes bloqueadas
              </h2>
              <p className="page-sub" style={{ margin: 0 }}>
                {failureData.preventive_purpose}
              </p>
            </div>
            <div className="cascade-ticker-box">
              <div className="ticker-label">Pérdida acumulada en sesión (en vivo)</div>
              <div className="ticker-value">{fmtCop(liveAccumulatedLoss)}</div>
              <div className="ticker-rate">
                {fmtCop(failureData.loss_per_hour_cop)}/h · {fmtCop(failureData.loss_per_minute_cop)}/min
                {failureData.energy_surcharge_hour_cop > 0 && ` (incluye sobrecosto $857/kWh)`}
              </div>
              <div className="ticker-controls">
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => setClockRunning((v) => !v)}
                >
                  {clockRunning ? "Pausar reloj" : "Reanudar"}
                </button>
                {([1, 60, 3600] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    className={`mode-btn ${clockSpeed === spd ? "is-active" : ""}`}
                    style={{ height: 28, padding: "0 8px", fontSize: 11.5 }}
                    onClick={() => setClockSpeed(spd)}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="cascade-grid">
            <div className="cascade-card">
              <h3>Secuencia del Efecto Dominó</h3>
              <ol className="domino-list">
                {failureData.domino_steps.map((st) => (
                  <li key={st.step}>
                    <strong>{st.from} → {st.to}</strong>{" "}
                    <span className="mono-subtle">({st.link_type})</span>: {st.impact}
                  </li>
                ))}
              </ol>
            </div>
            <div className="cascade-card">
              <h3>Comparativa Horizonte de Reposición & Acción Preventiva</h3>
              <div className="horizon-bars">
                <div>
                  <span>Importar ({failureData.horizon_comparison.import_days}d):</span>{" "}
                  <strong className="text-danger">{fmtCop(failureData.horizon_comparison.import_loss_cop)}</strong>
                </div>
                <div>
                  <span>Fabricación Local Mamonal ({failureData.horizon_comparison.local_days}d):</span>{" "}
                  <strong>{fmtCop(failureData.horizon_comparison.local_loss_cop)}</strong>{" "}
                  <span className="mono-subtle">(Ahorra {fmtCop(failureData.horizon_comparison.savings_local_vs_import_cop)})</span>
                </div>
                <div>
                  <span>Traslado STO Interna ({failureData.horizon_comparison.sto_days}d):</span>{" "}
                  <strong style={{ color: "var(--ok-ink)" }}>{fmtCop(failureData.horizon_comparison.sto_loss_cop)}</strong>{" "}
                  <span className="mono-subtle">(Ahorra {fmtCop(failureData.horizon_comparison.savings_sto_vs_import_cop)})</span>
                </div>
              </div>
              <div className="impact-alert is-ok" style={{ marginTop: 10 }}>
                <strong>Recomendación Human-in-the-Loop:</strong> {failureData.recommended_action}
              </div>
              <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => void handleAuditDecision("FALLA_CASCADA", failureData.recommended_action)}
                >
                  Confirmar Plan Preventivo (Auditoría)
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Barra de Controles del Grafo */}
      <section className="panel graph-toolbar-panel" aria-label="Filtros del grafo">
        <div className="graph-toolbar">
          <select
            className="plant-select"
            value={procFilter}
            onChange={(e) => setProcFilter(e.target.value)}
            aria-label="Filtrar por proceso"
          >
            <option value="ALL">Todos los procesos (6 unidades)</option>
            {(graphData?.processes || []).map((p) => (
              <option key={p.process_id} value={p.process_id}>
                {p.tag} · {p.name}
              </option>
            ))}
          </select>

          <select
            className="plant-select"
            value={whFilter}
            onChange={(e) => setWhFilter(e.target.value)}
            aria-label="Filtrar por bodega"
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
            value={maxSkus}
            onChange={(e) => setMaxSkus(Number(e.target.value))}
            aria-label="Cantidad de SKUs visibles"
          >
            <option value={14}>Top 14 SKUs por IRC</option>
            <option value={22}>Top 22 SKUs por IRC</option>
            <option value={36}>Top 36 SKUs por IRC</option>
            <option value={50}>Top 50 SKUs por IRC</option>
          </select>

          <label className="graph-check">
            <input
              type="checkbox"
              checked={onlyCritical}
              onChange={(e) => setOnlyCritical(e.target.checked)}
            />
            <span>Solo IRC ≥ 65</span>
          </label>

          <label className="graph-check">
            <input
              type="checkbox"
              checked={onlyFrozen}
              onChange={(e) => setOnlyFrozen(e.target.checked)}
            />
            <span>Capital Congelado</span>
          </label>

          <label className="graph-check">
            <input
              type="checkbox"
              checked={collapseSkus}
              onChange={(e) => setCollapseSkus(e.target.checked)}
            />
            <span>Colapsar SKUs por categoría</span>
          </label>

          <div className="graph-zoom-group">
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            >
              -
            </button>
            <span className="mono-subtle">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
            >
              +
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              Centrar
            </button>
          </div>
        </div>
      </section>

      {/* Lienzo Principal + Inspector XAI */}
      <div className="graph-main-grid">
        <section className="panel graph-canvas-panel" aria-label="Lienzo interactivo del grafo multicapa">
          <div className="graph-legend">
            <span><i className="dot" style={{ background: "#EF4444" }} /> Falla / Crítico (85–100)</span>
            <span><i className="dot" style={{ background: "#F97316" }} /> En Pausa / Alto (65–84)</span>
            <span><i className="dot" style={{ background: "#EAB308" }} /> Degradado N+1 / Atención</span>
            <span><i className="dot" style={{ background: "#22C55E" }} /> Operativo / Normal</span>
            <span><i className="dot dot-halo" /> Capital Congelado (STO)</span>
          </div>

          <div
            className="graph-svg-wrap"
            onWheel={(e) => {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.1 : -0.1;
              setZoom((z) => Math.min(2.2, Math.max(0.55, +(z + delta).toFixed(2))));
            }}
            onMouseDown={(e) => {
              dragRef.current = { active: true, x: e.clientX - pan.x, y: e.clientY - pan.y };
            }}
            onMouseMove={(e) => {
              if (!dragRef.current.active) return;
              setPan({ x: e.clientX - dragRef.current.x, y: e.clientY - dragRef.current.y });
            }}
            onMouseUp={() => {
              dragRef.current.active = false;
            }}
            onMouseLeave={() => {
              dragRef.current.active = false;
            }}
          >
            {loading && !graphData ? (
              <p className="panel-meta" style={{ padding: 24 }}>Construyendo topología multicapa...</p>
            ) : (
              <svg viewBox="0 0 1220 660" className="graph-svg" role="img" aria-label="Grafo dirigido multicapa KRONOS">
                <defs>
                  <marker id="arrow-muted" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" opacity="0.55" />
                  </marker>
                  <marker id="arrow-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#EF4444" />
                  </marker>
                </defs>

                <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                  {/* Encabezados de las 5 Capas */}
                  {LAYER_ORDER.map((l) => (
                    <text
                      key={l.key}
                      x={l.x}
                      y={28}
                      textAnchor="middle"
                      className="graph-layer-title"
                    >
                      {l.label}
                    </text>
                  ))}

                  {/* Aristas */}
                  {layout.edges.map((e) => {
                    const mx = (e.sourceX + e.targetX) / 2;
                    const path = `M ${e.sourceX} ${e.sourceY} C ${mx} ${e.sourceY}, ${mx} ${e.targetY}, ${e.targetX} ${e.targetY}`;
                    const isLocal = e.type === "SUSTITUTO_LOCAL";
                    const isDup = e.type === "DUPLICADO_DE";
                    const isRedundant = e.type === "REDUNDANTE_N1";
                    return (
                      <path
                        key={e.id}
                        d={path}
                        fill="none"
                        stroke={
                          e.active
                            ? "#EF4444"
                            : isLocal
                            ? "#10B981"
                            : isDup
                            ? "#38BDF8"
                            : "var(--border-strong)"
                        }
                        strokeWidth={e.active ? 2.8 : isLocal ? 1.8 : 1.15}
                        strokeOpacity={e.active ? 0.95 : isLocal ? 0.8 : 0.45}
                        strokeDasharray={
                          e.active
                            ? "7 4"
                            : isRedundant || isLocal || isDup
                            ? "4 4"
                            : undefined
                        }
                        className={e.active ? "edge-flow-active" : undefined}
                        markerEnd={e.active ? "url(#arrow-hot)" : "url(#arrow-muted)"}
                      />
                    );
                  })}

                  {/* Nodos */}
                  {layout.nodes.map((n) => {
                    const overrideColor = failureData?.node_colors[n.id];
                    const fill = overrideColor || n.status_color;
                    const isSelected = n.id === selectedNodeId;
                    const isHot = n.irc_score >= 85 || failureData?.node_states[n.id] === "FALLA";
                    const radius =
                      n.layer === "PROCESO"
                        ? 22
                        : n.layer === "MAQUINA"
                        ? 17
                        : n.layer === "CATEGORIA"
                        ? 15
                        : 12;

                    return (
                      <g
                        key={n.id}
                        transform={`translate(${n.x}, ${n.y})`}
                        className={`graph-node ${isSelected ? "is-selected" : ""}`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setSelectedNodeId(n.id);
                        }}
                      >
                        {n.frozen_halo && (
                          <circle
                            r={radius + 6}
                            fill="none"
                            stroke="#38BDF8"
                            strokeWidth={2.4}
                            strokeDasharray="3 2"
                          />
                        )}
                        {isHot && (
                          <circle
                            r={radius + 5}
                            fill="none"
                            stroke="#EF4444"
                            strokeWidth={2}
                            className="node-pulse-ring"
                          />
                        )}
                        <circle
                          r={radius}
                          fill={fill}
                          stroke={isSelected ? "var(--ink-1)" : "#ffffff"}
                          strokeWidth={isSelected ? 3 : 1.8}
                        />
                        {n.layer === "SKU" || n.layer === "MAQUINA" ? (
                          <text
                            y={3.5}
                            textAnchor="middle"
                            fill="#ffffff"
                            fontSize={9}
                            fontWeight={700}
                          >
                            {Math.round(n.irc_score)}
                          </text>
                        ) : null}
                        <text
                          y={radius + 13}
                          textAnchor="middle"
                          className="graph-node-label"
                        >
                          {n.label.length > 22 ? `${n.label.slice(0, 20)}…` : n.label}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>
            )}
          </div>
        </section>

        {/* Inspector XAI del Nodo Seleccionado */}
        <aside className="panel graph-inspector-panel" aria-label="Inspector XAI del nodo">
          {!selectedNode ? (
            <p className="panel-meta">Haz clic en cualquier nodo del grafo para ver su ficha XAI y simular falla.</p>
          ) : (
            <div className="graph-inspector-body">
              <div className="graph-inspector-head">
                <div>
                  <span className="mono-tag">{selectedNode.layer} · {selectedNode.label}</span>
                  <h3>{selectedNode.title}</h3>
                </div>
                <span
                  className="status-badge"
                  style={{
                    background: failureData?.node_colors[selectedNode.id] || selectedNode.status_color,
                    color: "#ffffff",
                  }}
                >
                  {failureData?.node_states[selectedNode.id] || `IRC ${selectedNode.irc_score}`}
                </span>
              </div>

              {(selectedNode.layer === "SKU" || selectedNode.layer === "MAQUINA") && (
                <div className="graph-inspector-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={simBusy}
                    onClick={() => void handleSimulateFailure(selectedNode.id)}
                  >
                    {simBusy ? "Calculando cascada..." : "Simular Falla / Quiebre"}
                  </button>
                  {selectedNode.layer === "SKU" && onOpenFontumiForSku && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => onOpenFontumiForSku(selectedNode.label)}
                    >
                      Llamar Fontumi
                    </button>
                  )}
                </div>
              )}

              {selectedNode.layer === "SKU" && (() => {
                const d = selectedNode.details as {
                  material: Record<string, unknown>;
                  taxonomy: Record<string, unknown>;
                  metrics: {
                    irc_score: number;
                    irc_band: string;
                    rao_asimetria: number;
                    p_quiebre: number;
                    sim_lt_dias: number;
                    sim_rop: number;
                    sim_order_qty: number;
                    lucro_cesante_hora_cop: number;
                    es_capital_congelado: boolean;
                    capital_congelado_cop: number;
                    sto_sugerido: string;
                    can_local_sourcing: boolean;
                    local_supplier_name?: string;
                    local_lead_time_dias?: number;
                    xai_breakdown: Record<string, number>;
                    xai_verdict: string;
                  };
                };
                const mat = d.material;
                const tax = d.taxonomy;
                const met = d.metrics;
                return (
                  <>
                    <div className="xai-meta-grid">
                      <div>
                        <span>Stock / ROP Sim.</span>
                        <strong>{String(mat.stock_actual)} / {met.sim_rop} {String(mat.unidad_medida)}</strong>
                      </div>
                      <div>
                        <span>RAO Asimetría</span>
                        <strong>{met.rao_asimetria.toLocaleString("es-CO")}x</strong>
                      </div>
                      <div>
                        <span>Lucro Cesante</span>
                        <strong>{fmtCop(met.lucro_cesante_hora_cop)}/h</strong>
                      </div>
                      <div>
                        <span>Origen</span>
                        <strong>{tax.origen_abastecimiento === "NO_PROPIETARIO_LOCALIZABLE" ? "Localizable Mamonal" : "OEM Importado"}</strong>
                      </div>
                    </div>

                    <div className="xai-func-card">
                      <strong>{String(tax.categoria_funcional)}</strong>
                      <p><b>Función física:</b> {String(tax.funcion_fisica)}</p>
                      <p><b>Modo de falla:</b> {String(tax.modo_falla_principal)}</p>
                      <p><b>Importancia:</b> {String(tax.importancia_flujo)} · Transición: {String(tax.etiqueta_transicion_energetica)}</p>
                    </div>

                    <div className="xai-bars-card">
                      <span className="panel-meta">Explicabilidad XAI · Desglose IRC ({met.irc_score}/100)</span>
                      {[
                        { label: "Probabilidad Quiebre", val: met.xai_breakdown.prob_quiebre_pct },
                        { label: "Impacto Lucro Cesante", val: met.xai_breakdown.lucro_cesante_grafo_pct },
                        { label: "Lead Time P85", val: met.xai_breakdown.lead_time_p85_pct },
                        { label: "Asimetría Pieza Barata", val: met.xai_breakdown.asimetria_pieza_barata_pct },
                        { label: "Envejecimiento C5-M", val: met.xai_breakdown.envejecimiento_c5m_pct },
                      ].map((row) => (
                        <div key={row.label} className="xai-bar-row">
                          <div className="xai-bar-head">
                            <span>{row.label}</span>
                            <strong>{row.val}%</strong>
                          </div>
                          <div className="xai-bar-track">
                            <div className="xai-bar-fill" style={{ width: `${Math.min(100, row.val)}%` }} />
                          </div>
                        </div>
                      ))}
                      <div className="mono-subtle" style={{ marginTop: 6 }}>
                        Multiplicador Transición Energética: x{met.xai_breakdown.multiplicador_transicion}
                      </div>
                    </div>

                    <div className="impact-alert is-ok">
                      {met.xai_verdict}
                    </div>
                  </>
                );
              })()}

              {selectedNode.layer !== "SKU" && (
                <div className="xai-func-card">
                  <p>
                    <b>Estado operativo:</b> {failureData?.node_states[selectedNode.id] || "OPERATIVO"}
                  </p>
                  {selectedNode.costo_parada_hora_cop ? (
                    <p><b>Lucro cesante asociado:</b> {fmtCop(selectedNode.costo_parada_hora_cop)}/h</p>
                  ) : null}
                  {selectedNode.consumo_kw ? (
                    <p><b>Consumo nominal:</b> {selectedNode.consumo_kw} kW ($857 COP/kWh)</p>
                  ) : null}
                  {selectedNode.factor_transicion_energetica && selectedNode.factor_transicion_energetica > 1 ? (
                    <p><b>Factor Transición Energética:</b> x{selectedNode.factor_transicion_energetica}</p>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Simulador Interactivo What-If (< 50 ms) */}
      <section className="panel whatif-graph-panel" aria-label="Simulador de escenarios What-If">
        <div className="panel-header">
          <div>
            <h2>Simulador What-If & Mochila Presupuestal (Knapsack)</h2>
            <span className="panel-meta">
              Ajusta retrasos aduaneros, presupuesto mensual, corrosividad C5-M y nivel de servicio RAM
              {whatIfData ? ` · Recalculado en ${whatIfData.compute_ms} ms` : ""}
            </span>
          </div>
          {whatIfData && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() =>
                void handleAuditDecision(
                  "WHAT_IF",
                  `Aprobado escenario What-If (LT +${delayDays}d, C5-M ${corrosivity}, RAM ${Math.round(serviceTarget * 100)}%)`
                )
              }
            >
              Guardar Escenario (Human-in-the-Loop)
            </button>
          )}
        </div>

        <div className="whatif-sliders-grid">
          <div className="whatif-slider-card">
            <div className="whatif-slider-head">
              <label htmlFor="wi-delay">Retraso Proveedor / Aduana DIAN</label>
              <strong>+{delayDays} días</strong>
            </div>
            <input
              id="wi-delay"
              type="range"
              min={0}
              max={60}
              step={5}
              value={delayDays}
              onChange={(e) => setDelayDays(Number(e.target.value))}
            />
          </div>

          <div className="whatif-slider-card">
            <div className="whatif-slider-head">
              <label htmlFor="wi-budget">Presupuesto Mensual ($X COP)</label>
              <strong>{budgetUnlimited ? "Sin límite" : `$${budgetMillions}M COP`}</strong>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                id="wi-budget"
                type="range"
                min={200}
                max={5000}
                step={100}
                disabled={budgetUnlimited}
                value={budgetMillions}
                onChange={(e) => setBudgetMillions(Number(e.target.value))}
                style={{ flex: 1 }}
              />
              <label className="graph-check">
                <input
                  type="checkbox"
                  checked={budgetUnlimited}
                  onChange={(e) => setBudgetUnlimited(e.target.checked)}
                />
                <span>Libre</span>
              </label>
            </div>
          </div>

          <div className="whatif-slider-card">
            <div className="whatif-slider-head">
              <label htmlFor="wi-corr">Severidad Marina C5-M (EPA)</label>
              <strong>{corrosivity.toFixed(2)}</strong>
            </div>
            <input
              id="wi-corr"
              type="range"
              min={0.15}
              max={0.45}
              step={0.02}
              value={corrosivity}
              onChange={(e) => setCorrosivity(Number(e.target.value))}
            />
          </div>

          <div className="whatif-slider-card">
            <div className="whatif-slider-head">
              <label>Nivel de Servicio Objetivo (RAM)</label>
              <strong>{Math.round(serviceTarget * 100)}%</strong>
            </div>
            <div className="mode-switch">
              {[0.9, 0.95, 0.99].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  className={`mode-btn ${Math.abs(serviceTarget - lvl) < 0.01 ? "is-active" : ""}`}
                  onClick={() => setServiceTarget(lvl)}
                >
                  {Math.round(lvl * 100)}%
                </button>
              ))}
            </div>
          </div>
        </div>

        {whatIfData && (
          <>
            <div className="whatif-deltas-grid">
              <div className="whatif-delta-card">
                <span>SKUs Críticos (IRC ≥ 65)</span>
                <strong>{whatIfData.deltas.sim_critical_skus}</strong>
                <small>Base {whatIfData.deltas.base_critical_skus} ({whatIfData.deltas.delta_critical_skus >= 0 ? `+${whatIfData.deltas.delta_critical_skus}` : whatIfData.deltas.delta_critical_skus})</small>
              </div>
              <div className="whatif-delta-card">
                <span>Capital Requerido / Usado</span>
                <strong>{fmtCop(whatIfData.deltas.budget_used_cop)}</strong>
                <small>Total req: {fmtCop(whatIfData.deltas.sim_capital_cop)}</small>
              </div>
              <div className="whatif-delta-card">
                <span>Riesgo Lucro Cesante</span>
                <strong>{fmtCop(whatIfData.deltas.sim_risk_cop)}</strong>
                <small>Δ vs base: {fmtCop(whatIfData.deltas.delta_risk_cop)}</small>
              </div>
              <div className="whatif-delta-card">
                <span>Riesgo Residual Descubierto</span>
                <strong className={whatIfData.deltas.residual_uncovered_risk_cop > 0 ? "text-danger" : ""}>
                  {fmtCop(whatIfData.deltas.residual_uncovered_risk_cop)}
                </strong>
                <small>
                  {whatIfData.deltas.uncovered_processes.length > 0
                    ? `En riesgo: ${whatIfData.deltas.uncovered_processes.join(", ")}`
                    : `${whatIfData.deltas.sim_processes_at_risk} procesos sensibles`}
                </small>
              </div>
            </div>

            <div className="whatif-tabs-row">
              <button
                type="button"
                className={`mode-btn ${whatIfTab === "buy" ? "is-active" : ""}`}
                onClick={() => setWhatIfTab("buy")}
              >
                Priorizar Compra Ya ({whatIfData.prioritize_buy.length})
              </button>
              <button
                type="button"
                className={`mode-btn ${whatIfTab === "alt" ? "is-active" : ""}`}
                onClick={() => setWhatIfTab("alt")}
              >
                Resolver vía STO / Mamonal ({whatIfData.resolve_via_sto_or_local.length})
              </button>
              <button
                type="button"
                className={`mode-btn ${whatIfTab === "postpone" ? "is-active" : ""}`}
                onClick={() => setWhatIfTab("postpone")}
              >
                Postergar / Sacrificar ({whatIfData.postpone_items.length})
              </button>
            </div>

            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Material</th>
                    <th>IRC Sim.</th>
                    <th>Máquinas</th>
                    <th>Canal Recomendado</th>
                    <th>Cant.</th>
                    <th>Costo Neto</th>
                    <th>Riesgo Evitado</th>
                  </tr>
                </thead>
                <tbody>
                  {(whatIfTab === "buy"
                    ? whatIfData.prioritize_buy
                    : whatIfTab === "alt"
                    ? whatIfData.resolve_via_sto_or_local
                    : whatIfData.postpone_items
                  ).map((it) => (
                    <tr
                      key={it.material_id}
                      onClick={() => setSelectedNodeId(`SKU_${it.material_id}`)}
                      style={{ cursor: "pointer" }}
                    >
                      <td><span className="mono-tag">{it.material_id}</span></td>
                      <td>{it.nombre}</td>
                      <td><strong>{it.irc_sim}</strong></td>
                      <td className="mono-subtle">{it.machines.join(", ") || "—"}</td>
                      <td>
                        {it.channel === "LOCAL_MAMONAL"
                          ? `Mamonal (${it.local_supplier_name || "Local"})`
                          : it.channel === "STO_INTERBODEGA"
                          ? `STO (${it.sto_sugerido})`
                          : "Compra Directa"}
                      </td>
                      <td>{it.sim_order_qty}</td>
                      <td>{fmtCop(it.net_cost_cop)}</td>
                      <td>{fmtCop(it.avoided_risk_cop)}</td>
                    </tr>
                  ))}
                  {(whatIfTab === "buy"
                    ? whatIfData.prioritize_buy
                    : whatIfTab === "alt"
                    ? whatIfData.resolve_via_sto_or_local
                    : whatIfData.postpone_items
                  ).length === 0 && (
                    <tr>
                      <td colSpan={8} className="mono-subtle" style={{ textAlign: "center", padding: 16 }}>
                        No hay ítems en esta categoría bajo los parámetros actuales.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
