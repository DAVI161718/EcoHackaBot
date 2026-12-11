import { formatMoney } from "../api";
import type { DashboardKPIs, MaterialSummary } from "../types";

interface BenchmarkViewProps {
  materials: MaterialSummary[];
  kpis: DashboardKPIs;
  onSelectSku: (sku: string) => void;
}

export function BenchmarkView({ materials, kpis, onSelectSku }: BenchmarkViewProps) {
  const currency = kpis.currency || "COP";
  const hiddenStockouts = materials.filter((m) => m.static_erp_vulnerability === "QUIEBRE_OCULTO");
  const overstockItems = materials.filter((m) => m.status === "overstock");
  const chartItems = (hiddenStockouts.length > 0 ? hiddenStockouts : materials.filter((m) => m.rop > m.static_erp_rop)).slice(0, 7);
  const maxBarVal = Math.max(1, ...chartItems.flatMap((m) => [m.static_erp_rop, m.rop, m.net_position]));

  return (
    <section className="panel" style={{ padding: 20 }}>
      <div className="panel-header" style={{ padding: "0 0 14px", marginBottom: 16 }}>
        <div>
          <h2>Benchmark Antes vs. Después: ERP Estático (SMA-3) vs. Motor KRONOS MRO</h2>
          <span className="panel-meta">
            Evidencia cuantitativa directa sobre el dataset activo: quiebres ocultos evitados, liberación de capital y
            reducción de error MAE.
          </span>
        </div>
      </div>

      <div className="benchmark-kpi-grid">
        <div className="benchmark-card is-danger">
          <span className="ledger-label">Quiebres Críticos «Invisibles» Evitados</span>
          <strong className="benchmark-num text-danger">
            {kpis.static_hidden_stockouts_count} SKUs Vitales/Esenciales
          </strong>
          <p className="panel-meta" style={{ margin: 0, color: "var(--ink-2)" }}>
            Repuestos intermitentes donde el promedio móvil tradicional calculaba un ROP inferior al riesgo real durante
            el Lead Time del proveedor.
          </p>
        </div>

        <div className="benchmark-card is-info">
          <span className="ledger-label">Capital Inmovilizado Detectado + Ahorro Bodega (22%)</span>
          <strong className="benchmark-num text-info">
            {formatMoney(kpis.immobilized_capital_cop, currency)} {currency}
          </strong>
          <p className="panel-meta" style={{ margin: 0, color: "var(--ink-2)" }}>
            En {overstockItems.length} SKUs con sobrestock (&gt;180 días) o decaimiento TSB, ahorrando{" "}
            <strong>
              {formatMoney(kpis.annual_holding_cost_saved, currency)} {currency}/año
            </strong>{" "}
            en almacenamiento.
          </p>
        </div>

        <div className="benchmark-card is-ok">
          <span className="ledger-label">Reducción de Error en Pronóstico (Backtest)</span>
          <strong className="benchmark-num text-ok">-{kpis.avg_mae_reduction_pct.toFixed(1)}% MAE</strong>
          <p className="panel-meta" style={{ margin: 0, color: "var(--ink-2)" }}>
            Menor error absoluto medio al combinar Holt amortiguado + SBA calibrado + TSB frente al promedio móvil
            simple (SMA-3).
          </p>
        </div>
      </div>

      <div className="benchmark-split">
        <div className="scatter-svg-wrap">
          <div className="block-title-row">
            <h3>ROP ERP Tradicional vs. ROP Motor MRO (Cuantil Discreto)</h3>
            <span className="mono-subtle">{chartItems.length} SKUs comparados</span>
          </div>
          {chartItems.length === 0 ? (
            <p className="panel-meta">No se detectan brechas significativas de ROP en la selección actual.</p>
          ) : (
            <svg viewBox="0 0 540 240" width="100%" height="240" role="img" aria-label="Comparativa ROP ERP vs MRO">
              {chartItems.map((m, idx) => {
                const groupW = 500 / Math.max(1, chartItems.length);
                const gx = 28 + idx * groupW;
                const barW = Math.min(20, groupW * 0.34);
                const erpH = Math.max(3, (m.static_erp_rop / maxBarVal) * 155);
                const mroH = Math.max(3, (m.rop / maxBarVal) * 155);
                const baseLine = 192;
                return (
                  <g key={m.material_id} style={{ cursor: "pointer" }} onClick={() => onSelectSku(m.material_id)}>
                    <rect x={gx + 4} y={baseLine - erpH} width={barW} height={erpH} rx="3" fill="var(--chart-erp)" />
                    <text x={gx + 4 + barW / 2} y={baseLine - erpH - 4} textAnchor="middle" fontSize="9.5" fill="var(--ink-2)">
                      {m.static_erp_rop}
                    </text>
                    <rect x={gx + 8 + barW} y={baseLine - mroH} width={barW} height={mroH} rx="3" fill="var(--danger-ink)" />
                    <text
                      x={gx + 8 + barW + barW / 2}
                      y={baseLine - mroH - 4}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="700"
                      fill="var(--danger-ink)"
                    >
                      {m.rop}
                    </text>
                    <text
                      x={gx + 6 + barW}
                      y={210}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                      fill="var(--ink-1)"
                    >
                      {m.material_id.slice(0, 10)}
                    </text>
                  </g>
                );
              })}
              <line x1="20" y1="192" x2="526" y2="192" stroke="var(--chart-axis)" strokeWidth="1" />
              <rect x="28" y="224" width="10" height="10" rx="2" fill="var(--chart-erp)" />
              <text x="44" y="233" fontSize="10.5" fill="var(--ink-2)">
                ROP ERP Tradicional (Subestimado)
              </text>
              <rect x="245" y="224" width="10" height="10" rx="2" fill="var(--danger-ink)" />
              <text x="261" y="233" fontSize="10.5" fill="var(--danger-ink)" fontWeight="600">
                ROP Motor IA MRO (Blindado)
              </text>
            </svg>
          )}
        </div>

        <div>
          <div className="block-title-row">
            <h3>Casos Críticos donde el ERP Tradicional Fallaría</h3>
            <span className="mono-subtle">{hiddenStockouts.length} detectados</span>
          </div>
          {hiddenStockouts.length === 0 ? (
            <div className="impact-alert is-ok">
              Todos los ítems críticos están alineados o ya fueron detectados bajo las reglas actuales.
            </div>
          ) : (
            <div className="hidden-cases-list">
              {hiddenStockouts.slice(0, 15).map((m) => (
                <button
                  key={m.material_id}
                  type="button"
                  className="hidden-case-btn"
                  onClick={() => onSelectSku(m.material_id)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12.5 }}>
                    <strong>
                      {m.material_id} · {m.nombre}
                    </strong>
                    <span className="mono-tag text-danger" style={{ whiteSpace: "nowrap" }}>
                      ROP ERP: {m.static_erp_rop} → MRO: {m.rop}
                    </span>
                  </div>
                  <p className="panel-meta" style={{ margin: "5px 0 0" }}>
                    {m.static_erp_note}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
