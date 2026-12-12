import { useEffect, useMemo, useRef, useState } from "react";
import {
  auditGraphDecision,
  fetchOperationalGraph,
  mergeMaterials,
  runGraphWhatIf,
} from "../api";
import type {
  GraphEdge,
  GraphNode,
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
type SimNodePhase = "idle" | "draining" | "depleted";

interface SimScenario {
  id: string;
  label: string;
  roots: string[];
  reachableNodes: Set<string>;
}

interface LiveSimState {
  scenarioIndex: number;
  scenarioTotal: number;
  scenarioLabel: string;
  roots: string[];
  reachableNodes: Set<string>;
  tick: number;
  running: boolean;
  finished: boolean;
  stocks: Record<string, number>;
  initialStocks: Record<string, number>;
  phases: Record<string, SimNodePhase>;
  activeEdges: Set<string>;
  drainingEdges: Set<string>;
}

function stepForStock(initialStock: number): number {
  if (initialStock <= 10) return 1;
  if (initialStock <= 20) return 2;
  return Math.max(2, Math.ceil(initialStock / 8));
}

function createInitialLiveSim(
  scenario: SimScenario,
  scenarioIndex: number,
  scenarioTotal: number,
  nodes: Array<GraphNode & { x: number; y: number }>,
  visOutAdj: Map<string, Array<{ edgeId: string; target: string }>>
): LiveSimState {
  const initialStocks: Record<string, number> = {};
  const stocks: Record<string, number> = {};
  const phases: Record<string, SimNodePhase> = {};

  for (const n of nodes) {
    initialStocks[n.id] = n.stock_actual;
    stocks[n.id] = n.stock_actual;
    phases[n.id] = "idle";
  }

  for (const rootId of scenario.roots) {
    if ((stocks[rootId] ?? 0) > 0) {
      phases[rootId] = "draining";
    } else {
      phases[rootId] = "depleted";
    }
  }

  const activeEdges = new Set<string>();
  const drainingEdges = new Set<string>();

  // Propagar de inmediato si alguna raíz ya arrancó en 0
  let changedZero = true;
  while (changedZero) {
    changedZero = false;
    for (const u of Object.keys(phases)) {
      if (phases[u] === "depleted") {
        for (const edge of visOutAdj.get(u) || []) {
          activeEdges.add(edge.edgeId);
          if (phases[edge.target] === "idle") {
            if ((stocks[edge.target] ?? 0) > 0) {
              phases[edge.target] = "draining";
            } else {
              phases[edge.target] = "depleted";
              changedZero = true;
            }
          }
        }
      }
    }
  }

  for (const u of Object.keys(phases)) {
    if (phases[u] === "draining") {
      for (const edge of visOutAdj.get(u) || []) {
        if (!activeEdges.has(edge.edgeId)) {
          drainingEdges.add(edge.edgeId);
        }
      }
    }
  }

  const hasDraining = Object.values(phases).some((p) => p === "draining");

  return {
    scenarioIndex,
    scenarioTotal,
    scenarioLabel: scenario.label,
    roots: scenario.roots,
    reachableNodes: scenario.reachableNodes,
    tick: 0,
    running: hasDraining,
    finished: !hasDraining,
    stocks,
    initialStocks,
    phases,
    activeEdges,
    drainingEdges,
  };
}

function advanceLiveSim(
  prev: LiveSimState,
  visOutAdj: Map<string, Array<{ edgeId: string; target: string }>>
): LiveSimState {
  if (!prev.running) return prev;

  const stocks: Record<string, number> = { ...prev.stocks };
  const phases: Record<string, SimNodePhase> = { ...prev.phases };

  // 1. Bajar stock de todos los nodos actualmente en fase "draining"
  for (const id of Object.keys(phases)) {
    if (phases[id] === "draining") {
      const dec = stepForStock(prev.initialStocks[id] ?? stocks[id] ?? 1);
      const nextVal = Math.max(0, (stocks[id] ?? 0) - dec);
      stocks[id] = nextVal;
      if (nextVal === 0) {
        phases[id] = "depleted";
      }
    }
  }

  // 2. Propagar cascada desde nodos en 0 ("depleted") hacia puentes y dependientes
  const activeEdges = new Set<string>();
  const drainingEdges = new Set<string>();

  let changedZero = true;
  while (changedZero) {
    changedZero = false;
    for (const u of Object.keys(phases)) {
      if (phases[u] === "depleted") {
        for (const edge of visOutAdj.get(u) || []) {
          activeEdges.add(edge.edgeId);
          if (phases[edge.target] === "idle") {
            if ((stocks[edge.target] ?? 0) > 0) {
              phases[edge.target] = "draining";
            } else {
              phases[edge.target] = "depleted";
              changedZero = true;
            }
          }
        }
      }
    }
  }

  for (const u of Object.keys(phases)) {
    if (phases[u] === "draining") {
      for (const edge of visOutAdj.get(u) || []) {
        if (!activeEdges.has(edge.edgeId)) {
          drainingEdges.add(edge.edgeId);
        }
      }
    }
  }

  const hasDraining = Object.values(phases).some((p) => p === "draining");

  return {
    ...prev,
    tick: prev.tick + 1,
    running: hasDraining,
    finished: !hasDraining,
    stocks,
    phases,
    activeEdges,
    drainingEdges,
  };
}

const DISMISSED_MDM_KEY = "kronos_mdm_dismissed_pairs";

const RELATION_OPTIONS = [
  { id: "MONTAJE_CONJUNTO", label: "Requiere para montaje" },
  { id: "COMPLEMENTO_MANTENIMIENTO", label: "Complemento mantenimiento" },
  { id: "EQUIPO_COMPARTIDO", label: "Mismo equipo / sistema" },
  { id: "SUSTITUTO_TECNICO", label: "Sustituto técnico" },
];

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

function buildEdgeGeometry(
  e: {
    source: string;
    target: string;
    sourceX: number;
    sourceY: number;
    targetX: number;
    targetY: number;
  },
  srcR: number,
  dstR: number,
  hasReverse: boolean,
  sameColRank: number
): { dPath: string; midX: number; midY: number } {
  const dx = e.targetX - e.sourceX;
  const dy = e.targetY - e.sourceY;

  if (Math.abs(dx) < 12) {
    // Aristas en la misma columna: arco lateral separado para evitar superposición vertical
    const dir =
      e.sourceX < 350 ? -1 : e.sourceX > 850 ? 1 : dy >= 0 ? 1 : -1;
    const bow = Math.min(210, 68 + Math.abs(dy) * 0.34 + sameColRank * 18);
    const sx = e.sourceX + dir * (srcR + 2);
    const tx = e.targetX + dir * (dstR + 5);
    const dPath = `M ${sx} ${e.sourceY} C ${sx + dir * bow} ${e.sourceY}, ${tx + dir * bow} ${e.targetY}, ${tx} ${e.targetY}`;
    const midX = sx + dir * bow * 0.76;
    const midY = (e.sourceY + e.targetY) / 2;
    return { dPath, midX, midY };
  }

  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const sx = e.sourceX + ux * (srcR + 2);
  const sy = e.sourceY + uy * (srcR + 2);
  const tx = e.targetX - ux * (dstR + 6);
  const ty = e.targetY - uy * (dstR + 6);
  const spanX = tx - sx;
  const curveOffset = hasReverse ? (e.source < e.target ? -28 : 28) : 0;
  const c1x = sx + spanX * 0.42;
  const c1y = sy + curveOffset;
  const c2x = tx - spanX * 0.42;
  const c2y = ty + curveOffset;
  const dPath = `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`;
  const midX = (sx + tx) / 2;
  const midY = (sy + ty) / 2 + curveOffset * 0.5 - 5;
  return { dPath, midX, midY };
}

export function ImpactGraphView({
  warehouses,
  warehouse,
  materials,
  userDisplayName,
  highlightSkus = [],
  onClearHighlightSkus,
  onNotify,
  onMaterialsMerged,
  onScenarioSaved,
}: ImpactGraphViewProps) {
  const [subTab, setSubTab] = useState<GraphSubTab>("map");

  // Filtros de Mapa de Correlaciones
  const [whFilter, setWhFilter] = useState<string>(warehouse || "ALL");
  const [focusSku, setFocusSku] = useState<string>(highlightSkus[0] || "");
  const [relationFilter, setRelationFilter] = useState<string>("ALL");
  const [maxSkus, setMaxSkus] = useState<number>(22);
  const [onlyCritical, setOnlyCritical] = useState<boolean>(false);

  // Parámetros del Simulador de Montaje (sin precios)
  const [mountQty, setMountQty] = useState<number>(1);
  const [delayDays, setDelayDays] = useState<number>(0);
  const [simListFilter, setSimListFilter] = useState<"blocked" | "ready" | "delayed">("blocked");

  // Datos
  const [graphData, setGraphData] = useState<OperationalGraphResponse | null>(null);
  const [whatIfData, setWhatIfData] = useState<GraphWhatIfResponse | null>(null);
  const [liveSim, setLiveSim] = useState<LiveSimState | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const userPickedNodeRef = useRef<boolean>(false);
  const [dismissedPairs, setDismissedPairs] = useState<string[]>(loadDismissedPairs);
  const [mergingKey, setMergingKey] = useState<string | null>(null);
  const [savingScenario, setSavingScenario] = useState<boolean>(false);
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
    if (highlightSkus.length > 0) {
      setFocusSku(highlightSkus[0]);
    }
  }, [highlightSkus]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      fetchOperationalGraph({
        warehouse: whFilter,
        focus_sku: focusSku,
        relation_type: relationFilter,
        only_critical: onlyCritical,
        delay_days: subTab === "whatif" ? delayDays : 0,
        max_skus: maxSkus,
      }),
      runGraphWhatIf({
        delay_days: delayDays,
        mount_qty: mountQty,
        focus_sku: focusSku,
        warehouse: whFilter,
        relation_type: relationFilter,
      }),
    ])
      .then(([gRes, wRes]) => {
        if (cancelled) return;
        setGraphData(gRes);
        setWhatIfData(wRes);
        setSelectedNodeId((prev) => {
          if (focusSku && gRes.nodes.some((n) => n.material_id === focusSku)) {
            return `SKU_${focusSku}`;
          }
          if (highlightSkus.length > 0) {
            const hlNode = gRes.nodes.find((n) => highlightSkus.includes(n.material_id));
            if (hlNode) return hlNode.id;
          }
          if (prev && gRes.nodes.some((n) => n.id === prev)) return prev;
          const anchor =
            gRes.nodes.find((n) => n.outgoing_count > 0 && n.missing_deps_count > 0) ||
            gRes.nodes.find((n) => n.outgoing_count > 0) ||
            gRes.nodes[0];
          return anchor?.id || "";
        });
      })
      .catch(() => {
        if (!cancelled) onNotify("No se pudo cargar el grafo de correlaciones.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    whFilter,
    focusSku,
    relationFilter,
    onlyCritical,
    maxSkus,
    subTab,
    delayDays,
    mountQty,
    reloadNonce,
    highlightSkus,
    onNotify,
  ]);

  const highlightSet = useMemo(() => new Set(highlightSkus), [highlightSkus]);

  const layout = useMemo(() => {
    if (!graphData || graphData.nodes.length === 0) {
      return {
        svgHeight: 540,
        columns: [] as Array<{ x: number; label: string }>,
        nodes: [] as Array<GraphNode & { x: number; y: number }>,
        edges: [] as Array<
          GraphEdge & {
            sourceX: number;
            sourceY: number;
            targetX: number;
            targetY: number;
          }
        >,
      };
    }

    const visibleNodes =
      highlightSet.size > 0 && !focusSku
        ? graphData.nodes.filter((n) => highlightSet.has(n.material_id))
        : graphData.nodes;

    const visibleIds = new Set(visibleNodes.map((n) => n.id));
    const visibleEdges = graphData.edges.filter(
      (e) => visibleIds.has(e.source) && visibleIds.has(e.target)
    );

    const colBuckets: Record<number, GraphNode[]> = { 0: [], 1: [], 2: [] };
    let columns: Array<{ x: number; label: string }>;

    if (focusSku) {
      const centerId = `SKU_${focusSku}`;
      const incomingIds = new Set(
        visibleEdges.filter((e) => e.target === centerId).map((e) => e.source)
      );
      const outgoingIds = new Set(
        visibleEdges.filter((e) => e.source === centerId).map((e) => e.target)
      );

      for (const n of visibleNodes) {
        if (n.id === centerId) {
          colBuckets[1].push(n);
        } else if (incomingIds.has(n.id) && !outgoingIds.has(n.id)) {
          colBuckets[0].push(n);
        } else {
          colBuckets[2].push(n);
        }
      }
      columns = [
        { x: 210, label: "Dependen de este material" },
        { x: 600, label: "Material seleccionado" },
        { x: 990, label: "Materiales requeridos / correlacionados" },
      ];
    } else {
      for (const n of visibleNodes) {
        if (n.outgoing_count > 0 && n.incoming_count === 0) {
          colBuckets[0].push(n);
        } else if (n.outgoing_count > 0 && n.incoming_count > 0) {
          colBuckets[1].push(n);
        } else {
          colBuckets[2].push(n);
        }
      }
      if (colBuckets[1].length === 0) {
        columns = [
          { x: 290, label: "Material principal / montaje" },
          { x: 910, label: "Materiales dependientes / repuestos" },
        ];
      } else {
        columns = [
          { x: 220, label: "Material principal / montaje" },
          { x: 610, label: "Nodos puente (ambas vías)" },
          { x: 990, label: "Materiales dependientes" },
        ];
      }
    }

    const activeCols = columns.length === 2 ? [0, 2] : [0, 1, 2];
    const maxCount = activeCols.reduce(
      (acc, k) => Math.max(acc, colBuckets[k]?.length || 0),
      1
    );
    const svgHeight = Math.max(540, maxCount * 62 + 110);
    const posMap = new Map<string, { x: number; y: number }>();
    const positioned: Array<GraphNode & { x: number; y: number }> = [];

    activeCols.forEach((bucketIdx, colOrderIdx) => {
      const list = colBuckets[bucketIdx] || [];
      const x = columns[colOrderIdx].x;
      const topPad = 78;
      const usableH = svgHeight - topPad - 52;
      const step = list.length > 1 ? usableH / (list.length - 1) : 0;
      list.forEach((n, idx) => {
        const y = list.length === 1 ? svgHeight / 2 : topPad + idx * step;
        positioned.push({ ...n, x, y });
        posMap.set(n.id, { x, y });
      });
    });

    const edgesOut = visibleEdges
      .map((e) => {
        const pSrc = posMap.get(e.source);
        const pDst = posMap.get(e.target);
        if (!pSrc || !pDst) return null;
        return {
          ...e,
          sourceX: pSrc.x,
          sourceY: pSrc.y,
          targetX: pDst.x,
          targetY: pDst.y,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return { svgHeight, columns, nodes: positioned, edges: edgesOut };
  }, [graphData, highlightSet, focusSku]);

  const selectedNode = useMemo(
    () => graphData?.nodes.find((n) => n.id === selectedNodeId) || null,
    [graphData, selectedNodeId]
  );

  const visOutAdj = useMemo(() => {
    const map = new Map<string, Array<{ edgeId: string; target: string }>>();
    for (const e of layout.edges) {
      const list = map.get(e.source) || [];
      list.push({ edgeId: e.id, target: e.target });
      map.set(e.source, list);
    }
    return map;
  }, [layout.edges]);

  const edgePairSet = useMemo(() => {
    const s = new Set<string>();
    for (const e of layout.edges) {
      s.add(`${e.source}->${e.target}`);
    }
    return s;
  }, [layout.edges]);

  const simScenarios = useMemo<SimScenario[]>(() => {
    if (layout.nodes.length === 0 || layout.edges.length === 0) return [];

    const collectDownstream = (roots: string[]): Set<string> => {
      const visited = new Set<string>(roots);
      const queue = [...roots];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        for (const edge of visOutAdj.get(curr) || []) {
          if (!visited.has(edge.target)) {
            visited.add(edge.target);
            queue.push(edge.target);
          }
        }
      }
      return visited;
    };

    const withOut = layout.nodes.filter((n) => (visOutAdj.get(n.id)?.length || 0) > 0);
    const col0 = withOut.filter((n) => n.outgoing_count > 0 && n.incoming_count === 0);
    const baseCandidates = col0.length >= 2 ? col0 : withOut;

    const ranked = [...baseCandidates].sort((a, b) => {
      const aCrit = a.status === "critical" || a.status === "warning" ? 1 : 0;
      const bCrit = b.status === "critical" || b.status === "warning" ? 1 : 0;
      if (aCrit !== bCrit) return bCrit - aCrit;
      const aPos = a.stock_actual > 0 ? 1 : 0;
      const bPos = b.stock_actual > 0 ? 1 : 0;
      if (aPos !== bPos) return bPos - aPos;
      const aReach = collectDownstream([a.id]).size;
      const bReach = collectDownstream([b.id]).size;
      if (aReach !== bReach) return bReach - aReach;
      return a.material_id.localeCompare(b.material_id);
    });

    if (ranked.length === 0) return [];

    const scenarios: SimScenario[] = [];
    const batchSize = ranked.length >= 6 ? 2 : Math.min(2, ranked.length);
    for (let i = 0; i < ranked.length; i += batchSize) {
      const slice = ranked.slice(i, i + batchSize);
      if (slice.length === 1 && scenarios.length > 0 && ranked.length > 1) {
        slice.push(ranked[0]);
      }
      const roots = slice.map((n) => n.id);
      const label = slice.map((n) => n.material_id).join(" + ");
      scenarios.push({
        id: `sc-${i}`,
        label,
        roots,
        reachableNodes: collectDownstream(roots),
      });
    }

    if (ranked.length >= 4) {
      const comboSlice = [ranked[0], ranked[2], ranked[Math.min(4, ranked.length - 1)]];
      const comboRoots = Array.from(new Set(comboSlice.map((n) => n.id)));
      const comboKey = comboRoots.slice().sort().join(",");
      const alreadyExists = scenarios.some(
        (s) => s.roots.slice().sort().join(",") === comboKey
      );
      if (!alreadyExists) {
        scenarios.push({
          id: "sc-combo",
          label: comboRoots.map((id) => id.replace(/^SKU_/, "")).join(" + "),
          roots: comboRoots,
          reachableNodes: collectDownstream(comboRoots),
        });
      }
    }

    return scenarios;
  }, [layout.nodes, layout.edges.length, visOutAdj]);

  useEffect(() => {
    setLiveSim(null);
    userPickedNodeRef.current = false;
  }, [whFilter, focusSku, relationFilter, onlyCritical, maxSkus, reloadNonce]);

  useEffect(() => {
    if (!liveSim?.running) return;
    const timer = window.setInterval(() => {
      setLiveSim((prev) => (prev && prev.running ? advanceLiveSim(prev, visOutAdj) : prev));
    }, 750);
    return () => window.clearInterval(timer);
  }, [liveSim?.running, visOutAdj]);

  const orderedEdges = useMemo(() => {
    if (!liveSim) return layout.edges;
    return [...layout.edges].sort((a, b) => {
      const score = (id: string) =>
        liveSim.activeEdges.has(id) ? 2 : liveSim.drainingEdges.has(id) ? 1 : 0;
      return score(a.id) - score(b.id);
    });
  }, [layout.edges, liveSim]);

  const materialMap = useMemo(() => {
    const map = new Map<string, MaterialSummary>();
    for (const m of materials) map.set(m.material_id, m);
    return map;
  }, [materials]);

  const handleTriggerSimulation = () => {
    if (simScenarios.length === 0) {
      onNotify("No hay nodos correlacionados visibles para simular.");
      return;
    }

    let nextIndex = liveSim ? (liveSim.scenarioIndex + 1) % simScenarios.length : 0;

    if (!liveSim && userPickedNodeRef.current && selectedNodeId) {
      const exactRootIdx = simScenarios.findIndex((s) => s.roots.includes(selectedNodeId));
      const reachIdx = simScenarios.findIndex((s) => s.reachableNodes.has(selectedNodeId));
      if (exactRootIdx >= 0) {
        nextIndex = exactRootIdx;
      } else if (reachIdx >= 0) {
        nextIndex = reachIdx;
      }
    }
    userPickedNodeRef.current = false;

    const scenario = simScenarios[nextIndex];
    const nextState = createInitialLiveSim(
      scenario,
      nextIndex,
      simScenarios.length,
      layout.nodes,
      visOutAdj
    );
    setLiveSim(nextState);
    if (scenario.roots[0]) {
      setSelectedNodeId(scenario.roots[0]);
    }
    onNotify(`Simulación ${nextIndex + 1}/${simScenarios.length}: ${scenario.label}`);
  };

  const handleSaveScenario = async () => {
    if (!whatIfData) return;
    setSavingScenario(true);
    try {
      const res = await auditGraphDecision({
        scenario_type: "WHAT_IF",
        params: {
          delay_days: delayDays,
          mount_qty: mountQty,
          focus_sku: focusSku || "ALL",
          warehouse: whFilter,
        },
        result_summary: {
          sim_critical_skus: whatIfData.deltas.sim_critical_skus,
          ready_kits_count: whatIfData.deltas.ready_kits_count,
          blocked_kits_count: whatIfData.deltas.blocked_kits_count,
          missing_units_total: whatIfData.deltas.missing_units_total,
        },
        responsible_user: userDisplayName,
        human_decision: `Simulación montaje ×${mountQty} (${whatIfData.deltas.ready_kits_count} listos, ${whatIfData.deltas.blocked_kits_count} bloqueados)`,
      });
      onNotify(`Escenario #${res.sim_id} guardado en Órdenes y Escenarios.`);
      onScenarioSaved?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo guardar el escenario.");
    } finally {
      setSavingScenario(false);
    }
  };

  const handleExportAssemblyList = () => {
    if (!whatIfData) return;
    const rows: string[] = [];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const headers = [
      "Kit_Material_Principal",
      "Nombre_Principal",
      "Cantidad_Montaje",
      "Material_Dependiente_SKU",
      "Material_Dependiente_Nombre",
      "Relacion",
      "Requerido_Uds",
      "Stock_Disponible",
      "Faltante_Uds",
      "Estado_Kit",
    ];
    for (const kit of [...whatIfData.blocked_kits, ...whatIfData.ready_kits]) {
      for (const dep of kit.dependencies) {
        rows.push(
          [
            kit.parent_sku,
            kit.parent_name,
            kit.mount_qty,
            dep.material_id,
            dep.nombre,
            dep.relation_label,
            dep.required_qty,
            dep.available_stock,
            dep.missing_qty,
            kit.kit_ready ? "LISTO" : "BLOQUEADO",
          ]
            .map(esc)
            .join(",")
        );
      }
    }
    const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kronos_correlacion_montaje_x${mountQty}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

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

  const simKitsList = useMemo(() => {
    if (!whatIfData) return [];
    if (simListFilter === "blocked") return whatIfData.blocked_kits;
    if (simListFilter === "ready") return whatIfData.ready_kits;
    return [];
  }, [whatIfData, simListFilter]);

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Grafo de Correlación de Materiales</h1>
          <p className="page-sub">
            Visualiza qué repuestos dependen entre sí para montaje y mantenimiento (ej. tubería → tornillos y juntas),
            simula faltantes por kit y depura duplicados.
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
            Mapa de Correlaciones
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "whatif"}
            className={`graph-subtab-btn ${subTab === "whatif" ? "is-active" : ""}`}
            onClick={() => setSubTab("whatif")}
          >
            Simulador de Montaje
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

      {/* ==================== MAPA DE CORRELACIONES ==================== */}
      {subTab === "map" && (
        <>
          <section className="panel graph-filter-bar">
            <div className="graph-summary-strip" aria-label="Resumen operativo del grafo">
              <span className="graph-stat-chip is-info">
                Correlaciones: <strong>{graphData?.summary.total_correlations ?? 0}</strong>
              </span>
              <span className="graph-stat-chip is-danger">
                Kits con faltantes: <strong>{graphData?.summary.incomplete_kits_count ?? 0}</strong>
              </span>
              <span className="graph-stat-chip">
                Materiales críticos: <strong>{graphData?.summary.critical_materials ?? 0}</strong> /{" "}
                {graphData?.summary.total_materials ?? 0}
              </span>
            </div>

            <div className="graph-filters-row">
              <select
                className="toolbar-select"
                aria-label="Centrar en material"
                value={focusSku}
                onChange={(e) => {
                  setFocusSku(e.target.value);
                  setLiveSim(null);
                }}
              >
                <option value="">Vista general de correlaciones</option>
                {(graphData?.material_options || []).map((m) => (
                  <option key={m.material_id} value={m.material_id}>
                    Centrar: {m.material_id} · {m.nombre}
                  </option>
                ))}
              </select>

              <select
                className="toolbar-select"
                aria-label="Filtrar por tipo de relación"
                value={relationFilter}
                onChange={(e) => setRelationFilter(e.target.value)}
              >
                <option value="ALL">Todas las relaciones</option>
                {RELATION_OPTIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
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

              {!focusSku && (
                <select
                  className="toolbar-select"
                  aria-label="Cantidad de materiales visibles"
                  value={maxSkus}
                  onChange={(e) => setMaxSkus(Number(e.target.value))}
                >
                  <option value={14}>14 materiales</option>
                  <option value={22}>22 materiales</option>
                  <option value={34}>34 materiales</option>
                </select>
              )}

              <label className="tg-check-row" style={{ margin: 0 }}>
                <input
                  type="checkbox"
                  checked={onlyCritical}
                  onChange={(e) => setOnlyCritical(e.target.checked)}
                />
                <span>Solo críticos / preventivos</span>
              </label>

              {focusSku && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => {
                    setFocusSku("");
                    setLiveSim(null);
                  }}
                >
                  Ver mapa completo
                </button>
              )}

              {highlightSkus.length > 0 && (
                <span className="filter-chip-active">
                  Filtro lote: {highlightSkus.length} SKUs
                  <button
                    type="button"
                    onClick={() => {
                      setFocusSku("");
                      onClearHighlightSkus?.();
                    }}
                    aria-label="Quitar filtro de lote"
                  >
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
                  setLiveSim(null);
                }}
              >
                Reiniciar
              </button>
            </div>
          </section>

          <div className="graph-split-70-30">
            <section className="panel graph-canvas-panel" aria-label="Grafo de correlación entre materiales">
              <div className="graph-legend">
                <span><i className="dot" style={{ background: "#22C55E" }} /> Óptimo</span>
                <span><i className="dot" style={{ background: "#F59E0B" }} /> Preventivo</span>
                <span><i className="dot" style={{ background: "#EF4444" }} /> Crítico / Faltante</span>
                <span><i className="dot" style={{ background: "#3B82F6" }} /> Sobrestock</span>
                <span style={{ marginLeft: "auto" }}>Clic para inspeccionar · Doble clic para centrar</span>
              </div>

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
                    Calculando correlaciones entre materiales...
                  </p>
                ) : layout.nodes.length === 0 ? (
                  <p className="panel-meta" style={{ padding: 24 }}>
                    No hay materiales o correlaciones para este filtro. Prueba cambiar la bodega o agregar una correlación desde el inspector.
                  </p>
                ) : (
                  <svg
                    viewBox={`0 0 1200 ${layout.svgHeight}`}
                    className="graph-svg"
                    role="img"
                    aria-label="Mapa de correlaciones entre materiales"
                  >
                    <defs>
                      <marker
                        id="corr-arrow"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--border-strong)" />
                      </marker>
                      <marker
                        id="corr-arrow-alert"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 10 5 L 0 9 z" fill="#EF4444" />
                      </marker>
                      <marker
                        id="corr-arrow-warn"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 10 5 L 0 9 z" fill="#F97316" />
                      </marker>
                    </defs>

                    <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                      {layout.columns.map((col) => (
                        <text
                          key={col.label}
                          x={col.x}
                          y={28}
                          textAnchor="middle"
                          className="graph-layer-title"
                        >
                          {col.label}
                        </text>
                      ))}

                      {(() => {
                        const hasActiveSim = Boolean(liveSim);
                        const nodeRadiusMap = new Map<string, number>();
                        for (const node of layout.nodes) {
                          const isCenterFocus = Boolean(focusSku && node.material_id === focusSku);
                          const isSelected = node.id === selectedNodeId;
                          nodeRadiusMap.set(node.id, isCenterFocus ? 22 : isSelected ? 17 : 14);
                        }
                        let sameColCount = 0;

                        return (
                          <>
                            {orderedEdges.map((e) => {
                              const srcR = nodeRadiusMap.get(e.source) ?? 14;
                              const dstR = nodeRadiusMap.get(e.target) ?? 14;
                              const hasReverse = edgePairSet.has(`${e.target}->${e.source}`);
                              const isSameCol = Math.abs(e.targetX - e.sourceX) < 12;
                              const rank = isSameCol ? sameColCount++ % 4 : 0;
                              const { dPath, midX, midY } = buildEdgeGeometry(
                                e,
                                srcR,
                                dstR,
                                hasReverse,
                                rank
                              );
                              const isSelectedEdge =
                                selectedNode &&
                                (e.source === selectedNode.id || e.target === selectedNode.id);
                              const isLiveActive = Boolean(liveSim?.activeEdges.has(e.id));
                              const isLiveDraining = Boolean(liveSim?.drainingEdges.has(e.id));
                              const edgeClass = hasActiveSim
                                ? isLiveActive
                                  ? "graph-edge is-failure-edge"
                                  : isLiveDraining
                                    ? "graph-edge is-draining-edge"
                                    : "graph-edge is-dimmed"
                                : e.target_has_shortage
                                  ? "graph-edge is-shortage-edge"
                                  : isSelectedEdge
                                    ? "graph-edge is-selected-edge"
                                    : "graph-edge";
                              const markerRef = hasActiveSim
                                ? isLiveActive
                                  ? "url(#corr-arrow-alert)"
                                  : isLiveDraining
                                    ? "url(#corr-arrow-warn)"
                                    : "url(#corr-arrow)"
                                : e.target_has_shortage
                                  ? "url(#corr-arrow-alert)"
                                  : "url(#corr-arrow)";

                              return (
                                <g key={e.id}>
                                  <path
                                    d={dPath}
                                    fill="none"
                                    markerEnd={markerRef}
                                    className={edgeClass}
                                  />
                                  {(focusSku || isSelectedEdge || isLiveActive || isLiveDraining) && (
                                    <text
                                      x={midX}
                                      y={midY}
                                      textAnchor="middle"
                                      className="graph-edge-label"
                                    >
                                      {e.label}
                                    </text>
                                  )}
                                </g>
                              );
                            })}

                            {layout.nodes.map((n) => {
                              const isSelected = n.id === selectedNodeId;
                              const radius = nodeRadiusMap.get(n.id) ?? 14;
                              const simPhase = liveSim?.phases[n.id];
                              const simStock = liveSim ? (liveSim.stocks[n.id] ?? n.stock_actual) : n.stock_actual;
                              const isReachable = liveSim ? liveSim.reachableNodes.has(n.id) : true;
                              const isDimmed = hasActiveSim && !isReachable;
                              const isDraining = hasActiveSim && simPhase === "draining";
                              const isDepleted = hasActiveSim && simPhase === "depleted";
                              const fillColor = isDepleted
                                ? "#EF4444"
                                : isDraining
                                  ? "#F97316"
                                  : n.status_color;
                              const shortName =
                                n.title.length > 28 ? `${n.title.slice(0, 26)}…` : n.title;

                              return (
                                <g
                                  key={n.id}
                                  transform={`translate(${n.x}, ${n.y})`}
                                  className={`graph-node ${isSelected ? "is-selected" : ""} ${
                                    isDimmed ? "is-dimmed" : ""
                                  }`.trim()}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    userPickedNodeRef.current = true;
                                    setSelectedNodeId(n.id);
                                    setLiveSim(null);
                                  }}
                                  onDoubleClick={(ev) => {
                                    ev.stopPropagation();
                                    setFocusSku(n.material_id);
                                    setLiveSim(null);
                                  }}
                                >
                                  {isDraining && (
                                    <circle
                                      r={radius + 6}
                                      fill="none"
                                      stroke="#F97316"
                                      strokeWidth={2.2}
                                      className="node-pulse-ring"
                                    />
                                  )}
                                  {isDepleted && (
                                    <circle
                                      r={radius + 6}
                                      fill="none"
                                      stroke="#EF4444"
                                      strokeWidth={2.5}
                                    />
                                  )}
                                  {!hasActiveSim && !n.kit_ready && n.outgoing_count > 0 && (
                                    <circle
                                      r={radius + 5}
                                      fill="none"
                                      stroke="#EF4444"
                                      strokeWidth={1.6}
                                      strokeDasharray="3 3"
                                    />
                                  )}
                                  <circle
                                    r={radius}
                                    fill={fillColor}
                                    stroke={isSelected ? "var(--ink-1)" : "#ffffff"}
                                    strokeWidth={isSelected ? 3.2 : 2}
                                  />
                                  <text y={4} textAnchor="middle" className="graph-node-stock">
                                    {simStock}
                                  </text>
                                  {(isDraining || (isDepleted && n.stock_actual > 0)) && (
                                    <text
                                      x={radius + 7}
                                      y={4}
                                      textAnchor="start"
                                      className={`graph-node-delta ${isDepleted ? "is-zero" : ""}`}
                                    >
                                      {isDraining ? `↓ ${n.stock_actual}→${simStock}` : "0"}
                                    </text>
                                  )}
                                  <text y={radius + 14} textAnchor="middle" className="graph-node-label">
                                    {n.label} · {shortName}
                                  </text>
                                </g>
                              );
                            })}
                          </>
                        );
                      })()}
                    </g>
                  </svg>
                )}
              </div>
            </section>

            <aside className="panel graph-inspector-panel" aria-label="Simulador de impacto">
              <div className="graph-inspector-body">
                {liveSim ? (
                  <div className="graph-inspector-head">
                    <div>
                      <span className="mono-tag">
                        Escenario {liveSim.scenarioIndex + 1} de {liveSim.scenarioTotal}
                      </span>
                      <h3>{liveSim.scenarioLabel}</h3>
                    </div>
                  </div>
                ) : selectedNode ? (
                  <div className="graph-inspector-head">
                    <div>
                      <span className="mono-tag">{selectedNode.label}</span>
                      <h3>{selectedNode.title}</h3>
                    </div>
                  </div>
                ) : (
                  <p className="panel-meta" style={{ margin: 0 }}>
                    Simulación de cascada entre materiales.
                  </p>
                )}

                <button
                  type="button"
                  className="btn-primary graph-sim-btn"
                  disabled={simScenarios.length === 0}
                  onClick={handleTriggerSimulation}
                >
                  {liveSim ? "Siguiente simulación" : "Simular impacto"}
                </button>

                {liveSim && (() => {
                  const rootsDepleted = liveSim.roots.filter(
                    (id) => liveSim.phases[id] === "depleted"
                  ).length;
                  const downImpacted = Array.from(liveSim.reachableNodes).filter(
                    (id) =>
                      !liveSim.roots.includes(id) &&
                      (liveSim.phases[id] === "draining" || liveSim.phases[id] === "depleted")
                  ).length;
                  return (
                    <div className="impact-alert is-danger graph-sim-live-box">
                      <strong>
                        {liveSim.running
                          ? `Paso ${liveSim.tick} · Simulando caída de stock`
                          : "Cascada completada"}
                      </strong>
                      <div className="panel-meta" style={{ marginTop: 4 }}>
                        Principales en 0: <b>{rootsDepleted}/{liveSim.roots.length}</b> ·
                        Puentes/dependientes afectados: <b>{downImpacted}</b> ·
                        Líneas activas: <b>{liveSim.activeEdges.size}</b>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        style={{ marginTop: 10 }}
                        onClick={() => setLiveSim(null)}
                      >
                        Reiniciar
                      </button>
                    </div>
                  );
                })()}
              </div>
            </aside>
          </div>
        </>
      )}

      {/* ==================== SIMULADOR DE MONTAJE (SIN PRECIOS) ==================== */}
      {subTab === "whatif" && (
        <>
          <section className="panel whatif-sticky-bar" aria-label="Parámetros de simulación operativa">
            <div className="whatif-controls-grid">
              <label className="whatif-slider-field">
                <span>Material / Kit foco</span>
                <select
                  className="toolbar-select"
                  value={focusSku}
                  onChange={(e) => setFocusSku(e.target.value)}
                >
                  <option value="">Todos los kits correlacionados</option>
                  {(graphData?.material_options || []).map((m) => (
                    <option key={m.material_id} value={m.material_id}>
                      {m.material_id} · {m.nombre}
                    </option>
                  ))}
                </select>
              </label>

              <label className="whatif-slider-field">
                <span>
                  Cantidad a montar / intervenir: <strong>{mountQty} uds</strong>
                </span>
                <input
                  type="range"
                  min={1}
                  max={20}
                  step={1}
                  value={mountQty}
                  onChange={(e) => setMountQty(Number(e.target.value))}
                />
              </label>

              <label className="whatif-slider-field">
                <span>
                  Retraso proveedor: <strong>+{delayDays} días</strong>
                </span>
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
                <span>Bodega</span>
                <select
                  className="toolbar-select"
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
              </label>
            </div>
          </section>

          <section className="kpi-grid-4" aria-label="Disponibilidad operativa de kits">
            <div className="kpi-card">
              <span className="kpi-label">Kits Evaluados</span>
              <strong className="kpi-value">{whatIfData?.deltas.total_kits_evaluated ?? 0}</strong>
              <span className="kpi-foot">Montaje simulado ×{mountQty}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Kits Listos (100% Stock)</span>
              <strong className="kpi-value" style={{ color: "var(--ok-ink)" }}>
                {whatIfData?.deltas.ready_kits_count ?? 0}
              </strong>
              <span className="kpi-foot">Todas sus piezas disponibles</span>
            </div>
            <div className="kpi-card kpi-danger">
              <span className="kpi-label">Kits Bloqueados</span>
              <strong className="kpi-value">{whatIfData?.deltas.blocked_kits_count ?? 0}</strong>
              <span className="kpi-foot">
                {whatIfData?.deltas.missing_units_total ?? 0} uds dependientes faltantes
              </span>
            </div>
            <div className="kpi-card kpi-warning">
              <span className="kpi-label">SKUs Críticos Proyectados</span>
              <strong className="kpi-value">{whatIfData?.deltas.sim_critical_skus ?? 0}</strong>
              <span className="kpi-foot">
                Lead time promedio: {whatIfData?.deltas.avg_lead_time_dias ?? 0} días
              </span>
            </div>
          </section>

          <section className="panel table-panel" aria-label="Detalle de kits y dependencias">
            <div className="panel-header">
              <div className="filter-pills">
                <button
                  type="button"
                  className={`pill ${simListFilter === "blocked" ? "is-active" : ""}`}
                  onClick={() => setSimListFilter("blocked")}
                >
                  Kits con faltantes ({whatIfData?.blocked_kits.length ?? 0})
                </button>
                <button
                  type="button"
                  className={`pill ${simListFilter === "ready" ? "is-active" : ""}`}
                  onClick={() => setSimListFilter("ready")}
                >
                  Kits listos ({whatIfData?.ready_kits.length ?? 0})
                </button>
                <button
                  type="button"
                  className={`pill ${simListFilter === "delayed" ? "is-active" : ""}`}
                  onClick={() => setSimListFilter("delayed")}
                >
                  SKUs bajo ROP ({whatIfData?.delayed_skus.length ?? 0})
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
                  onClick={handleExportAssemblyList}
                >
                  Exportar Lista de Montaje
                </button>
              </div>
            </div>

            <div className="table-scroll">
              {simListFilter === "delayed" ? (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>SKU / Material</th>
                      <th>Bodega</th>
                      <th>Stock / ROP Sim.</th>
                      <th>Pedir (uds)</th>
                      <th>Correlaciones</th>
                      <th>Montajes impactados</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(whatIfData?.delayed_skus || []).length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: "center", padding: 24, color: "var(--ink-3)" }}>
                          Ningún material queda bajo ROP con estos parámetros.
                        </td>
                      </tr>
                    ) : (
                      (whatIfData?.delayed_skus || []).map((item) => (
                        <tr key={item.material_id}>
                          <td className="td-card-title" data-label="SKU / Material">
                            <strong>{item.nombre}</strong>
                            <div><span className="mono-tag">{item.material_id}</span></div>
                          </td>
                          <td data-label="Bodega">{item.bodega}</td>
                          <td data-label="Stock / ROP">
                            <strong>{item.stock_actual}</strong> / {item.sim_rop} {item.unidad_medida}
                          </td>
                          <td data-label="Pedir"><strong>{item.sim_order_qty} {item.unidad_medida}</strong></td>
                          <td data-label="Correlaciones">{item.correlated_count} enlaces</td>
                          <td data-label="Impactados">
                            {item.affected_parents.length > 0 ? item.affected_parents.join(", ") : "Sin padres directos"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Material Principal (×{mountQty})</th>
                      <th>Bodega</th>
                      <th>Stock Principal</th>
                      <th>Materiales Correlacionados</th>
                      <th>Estado del Kit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {simKitsList.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: "center", padding: 24, color: "var(--ink-3)" }}>
                          No hay kits en esta categoría para los parámetros actuales.
                        </td>
                      </tr>
                    ) : (
                      simKitsList.map((kit) => (
                        <tr key={kit.parent_sku}>
                          <td className="td-card-title" data-label="Material Principal">
                            <strong>{kit.parent_name}</strong>
                            <div><span className="mono-tag">{kit.parent_sku}</span></div>
                          </td>
                          <td data-label="Bodega">{kit.bodega}</td>
                          <td data-label="Stock Principal">
                            <strong>{kit.parent_stock}</strong> / {kit.mount_qty} req.
                            {kit.parent_shortage > 0 && (
                              <div className="text-danger" style={{ fontSize: 12 }}>
                                Faltan {kit.parent_shortage} uds
                              </div>
                            )}
                          </td>
                          <td data-label="Dependencias">
                            <div className="kit-deps-chips">
                              {kit.dependencies.map((d) => (
                                <span
                                  key={d.material_id}
                                  className={`status-badge ${d.ready ? "badge-ok" : "badge-danger"}`}
                                >
                                  {d.material_id} ({d.nombre.slice(0, 22)}): {d.available_stock}/{d.required_qty}
                                  {d.missing_qty > 0 ? ` · Faltan ${d.missing_qty}` : " · OK"}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td data-label="Estado">
                            <span className={`status-badge ${kit.kit_ready ? "badge-ok" : "badge-danger"}`}>
                              {kit.kit_ready ? "Kit Completo" : `${kit.missing_dependencies_count} Faltante(s)`}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </>
      )}

      {/* ==================== DEPURACIÓN MDM (SIN PRECIOS) ==================== */}
      {subTab === "mdm" && (
        <>
          <section className="panel mdm-summary-banner">
            <div>
              <h2>Depuración Maestra MDM (Similitud Técnica)</h2>
              <p className="panel-meta">
                Detectados <strong>{visibleDuplicates.length}</strong> pares posiblemente duplicados para consolidar existencias en bodega.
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
                        Stock combinado: <strong>{combinedStock} uds</strong>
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
