import { useEffect, useMemo, useRef, useState } from "react";
import {
  auditGraphDecision,
  fetchOperationalGraph,
  mergeMaterials,
  runGraphWhatIf,
  simulateGraphFailure,
} from "../api";
import type {
  GraphFailureResponse,
  GraphNode,
  GraphTopSku,
  GraphWhatIfItem,
  GraphWhatIfResponse,
  MaterialSummary,
  OperationalGraphResponse,
} from "../types";

interface ImpactGraphViewProps {
  warehouses: string[];
  warehouse: string;
  materials: MaterialSummary[];
  userDisplayName: string;
  highlightSkus?: string[];
  onClearHighlightSkus?: () => void;
  onNotify: (msg: string) => void;
  onOpenFontumiForSku?: (sku: string) => void;
  onMaterialsMerged?: () => void;
  onScenarioSaved?: () => void;
}

type GraphSubTab = "map" | "whatif" | "mdm";

const LAYER_ORDER: Array<{ key: GraphNode["layer"]; label: string; x: number }> = [
  { key: "ABASTECIMIENTO", label: "Bodegas", x: 115 },
  { key: "CATEGORIA", label: "Categorías", x: 350 },
  { key: "SKU", label: "Repuestos (IRC)", x: 605 },
  { key: "MAQUINA", label: "Máquinas SAP PM", x: 865 },
  { key: "PROCESO", label: "Procesos", x: 1105 },
];

const DISMISSED_MDM_KEY = "kronos_mdm_dismissed_pairs";

function fmtCop(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B COP`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M COP`;
  return `${sign}$${Math.round(abs).toLocaleString("es-CO")} COP`;
}

