import { useState } from "react";
import type { MaterialStatus, MaterialSummary } from "../types";

interface SyntetosBoylanChartProps {
  materials: MaterialSummary[];
  selectedSku: string;
  onSelectSku: (sku: string) => void;
}

function statusColor(status: MaterialStatus): string {
  if (status === "critical") return "var(--danger-ink)";
  if (status === "warning") return "var(--warn-ink)";
  if (status === "overstock") return "var(--info-ink)";
  return "var(--ok-ink)";
}

export function SyntetosBoylanChart({
  materials,
  selectedSku,
  onSelectSku,
}: SyntetosBoylanChartProps) {
  const [hoveredSku, setHoveredSku] = useState<MaterialSummary | null>(null);

  const counts = {
    Regular: materials.filter((m) => m.pattern === "Regular").length,
    Errática: materials.filter((m) => m.pattern === "Errática").length,
    Intermitente: materials.filter((m) => m.pattern === "Intermitente").length,
    Esporádica: materials.filter((m) => m.pattern === "Esporádica").length,
    Obsoleta: materials.filter((m) => m.pattern === "Obsoleta" || m.pattern === "Sin Movimiento").length,
  };

  const w = 780;
  const h = 320;
  const padL = 56;
  const padR = 26;
  const padT = 22;
  const padB = 42;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxAdi = 12.5;
  const maxCv2 = 2.2;
  const xPos = (adi: number) => padL + (Math.min(maxAdi, Math.max(0.8, adi)) - 0.8) / (maxAdi - 0.8) * plotW;
  const yPos = (cv2: number) => padT + plotH - (Math.min(maxCv2, Math.max(0, cv2)) / maxCv2) * plotH;

  const cutX = xPos(1.32);
  const cutY = yPos(0.49);
  const activePreview = hoveredSku || materials.find((m) => m.material_id === selectedSku) || materials[0] || null;

  return (
    <section className="panel" style={{ padding: 20 }}>
      <div className="panel-header" style={{ padding: "0 0 14px", marginBottom: 16 }}>
        <div>
          <h2>Mapa Estratégico Syntetos-Boylan (ADI vs. CV²)</h2>
          <span className="panel-meta">
            Corte estándar petrolero ADI = 1.32 y CV² = 0.49. Haz clic en cualquier burbuja para inspeccionar su
            explicabilidad.
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 12 }}>
          <span className="status-badge badge-danger">● Crítico</span>
          <span className="status-badge badge-warn">● Preventivo</span>
          <span className="status-badge badge-info">● Sobrestock</span>
          <span className="status-badge badge-ok">● Óptimo</span>
        </div>
      </div>

      <div className="quadrant-cards-grid">
        <div className="quadrant-card">
          <span className="panel-meta">Regular (X)</span>
          <strong>{counts.Regular} SKUs</strong>
          <span className="mono-subtle">Holt Amortiguado</span>
        </div>
        <div className="quadrant-card">
          <span className="panel-meta">Errática (Y)</span>
          <strong>{counts.Errática} SKUs</strong>
          <span className="mono-subtle">Holt / SBA + Bin. Neg.</span>
        </div>
        <div className="quadrant-card">
          <span className="panel-meta">Intermitente (Z)</span>
          <strong>{counts.Intermitente} SKUs</strong>
          <span className="mono-subtle">SBA + Poisson Comp.</span>
        </div>
        <div className="quadrant-card">
          <span className="panel-meta">Esporádica / Lumpy (Z)</span>
          <strong>{counts.Esporádica} SKUs</strong>
          <span className="mono-subtle">SBA + Binomial Neg.</span>
        </div>
        <div className="quadrant-card">
          <span className="panel-meta">Obsoleta / Sin Mov.</span>
          <strong>{counts.Obsoleta} SKUs</strong>
          <span className="mono-subtle">TSB Decaimiento</span>
        </div>
      </div>

      <div className="scatter-svg-wrap">
        <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="310" role="img" aria-label="Mapa Syntetos Boylan">
          {/* Quadrant subtle labels */}
          <text x={padL + 8} y={padT + 14} fontSize="11" fill="var(--ink-3)" fontWeight="600">
            Errática (ADI &lt; 1.32, CV² ≥ 0.49)
          </text>
          <text x={cutX + 10} y={padT + 14} fontSize="11" fill="var(--danger-ink)" fontWeight="600">
            Esporádica / Lumpy (ADI ≥ 1.32, CV² ≥ 0.49)
          </text>
          <text x={padL + 8} y={padT + plotH - 8} fontSize="11" fill="var(--ok-ink)" fontWeight="600">
            Regular (Smooth)
          </text>
          <text x={cutX + 10} y={padT + plotH - 8} fontSize="11" fill="var(--warn-ink)" fontWeight="600">
            Intermitente (Ceros frecuentes)
          </text>

          {/* Axes */}
          <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="var(--chart-axis)" strokeWidth="1.2" />
          <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="var(--chart-axis)" strokeWidth="1.2" />

          {/* Threshold lines */}
          <line
            x1={cutX}
            y1={padT}
            x2={cutX}
            y2={padT + plotH}
            stroke="var(--chart-threshold)"
            strokeDasharray="6 4"
            strokeWidth="1.4"
          />
          <text x={cutX + 6} y={padT + 30} fontSize="10.5" fontFamily="JetBrains Mono, monospace" fill="var(--ink-1)">
            ADI = 1.32
          </text>

          <line
            x1={padL}
            y1={cutY}
            x2={w - padR}
            y2={cutY}
            stroke="var(--chart-threshold)"
            strokeDasharray="6 4"
            strokeWidth="1.4"
          />
          <text x={w - padR - 72} y={cutY - 6} fontSize="10.5" fontFamily="JetBrains Mono, monospace" fill="var(--ink-1)">
            CV² = 0.49
          </text>

          {/* Axis labels */}
          <text
            x={padL + plotW / 2}
            y={h - 10}
            textAnchor="middle"
            fontSize="11.5"
            fill="var(--ink-2)"
            fontWeight="600"
          >
            ADI (Intervalo promedio entre demandas en meses — Mayor = Más intermitente)
          </text>
          <text
            x={16}
            y={padT + plotH / 2}
            textAnchor="middle"
            fontSize="11.5"
            fill="var(--ink-2)"
            fontWeight="600"
            transform={`rotate(-90 16 ${padT + plotH / 2})`}
          >
            CV² (Volatilidad de tamaño)
          </text>

          {/* Bubbles */}
          {materials.map((m) => {
            const cx = xPos(m.adi);
            const cy = yPos(m.cv2);
            const r = Math.max(6, Math.min(14, 5 + Math.round(Math.log10(Math.max(100, m.costo_unitario)) * 1.1)));
            const isSel = m.material_id === selectedSku;
            return (
              <g
                key={m.material_id}
                style={{ cursor: "pointer" }}
                onMouseEnter={() => setHoveredSku(m)}
                onMouseLeave={() => setHoveredSku(null)}
                onClick={() => onSelectSku(m.material_id)}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSel ? r + 3 : r}
                  fill={statusColor(m.status)}
                  fillOpacity={0.85}
                  stroke={isSel ? "var(--ink-1)" : "var(--chart-bubble-stroke)"}
                  strokeWidth={isSel ? 2.5 : 1.5}
                />
                {isSel && (
                  <text
                    x={cx}
                    y={cy - r - 6}
                    textAnchor="middle"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                    fill="var(--ink-1)"
                  >
                    {m.material_id}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {activePreview && (
          <div className="chart-tooltip">
            <div>
              <span className="mono-tag">{activePreview.material_id}</span>{" "}
              <strong>{activePreview.nombre}</strong>
              <span className="part-cell-sub">
                Patrón: {activePreview.pattern} ({activePreview.matrix_label}) · Modelo: {activePreview.model_used}
              </span>
            </div>
            <div className="mono-subtle">
              ADI: {activePreview.adi.toFixed(2)} | CV²: {activePreview.cv2.toFixed(2)} | ROP: {activePreview.rop} uds
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
