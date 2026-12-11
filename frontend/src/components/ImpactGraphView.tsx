import { useEffect, useMemo, useRef, useState } from "react";
import { fetchOperationalGraph } from "../api";
import type { GraphNode, OperationalGraphResponse } from "../types";

interface ImpactGraphViewProps {
  warehouses: string[];
  warehouse: string;
  userDisplayName: string;
  onNotify: (msg: string) => void;
  onOpenFontumiForSku?: (sku: string) => void;
}

const LAYER_ORDER: Array<{ key: GraphNode["layer"]; label: string; x: number }> = [
  { key: "ABASTECIMIENTO", label: "Bodegas", x: 115 },
  { key: "CATEGORIA", label: "Categorías", x: 350 },
  { key: "SKU", label: "Repuestos", x: 605 },
  { key: "MAQUINA", label: "Máquinas", x: 865 },
  { key: "PROCESO", label: "Procesos", x: 1105 },
];

export function ImpactGraphView({
  warehouse,
  onNotify,
  onOpenFontumiForSku,
}: ImpactGraphViewProps) {
  const [graphData, setGraphData] = useState<OperationalGraphResponse | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchOperationalGraph({
      warehouse: warehouse || "ALL",
      process_filter: "ALL",
      max_skus: 18,
    })
      .then((gRes) => {
        if (cancelled) return;
        setGraphData(gRes);
        setSelectedNodeId((prev) => {
          if (prev && gRes.nodes.some((n) => n.id === prev)) return prev;
          const firstSku =
            gRes.nodes.find((n) => n.layer === "SKU") ||
            gRes.nodes.find((n) => n.layer === "MAQUINA");
          return firstSku?.id || "";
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
  }, [warehouse, onNotify]);

  const layout = useMemo(() => {
    if (!graphData) {
      return {
        nodes: [] as Array<GraphNode & { x: number; y: number }>,
        edges: [] as Array<{
          id: string;
          sourceX: number;
          sourceY: number;
          targetX: number;
          targetY: number;
        }>,
      };
    }

    const byLayer: Record<string, GraphNode[]> = {};
    for (const n of graphData.nodes) {
      (byLayer[n.layer] ||= []).push(n);
    }

    const posMap = new Map<string, { x: number; y: number }>();
    const positioned: Array<GraphNode & { x: number; y: number }> = [];
    const svgHeight = 640;

    for (const layerDef of LAYER_ORDER) {
      const list = byLayer[layerDef.key] || [];
      const count = list.length;
      const topPad = 70;
      const usableH = svgHeight - topPad - 36;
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
      });
    }

    return { nodes: positioned, edges: edgesOut };
  }, [graphData]);

  const selectedNode = useMemo(
    () => graphData?.nodes.find((n) => n.id === selectedNodeId) || null,
    [graphData, selectedNodeId]
  );

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Grafo de Impacto Operativo</h1>
          <p className="page-sub">
            Relación entre bodegas, categorías, repuestos, máquinas y procesos de planta. Haz clic en un nodo para ver su detalle.
          </p>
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

      <div className="graph-main-grid">
        <section className="panel graph-canvas-panel" aria-label="Lienzo del grafo operativo">
          <div className="graph-legend">
            <span><i className="dot" style={{ background: "#EF4444" }} /> Crítico</span>
            <span><i className="dot" style={{ background: "#F97316" }} /> Alerta</span>
            <span><i className="dot" style={{ background: "#EAB308" }} /> Preventivo</span>
            <span><i className="dot" style={{ background: "#22C55E" }} /> Operativo</span>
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
              <p className="panel-meta" style={{ padding: 24 }}>Cargando grafo...</p>
            ) : (
              <svg viewBox="0 0 1220 640" className="graph-svg" role="img" aria-label="Grafo operativo KRONOS">
                <defs>
                  <marker id="arrow-muted" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" opacity="0.55" />
                  </marker>
                </defs>

                <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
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

                  {layout.edges.map((e) => {
                    const mx = (e.sourceX + e.targetX) / 2;
                    const path = `M ${e.sourceX} ${e.sourceY} C ${mx} ${e.sourceY}, ${mx} ${e.targetY}, ${e.targetX} ${e.targetY}`;
                    return (
                      <path
                        key={e.id}
                        d={path}
                        fill="none"
                        stroke="var(--border-strong)"
                        strokeWidth={1.15}
                        strokeOpacity={0.5}
                        markerEnd="url(#arrow-muted)"
                      />
                    );
                  })}

                  {layout.nodes.map((n) => {
                    const isSelected = n.id === selectedNodeId;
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
                        <circle
                          r={radius}
                          fill={n.status_color}
                          stroke={isSelected ? "var(--ink-1)" : "#ffffff"}
                          strokeWidth={isSelected ? 3 : 1.8}
                        />
                        <text
                          y={radius + 14}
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

        <aside className="panel graph-inspector-panel" aria-label="Detalle del nodo">
          {!selectedNode ? (
            <p className="panel-meta">Haz clic en cualquier nodo del grafo para ver su información.</p>
          ) : (
            <div className="graph-inspector-body">
              <div className="graph-inspector-head">
                <div>
                  <span className="mono-tag">{selectedNode.layer} · {selectedNode.label}</span>
                  <h3>{selectedNode.title}</h3>
                </div>
              </div>

              {selectedNode.layer === "SKU" && (() => {
                const d = selectedNode.details as {
                  material: Record<string, unknown>;
                  taxonomy: Record<string, unknown>;
                  metrics: { sim_rop: number; sim_order_qty: number };
                };
                const mat = d.material;
                const tax = d.taxonomy;
                const met = d.metrics;
                return (
                  <>
                    <div className="xai-meta-grid">
                      <div>
                        <span>Stock / Mínimo ROP</span>
                        <strong>{String(mat.stock_actual)} / {met.sim_rop} {String(mat.unidad_medida)}</strong>
                      </div>
                      <div>
                        <span>Pedir sugerido</span>
                        <strong>{met.sim_order_qty} {String(mat.unidad_medida)}</strong>
                      </div>
                      <div>
                        <span>Bodega</span>
                        <strong>{String(mat.bodega)}</strong>
                      </div>
                      <div>
                        <span>Ubicación</span>
                        <strong>{String(mat.ubicacion)}</strong>
                      </div>
                    </div>

                    <div className="xai-func-card">
                      <strong>{String(tax.categoria_funcional)}</strong>
                      <p>{String(tax.funcion_fisica)}</p>
                      <p><b>Equipo / Área:</b> {String(mat.tag_equipo || mat.area_operativa || "Planta")}</p>
                    </div>

                    {onOpenFontumiForSku && (
                      <div className="graph-inspector-actions">
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => onOpenFontumiForSku(selectedNode.label)}
                        >
                          Llamar al Técnico (Fontumi)
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}

              {selectedNode.layer !== "SKU" && (
                <div className="xai-func-card">
                  <p><b>Elemento:</b> {selectedNode.title}</p>
                  <p><b>Capa:</b> {selectedNode.layer}</p>
                  {onOpenFontumiForSku && (
                    <div className="graph-inspector-actions" style={{ marginTop: 10 }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => onOpenFontumiForSku("")}
                      >
                        Abrir Llamada Fontumi
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