function loadDismissedPairs(): string[] {
  try {
    const raw = localStorage.getItem(DISMISSED_MDM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function ImpactGraphView({
  warehouses,
  warehouse,
  materials,
  userDisplayName,
  highlightSkus = [],
  onClearHighlightSkus,
  onNotify,
  onOpenFontumiForSku,
  onMaterialsMerged,
  onScenarioSaved,
}: ImpactGraphViewProps) {
  const [subTab, setSubTab] = useState<GraphSubTab>("map");

  // Sub-tab 1 filters
  const [whFilter, setWhFilter] = useState<string>(warehouse || "ALL");
  const [procFilter, setProcFilter] = useState<string>("ALL");
  const [maxSkus, setMaxSkus] = useState<number>(18);
  const [onlyCriticalIrc, setOnlyCriticalIrc] = useState<boolean>(false);

  // Sub-tab 2 What-If parameters
  const [delayDays, setDelayDays] = useState<number>(0);
  const [budgetUnlimited, setBudgetUnlimited] = useState<boolean>(false);
  const [budgetMillions, setBudgetMillions] = useState<number>(800);
  const [corrosivity, setCorrosivity] = useState<number>(0.30);
  const [serviceTarget, setServiceTarget] = useState<number>(0.95);
  const [knapsackFilter, setKnapsackFilter] = useState<"buy" | "sto" | "postpone">("buy");

  // Data state
  const [graphData, setGraphData] = useState<OperationalGraphResponse | null>(null);
  const [whatIfData, setWhatIfData] = useState<GraphWhatIfResponse | null>(null);
  const [failureData, setFailureData] = useState<GraphFailureResponse | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [dismissedPairs, setDismissedPairs] = useState<string[]>(loadDismissedPairs);
  const [mergingKey, setMergingKey] = useState<string | null>(null);
  const [savingScenario, setSavingScenario] = useState<boolean>(false);
  const [simBusy, setSimBusy] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  // Zoom / Pan
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const budgetCap = budgetUnlimited ? null : budgetMillions * 1_000_000;
    Promise.all([
      fetchOperationalGraph({
        warehouse: whFilter,
        process_filter: procFilter,
        only_critical: onlyCriticalIrc,
        delay_days: subTab === "whatif" ? delayDays : 0,
        corrosivity_index: subTab === "whatif" ? corrosivity : undefined,
        service_level_target: subTab === "whatif" ? serviceTarget : 0.95,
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
          if (highlightSkus.length > 0) {
            const hlNode = gRes.nodes.find(
              (n) => n.layer === "SKU" && highlightSkus.includes(n.label)
            );
            if (hlNode) return hlNode.id;
          }
          if (prev && gRes.nodes.some((n) => n.id === prev)) return prev;
          const firstCrit =
            gRes.nodes.find((n) => n.layer === "SKU" && n.irc_score >= 65) ||
            gRes.nodes.find((n) => n.layer === "SKU") ||
            gRes.nodes.find((n) => n.layer === "MAQUINA");
          return firstCrit?.id || "";
        });
      })
      .catch(() => {
        if (!cancelled) onNotify("No se pudo cargar el grafo operativo.");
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
    onlyCriticalIrc,
    maxSkus,
    subTab,
    delayDays,
    budgetUnlimited,
    budgetMillions,
    corrosivity,
    serviceTarget,
    reloadNonce,
    highlightSkus,
    onNotify,
  ]);

  const highlightSet = useMemo(() => new Set(highlightSkus), [highlightSkus]);

  const layout = useMemo(() => {
    if (!graphData) {
      return {
        svgHeight: 620,
        nodes: [] as Array<GraphNode & { x: number; y: number }>,
        edges: [] as Array<{
          id: string;
          sourceX: number;
          sourceY: number;
          targetX: number;
          targetY: number;
          active: boolean;
        }>,
      };
    }

    const activeEdgeSet = new Set(failureData?.highlighted_edges || []);
    const byLayer: Record<string, GraphNode[]> = {};
    for (const n of graphData.nodes) {
      if (highlightSet.size > 0 && n.layer === "SKU" && !highlightSet.has(n.label)) {
        continue;
      }
      (byLayer[n.layer] ||= []).push(n);
    }

    const maxLayerCount = LAYER_ORDER.reduce(
      (maxC, l) => Math.max(maxC, (byLayer[l.key] || []).length),
      1
    );
    const svgHeight = Math.max(620, maxLayerCount * 44 + 100);
    const posMap = new Map<string, { x: number; y: number }>();
    const positioned: Array<GraphNode & { x: number; y: number }> = [];

    for (const layerDef of LAYER_ORDER) {
      const list = byLayer[layerDef.key] || [];
      const count = list.length;
      const topPad = 68;
      const usableH = svgHeight - topPad - 44;
      const step = count > 1 ? usableH / (count - 1) : 0;
      list.forEach((n, idx) => {
        const y = count === 1 ? svgHeight / 2 : topPad + idx * step;
        positioned.push({ ...n, x: layerDef.x, y });
        posMap.set(n.id, { x: layerDef.x, y });
      });
    }

    const edgesOut: Array<{
      id: string;
      sourceX: number;
      sourceY: number;
      targetX: number;
      targetY: number;
      active: boolean;
    }> = [];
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
        active: activeEdgeSet.has(e.id),
      });
    }

    return { svgHeight, nodes: positioned, edges: edgesOut };
  }, [graphData, failureData, highlightSet]);

  const selectedNode = useMemo(
    () => graphData?.nodes.find((n) => n.id === selectedNodeId) || null,
    [graphData, selectedNodeId]
  );

  const selectedTopSku: GraphTopSku | null = useMemo(() => {
    if (!selectedNode || selectedNode.layer !== "SKU" || !graphData) return null;
    return (
      graphData.top_skus.find((s) => s.material_id === selectedNode.label) || null
    );
  }, [selectedNode, graphData]);

  const materialMap = useMemo(() => {
    const map = new Map<string, MaterialSummary>();
    for (const m of materials) map.set(m.material_id, m);
    return map;
  }, [materials]);

  const handleSimulateFailure = async () => {
    if (!selectedNode) return;
    setSimBusy(true);
    try {
      const res = await simulateGraphFailure({
        node_id: selectedNode.id,
        delay_days: delayDays,
        corrosivity_index: corrosivity,
      });
      setFailureData(res);
      onNotify(
        `Falla simulada en ${res.origin_label}: ${res.processes_stopped_count} procesos impactados (${fmtCop(res.loss_per_hour_cop)}/h).`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo simular la falla.");
    } finally {
      setSimBusy(false);
    }
  };

  const handleSaveScenario = async () => {
    if (!whatIfData) return;
    setSavingScenario(true);
    try {
      const res = await auditGraphDecision({
        scenario_type: "WHAT_IF",
        params: {
          delay_days: delayDays,
          budget_cap_cop: budgetUnlimited ? null : budgetMillions * 1_000_000,
          corrosivity_index: corrosivity,
          service_level_target: serviceTarget,
          warehouse: whFilter,
          process_filter: procFilter,
        },
        result_summary: {
          sim_critical_skus: whatIfData.deltas.sim_critical_skus,
          budget_used_cop: whatIfData.deltas.budget_used_cop,
          sim_risk_cop: whatIfData.deltas.sim_risk_cop,
          residual_uncovered_risk_cop: whatIfData.deltas.residual_uncovered_risk_cop,
          prioritize_buy_count: whatIfData.prioritize_buy.length,
          sto_local_count: whatIfData.resolve_via_sto_or_local.length,
          postpone_count: whatIfData.postpone_items.length,
        },
        responsible_user: userDisplayName,
        human_decision: `Escenario Knapsack guardado (${whatIfData.prioritize_buy.length} compras prioritarias, ${whatIfData.resolve_via_sto_or_local.length} vía STO/Mamonal)`,
      });
      onNotify(`Escenario #${res.sim_id} guardado en Órdenes y Escenarios.`);
      onScenarioSaved?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo guardar el escenario.");
    } finally {
      setSavingScenario(false);
    }
  };

  const handleExportPurchasePlan = () => {
    if (!whatIfData) return;
    const rowsData: Array<{ bucket: string; item: GraphWhatIfItem }> = [
      ...whatIfData.prioritize_buy.map((item) => ({ bucket: "PRIORIZAR_COMPRA_YA", item })),
      ...whatIfData.resolve_via_sto_or_local.map((item) => ({ bucket: "STO_O_MAMONAL", item })),
      ...whatIfData.postpone_items.map((item) => ({ bucket: "POSTERGAR", item })),
    ];
    const headers = [
      "Decision_Knapsack",
      "SKU",
      "Material",
      "Bodega",
      "IRC_Simulado",
      "Cantidad_Sugerida",
      "Costo_Neto_COP",
      "Riesgo_Evitado_COP",
      "Ratio_Eficiencia",
      "Canal_Sugerido",
    ];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csvRows = rowsData.map(({ bucket, item }) =>
      [
        bucket,
        item.material_id,
        item.nombre,
        item.bodega,
        item.irc_sim,
        item.sim_order_qty,
        item.net_cost_cop,
        item.avoided_risk_cop,
        item.ratio_eficiencia,
        item.local_supplier_name || item.sto_sugerido || item.channel,
      ]
        .map(esc)
        .join(",")
    );
    const csv = "\uFEFF" + [headers.join(","), ...csvRows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kronos_plan_compra_whatif_${delayDays}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeKnapsackRows: GraphWhatIfItem[] = useMemo(() => {
    if (!whatIfData) return [];
    if (knapsackFilter === "buy") return whatIfData.prioritize_buy;
    if (knapsackFilter === "sto") return whatIfData.resolve_via_sto_or_local;
    return whatIfData.postpone_items;
  }, [whatIfData, knapsackFilter]);

  const visibleDuplicates = useMemo(() => {
    if (!graphData) return [];
    return graphData.duplicates.filter((d) => {
      const k = `${d.source_sku}::${d.target_sku}`;
      return !dismissedPairs.includes(k);
    });
  }, [graphData, dismissedPairs]);

  const handleDismissPair = (sourceSku: string, targetSku: string) => {
    const key = `${sourceSku}::${targetSku}`;
    const next = Array.from(new Set([...dismissedPairs, key]));
    setDismissedPairs(next);
    try {
      localStorage.setItem(DISMISSED_MDM_KEY, JSON.stringify(next));
    } catch {
      // ignore storage error
    }
    onNotify(`Coincidencia ${sourceSku} / ${targetSku} descartada.`);
  };

  const handleMergePair = async (keepSku: string, mergeSku: string) => {
    const key = `${keepSku}::${mergeSku}`;
    setMergingKey(key);
    try {
      const res = await mergeMaterials(keepSku, mergeSku);
      onNotify(res.detail);
      setReloadNonce((n) => n + 1);
      onMaterialsMerged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo fusionar los SKUs.");
    } finally {
      setMergingKey(null);
    }
  };

  const xaiBars = useMemo(() => {
    const bd =
      selectedTopSku?.xai_breakdown ||
      (selectedNode?.layer === "SKU"
        ? ((selectedNode.details as { metrics?: { xai_breakdown?: GraphTopSku["xai_breakdown"] } })
            .metrics?.xai_breakdown ?? null)
        : null);
    if (!bd) return [];
    return [
      { label: "Prob. Quiebre (30%)", value: bd.prob_quiebre_pct, tone: "is-critical" },
      { label: "Lead Time P85 (20%)", value: bd.lead_time_p85_pct, tone: "is-warning" },
      { label: "Lucro Cesante (25%)", value: bd.lucro_cesante_grafo_pct, tone: "is-critical" },
      { label: "Asimetría RAO (15%)", value: bd.asimetria_pieza_barata_pct, tone: "is-info" },
      { label: "Envejec. C5-M (10%)", value: bd.envejecimiento_c5m_pct, tone: "is-ok" },
    ];
  }, [selectedTopSku, selectedNode]);

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Grafo &amp; Simulador</h1>
          <p className="page-sub">
            Topología operativa XAI, optimización presupuestal Knapsack What-If y depuración maestra NLP.
          </p>
        </div>

        <div className="graph-subtabs" role="tablist" aria-label="Submódulos de Grafo">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "map"}
            className={`graph-subtab-btn ${subTab === "map" ? "is-active" : ""}`}
            onClick={() => setSubTab("map")}
          >
            Mapa Operativo
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "whatif"}
            className={`graph-subtab-btn ${subTab === "whatif" ? "is-active" : ""}`}
            onClick={() => setSubTab("whatif")}
          >
            Simulador What-If
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "mdm"}
            className={`graph-subtab-btn ${subTab === "mdm" ? "is-active" : ""}`}
            onClick={() => setSubTab("mdm")}
          >
            Depuración MDM ({visibleDuplicates.length})
          </button>
        </div>
      </div>

      {/* ==================== MAPA DE PROPAGACIÓN & XAI ==================== */}
      {subTab === "map" && (
        <>
          <section className="panel graph-filter-bar">
            <div className="graph-summary-strip" aria-label="Resumen de riesgo del grafo">
              <span className="graph-stat-chip is-danger">
                IRC ≥ 65: <strong>{graphData?.summary.critical_irc_skus ?? 0}</strong> / {graphData?.summary.evaluated_skus ?? 0}
              </span>
              <span className="graph-stat-chip is-info">
                Capital congelado: <strong>{fmtCop(graphData?.summary.frozen_capital_cop ?? 0)}</strong>
              </span>
            </div>

            <div className="graph-filters-row">
              <select
                className="toolbar-select"
                aria-label="Filtrar por proceso"
                value={procFilter}
                onChange={(e) => setProcFilter(e.target.value)}
              >
                <option value="ALL">Todos los procesos</option>
                {(graphData?.processes || []).map((p) => (
                  <option key={p.process_id} value={p.process_id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <select
                className="toolbar-select"
                aria-label="Filtrar por bodega"
                value={whFilter}
                onChange={(e) => setWhFilter(e.target.value)}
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
                aria-label="Cantidad de Top SKUs"
                value={maxSkus}
                onChange={(e) => setMaxSkus(Number(e.target.value))}
              >
                <option value={12}>Top 12 SKUs</option>
                <option value={18}>Top 18 SKUs</option>
                <option value={28}>Top 28 SKUs</option>
                <option value={40}>Top 40 SKUs</option>
              </select>

              <label className="tg-check-row" style={{ margin: 0 }}>
                <input
                  type="checkbox"
                  checked={onlyCriticalIrc}
                  onChange={(e) => setOnlyCriticalIrc(e.target.checked)}
                />
                <span>Solo IRC ≥ 65</span>
              </label>

              {highlightSkus.length > 0 && (
                <span className="filter-chip-active">
                  Filtro lote: {highlightSkus.length} SKUs
                  <button type="button" onClick={onClearHighlightSkus} aria-label="Quitar filtro de lote">
                    ×
                  </button>
                </span>
              )}
            </div>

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
                onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.15).toFixed(2)))}
              >
                +
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                  setFailureData(null);
                }}
              >
                Reiniciar
              </button>
            </div>
          </section>

          <div className="graph-split-70-30">
            <section className="panel graph-canvas-panel" aria-label="Grafo multicapa">
              <div
                className="graph-svg-viewport"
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
                  <p className="panel-meta" style={{ padding: 24 }}>
                    Calculando topología de impacto...
                  </p>
                ) : (
                  <svg viewBox={`0 0 1220 ${layout.svgHeight}`} className="graph-svg" role="img" aria-label="Mapa de propagación multicapa">
                    <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                      {LAYER_ORDER.map((l) => (
                        <text
                          key={l.key}
                          x={l.x}
                          y={26}
                          textAnchor="middle"
                          className="graph-layer-title"
                        >
                          {l.label}
                        </text>
                      ))}

                      {layout.edges.map((e) => (
                        <line
                          key={e.id}
                          x1={e.sourceX}
                          y1={e.sourceY}
                          x2={e.targetX}
                          y2={e.targetY}
                          className={`graph-edge ${e.active ? "is-failure-edge" : ""}`}
                        />
                      ))}

                      {layout.nodes.map((n) => {
                        const isSelected = n.id === selectedNodeId;
                        const failColor = failureData?.node_colors?.[n.id];
                        const fillColor = failColor || n.status_color;
                        const radius =
                          n.layer === "PROCESO"
                            ? 20
                            : n.layer === "MAQUINA"
                            ? 16
                            : n.layer === "CATEGORIA"
                            ? 14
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
                            <circle
                              r={radius}
                              fill={fillColor}
                              stroke={isSelected ? "var(--ink-1)" : "#ffffff"}
                              strokeWidth={isSelected ? 3.2 : 1.8}
                            />
                            <text y={radius + 14} textAnchor="middle" className="graph-node-label">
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

            <aside className="panel graph-inspector-panel" aria-label="Panel XAI del nodo">
              {layout.nodes.length > 0 && (
                <div className="graph-node-picker-row">
                  <label htmlFor="graph-node-select" className="panel-meta">
                    Nodo inspeccionado
                  </label>
                  <select
                    id="graph-node-select"
                    className="toolbar-select"
                    value={selectedNodeId}
                    onChange={(e) => setSelectedNodeId(e.target.value)}
                  >
                    {layout.nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        [{n.layer}] {n.label} — IRC {n.irc_score}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {!selectedNode ? (
                <p className="panel-meta">Haz clic en cualquier nodo del grafo para ver el desglose XAI.</p>
              ) : (
                <div className="graph-inspector-body">
                  <div className="graph-inspector-head">
                    <div>
                      <span className="mono-tag">{selectedNode.layer} · {selectedNode.label}</span>
                      <h3>{selectedNode.title}</h3>
                    </div>
                    <span className="irc-score-pill">IRC {selectedNode.irc_score}</span>
                  </div>

                  {selectedNode.layer === "SKU" && (() => {
                    const d = selectedNode.details as {
                      material: Record<string, unknown>;
                      metrics: { sim_rop: number; sim_order_qty: number; rao_asimetria: number; xai_verdict?: string };
                    };
                    return (
                      <>
                        <div className="xai-meta-grid">
                          <div>
                            <span>Stock / ROP</span>
                            <strong>{String(d.material.stock_actual)} / {d.metrics.sim_rop} {String(d.material.unidad_medida)}</strong>
                          </div>
                          <div>
                            <span>Asimetría RAO</span>
                            <strong>{Math.round(d.metrics.rao_asimetria || 0)}x</strong>
                          </div>
                          <div>
                            <span>Bodega</span>
                            <strong>{String(d.material.bodega)}</strong>
                          </div>
                          <div>
                            <span>Pedir sugerido</span>
                            <strong>{d.metrics.sim_order_qty} {String(d.material.unidad_medida)}</strong>
                          </div>
                        </div>

                        {xaiBars.length > 0 && (
                          <div className="xai-bars-card">
                            <strong>Desglose explicable del IRC</strong>
                            {xaiBars.map((bar) => (
                              <div key={bar.label} className="xai-bar-row">
                                <div className="xai-bar-labels">
                                  <span>{bar.label}</span>
                                  <strong>{bar.value}%</strong>
                                </div>
                                <div className="stock-progress-track">
                                  <div
                                    className={`stock-progress-fill ${bar.tone}`}
                                    style={{ width: `${Math.min(100, Math.max(4, bar.value))}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {failureData && (
                    <div className="impact-alert is-danger">
                      <strong>Falla en cascada ({failureData.origin_label}):</strong>{" "}
                      {failureData.processes_stopped_count} procesos en parada ·{" "}
                      <strong>{fmtCop(failureData.loss_per_hour_cop)}/h</strong> de lucro cesante.
                    </div>
                  )}

                  <div className="graph-inspector-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={simBusy}
                      onClick={() => void handleSimulateFailure()}
                    >
                      {simBusy ? "Simulando..." : "Simular Falla"}
                    </button>
                    {onOpenFontumiForSku && (
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() =>
                          onOpenFontumiForSku(
                            selectedNode.layer === "SKU" ? selectedNode.label : ""
                          )
                        }
                      >
                        Llamar Fontumi
                      </button>
                    )}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </>
      )}

      {/* ==================== SUB-PESTAÑA 2: SIMULADOR PRESUPUESTAL (WHAT-IF) ==================== */}
      {subTab === "whatif" && (
        <>
          <section className="panel whatif-sticky-bar" aria-label="Parámetros What-If">
            <div className="whatif-controls-grid">
              <label className="whatif-slider-field">
                <span>Retraso DIAN / Aduana: <strong>+{delayDays} días</strong></span>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={5}
                  value={delayDays}
                  onChange={(e) => setDelayDays(Number(e.target.value))}
                />
              </label>

              <label className="whatif-slider-field">
                <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>
                    Presupuesto Mensual:{" "}
                    <strong>{budgetUnlimited ? "Sin tope" : `${budgetMillions}M COP`}</strong>
                  </span>
                  <label style={{ fontWeight: 500, fontSize: 12, display: "flex", gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={budgetUnlimited}
                      onChange={(e) => setBudgetUnlimited(e.target.checked)}
                    />
                    Ilimitado
                  </label>
                </span>
                <input
                  type="range"
                  min={100}
                  max={3000}
                  step={50}
                  disabled={budgetUnlimited}
                  value={budgetMillions}
                  onChange={(e) => setBudgetMillions(Number(e.target.value))}
                />
              </label>

              <label className="whatif-slider-field">
                <span>Severidad C5-M: <strong>{corrosivity.toFixed(2)}</strong></span>
                <input
                  type="range"
                  min={0.15}
                  max={0.45}
                  step={0.05}
                  value={corrosivity}
                  onChange={(e) => setCorrosivity(Number(e.target.value))}
                />
              </label>

              <div className="whatif-slider-field">
                <span>Nivel de servicio RAM</span>
                <div className="seg-toggle">
                  {[
                    { label: "90%", val: 0.90 },
                    { label: "95%", val: 0.95 },
                    { label: "99%", val: 0.99 },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      className={Math.abs(serviceTarget - opt.val) < 0.01 ? "is-active" : ""}
                      onClick={() => setServiceTarget(opt.val)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="kpi-grid-4" aria-label="Impacto recalculado">
            <div className="kpi-card kpi-danger">
              <span className="kpi-label">SKUs Críticos</span>
              <strong className="kpi-value">{whatIfData?.deltas.sim_critical_skus ?? 0}</strong>
              <span className="kpi-foot">
                Base: {whatIfData?.deltas.base_critical_skus ?? 0} ({whatIfData && whatIfData.deltas.delta_critical_skus >= 0 ? `+${whatIfData.deltas.delta_critical_skus}` : whatIfData?.deltas.delta_critical_skus ?? 0})
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Capital Usado</span>
              <strong className="kpi-value">{fmtCop(whatIfData?.deltas.budget_used_cop ?? 0)}</strong>
              <span className="kpi-foot">
                Cap: {budgetUnlimited ? "Ilimitado" : `${budgetMillions}M COP`}
              </span>
            </div>
            <div className="kpi-card kpi-warning">
              <span className="kpi-label">Riesgo Lucro Cesante</span>
              <strong className="kpi-value">{fmtCop(whatIfData?.deltas.sim_risk_cop ?? 0)}</strong>
              <span className="kpi-foot">
                {whatIfData?.deltas.sim_processes_at_risk ?? 0} procesos expuestos
              </span>
            </div>
            <div className="kpi-card kpi-info">
              <span className="kpi-label">Riesgo Residual</span>
              <strong className="kpi-value">{fmtCop(whatIfData?.deltas.residual_uncovered_risk_cop ?? 0)}</strong>
              <span className="kpi-foot">No cubierto por tope presupuestal</span>
            </div>
          </section>

          <section className="panel table-panel" aria-label="Tabla Knapsack accionable">
            <div className="panel-header">
              <div className="filter-pills">
                <button
                  type="button"
                  className={`pill ${knapsackFilter === "buy" ? "is-active" : ""}`}
                  onClick={() => setKnapsackFilter("buy")}
                >
                  Priorizar Compra Ya ({whatIfData?.prioritize_buy.length ?? 0})
                </button>
                <button
                  type="button"
                  className={`pill ${knapsackFilter === "sto" ? "is-active" : ""}`}
                  onClick={() => setKnapsackFilter("sto")}
                >
                  Resolver vía STO / Mamonal ({whatIfData?.resolve_via_sto_or_local.length ?? 0})
                </button>
                <button
                  type="button"
                  className={`pill ${knapsackFilter === "postpone" ? "is-active" : ""}`}
                  onClick={() => setKnapsackFilter("postpone")}
                >
                  Postergar ({whatIfData?.postpone_items.length ?? 0})
                </button>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={!whatIfData || savingScenario}
                  onClick={() => void handleSaveScenario()}
                >
                  {savingScenario ? "Guardando..." : "Guardar Escenario"}
                </button>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  disabled={!whatIfData}
                  onClick={handleExportPurchasePlan}
                >
                  Exportar Plan de Compra
                </button>
              </div>
            </div>

            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>SKU / Material</th>
                    <th>Bodega</th>
                    <th>IRC Sim.</th>
                    <th>Cantidad</th>
                    <th>Costo Neto</th>
                    <th>Riesgo Evitado</th>
                    <th>Canal / Sugerencia</th>
                  </tr>
                </thead>
                <tbody>
                  {activeKnapsackRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", padding: 24, color: "var(--ink-3)" }}>
                        No hay ítems en esta categoría para los parámetros actuales.
                      </td>
                    </tr>
                  ) : (
                    activeKnapsackRows.map((item) => (
                      <tr key={item.material_id}>
                        <td className="td-card-title" data-label="SKU / Material">
                          <strong>{item.nombre}</strong>
                          <div><span className="mono-tag">{item.material_id}</span></div>
                        </td>
                        <td data-label="Bodega">{item.bodega}</td>
                        <td data-label="IRC Sim."><strong>{item.irc_sim}</strong></td>
                        <td data-label="Cantidad">{item.sim_order_qty} uds</td>
                        <td data-label="Costo Neto">{fmtCop(item.net_cost_cop)}</td>
                        <td data-label="Riesgo Evitado">{fmtCop(item.avoided_risk_cop)}</td>
                        <td data-label="Canal">{item.local_supplier_name || item.sto_sugerido || item.channel}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* ==================== SUB-PESTAÑA 3: DEPURACIÓN MDM (DUPLICADOS NLP) ==================== */}
      {subTab === "mdm" && (
        <>
          <section className="panel mdm-summary-banner">
            <div>
              <h2>Depuración Maestra MDM (Similitud NLP)</h2>
              <p className="panel-meta">
                Detectados <strong>{visibleDuplicates.length}</strong> pares duplicados activos · Ahorro potencial estimado:{" "}
                <strong>{fmtCop(visibleDuplicates.reduce((acc, d) => acc + d.ahorro_deduplicacion_cop, 0))}</strong>
              </p>
            </div>
            {dismissedPairs.length > 0 && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => {
                  setDismissedPairs([]);
                  try {
                    localStorage.removeItem(DISMISSED_MDM_KEY);
                  } catch {
                    // ignore
                  }
                }}
              >
                Restaurar descartados ({dismissedPairs.length})
              </button>
            )}
          </section>

          {visibleDuplicates.length === 0 ? (
            <section className="panel" style={{ padding: 28, textAlign: "center" }}>
              <p className="panel-meta" style={{ margin: 0 }}>
                No quedan pares duplicados pendientes de depuración.
              </p>
            </section>
          ) : (
            <div className="mdm-pairs-grid">
              {visibleDuplicates.map((dup) => {
                const matA = materialMap.get(dup.source_sku);
                const matB = materialMap.get(dup.target_sku);
                const combinedStock = (matA?.stock_actual || 0) + (matB?.stock_actual || 0);
                const pairKey = `${dup.source_sku}::${dup.target_sku}`;
                const simPct = Math.round(dup.score_similitud * 100);

                return (
                  <article key={pairKey} className="panel mdm-pair-card">
                    <div className="mdm-pair-head">
                      <span className="status-badge is-warning">Similitud {simPct}%</span>
                      <span className="mono-subtle">
                        Ahorro estimado: <strong>{fmtCop(dup.ahorro_deduplicacion_cop)}</strong>
                      </span>
                    </div>

                    <div className="mdm-compare-cols">
                      <div className="mdm-sku-box">
                        <span className="mono-tag">{dup.source_sku}</span>
                        <strong>{matA?.nombre || dup.source_sku}</strong>
                        <span className="panel-meta">
                          {matA?.bodega || "Bodega"} · Stock: <b>{matA?.stock_actual ?? "-"}</b> {matA?.unidad_medida || "uds"}
                        </span>
                      </div>
                      <div className="mdm-vs-divider">VS</div>
                      <div className="mdm-sku-box">
                        <span className="mono-tag">{dup.target_sku}</span>
                        <strong>{matB?.nombre || dup.target_sku}</strong>
                        <span className="panel-meta">
                          {matB?.bodega || "Bodega"} · Stock: <b>{matB?.stock_actual ?? "-"}</b> {matB?.unidad_medida || "uds"}
                        </span>
                      </div>
                    </div>

                    <div className="mdm-pair-meta">
                      <span>Criterio: {dup.criterio}</span>
                      <span>Stock combinado tras fusión: <strong>{combinedStock} uds</strong></span>
                    </div>

                    <div className="mdm-pair-actions">
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => handleDismissPair(dup.source_sku, dup.target_sku)}
                      >
                        Descartar coincidencia
                      </button>
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        disabled={mergingKey === pairKey}
                        onClick={() => void handleMergePair(dup.source_sku, dup.target_sku)}
                      >
                        {mergingKey === pairKey ? "Fusionando..." : `Fusionar en ${dup.source_sku}`}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </main>
  );
}
