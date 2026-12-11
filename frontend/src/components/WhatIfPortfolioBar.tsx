import { useState } from "react";
import { formatMoney } from "../api";
import type { WhatIfResponse } from "../types";

export interface PortfolioSimParams {
  delayDays: number;
  vitalServiceLevel: number;
  demandSurgePct: number;
  budgetCap: number | null;
}

export const DEFAULT_PORTFOLIO_PARAMS: PortfolioSimParams = {
  delayDays: 0,
  vitalServiceLevel: 0.99,
  demandSurgePct: 0,
  budgetCap: null,
};

interface WhatIfPortfolioBarProps {
  params: PortfolioSimParams;
  onChange: (next: PortfolioSimParams) => void;
  basePurchaseTotal: number;
  simResult: WhatIfResponse | null;
  currency: string;
  loading: boolean;
}

export function WhatIfPortfolioBar({
  params,
  onChange,
  basePurchaseTotal,
  simResult,
  currency,
  loading,
}: WhatIfPortfolioBarProps) {
  const [expanded, setExpanded] = useState<boolean>(() =>
    typeof window === "undefined" ? true : window.innerWidth > 768
  );
  const isModified =
    params.delayDays !== 0 ||
    Math.abs(params.vitalServiceLevel - 0.99) > 0.0005 ||
    params.demandSurgePct !== 0 ||
    params.budgetCap !== null;
  const showBody = expanded || isModified;

  const unconstrainedTotal = simResult?.simulated_purchase_cop ?? basePurchaseTotal;
  const maxSliderCap =
    currency === "USD"
      ? Math.max(50000, Math.ceil(unconstrainedTotal / 5000) * 5000)
      : Math.max(250_000_000, Math.ceil(unconstrainedTotal / 50_000_000) * 50_000_000);
  const minSliderCap = currency === "USD" ? 5000 : 25_000_000;
  const stepSliderCap = currency === "USD" ? 2500 : 10_000_000;

  const toggleBudgetCap = () => {
    if (params.budgetCap === null) {
      const base = Math.max(unconstrainedTotal, minSliderCap * 2);
      const suggested =
        currency === "USD"
          ? Math.max(15000, Math.round((base * 0.6) / 1000) * 1000)
          : Math.max(minSliderCap, Math.round((base * 0.6) / 10_000_000) * 10_000_000);
      onChange({ ...params, budgetCap: suggested });
    } else {
      onChange({ ...params, budgetCap: null });
    }
  };

  return (
    <section className="whatif-bar" aria-label="Simulador Global What-If y Knapsack MRO">
      <div className="whatif-bar-head">
        <div>
          <h2 style={{ fontSize: 15 }}>
            Simulador Prescriptivo Global «¿Qué pasaría si...?» + Optimizador Presupuestal Knapsack MRO
          </h2>
          <span className="panel-meta">
            Recalcula en vivo ROP, Stock de Seguridad, Fechas Límite y prioriza compras por Riesgo Evitado /{" "}
            {currency}
          </span>
        </div>

        <div className="whatif-head-right">
          <button
            type="button"
            className="pill whatif-toggle-btn"
            onClick={() => setExpanded((v) => !v)}
          >
            {showBody ? "Ocultar controles ▲" : "Abrir Simulador ▼"}
          </button>
        </div>
      </div>

      {showBody && (
        <>
          <div className="preset-row" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={`pill ${params.delayDays === 15 ? "is-active" : ""}`}
              onClick={() => onChange({ ...params, delayDays: 15 })}
            >
              Demo Pitch: Proveedor +15 días
            </button>
            <button
              type="button"
              className={`pill ${
                params.delayDays === 10 && params.demandSurgePct === 25 ? "is-active" : ""
              }`}
              onClick={() =>
                onChange({
                  ...params,
                  delayDays: 10,
                  vitalServiceLevel: 0.995,
                  demandSurgePct: 25,
                })
              }
            >
              Parada Mayor (CSL 99.5% · Demanda +25%)
            </button>
            {isModified && (
              <button
                type="button"
                className="btn-secondary"
                style={{ height: 32, fontSize: 12 }}
                onClick={() => onChange(DEFAULT_PORTFOLIO_PARAMS)}
              >
                Restaurar Base
              </button>
            )}
          </div>

          <div className="whatif-controls-grid">
        <div className="whatif-card">
          <div className="whatif-card-top">
            <span>Shock Lead Time Proveedor</span>
            <span className="whatif-val-pill">
              {params.delayDays > 0 ? `+${params.delayDays}` : params.delayDays} días
            </span>
          </div>
          <input
            type="range"
            className="ecopetrol-slider"
            min={-10}
            max={45}
            step={5}
            value={params.delayDays}
            onChange={(e) => onChange({ ...params, delayDays: Number(e.target.value) })}
          />
          <div className="whatif-scale-labels">
            <span>-10d (mejora)</span>
            <span>0d</span>
            <span>+45d (crisis)</span>
          </div>
        </div>

        <div className="whatif-card">
          <div className="whatif-card-top">
            <span>Meta Servicio Críticos (Vital)</span>
            <span className="whatif-val-pill">{(params.vitalServiceLevel * 100).toFixed(1)}%</span>
          </div>
          <input
            type="range"
            className="ecopetrol-slider"
            min={0.95}
            max={0.998}
            step={0.005}
            value={params.vitalServiceLevel}
            onChange={(e) => onChange({ ...params, vitalServiceLevel: Number(e.target.value) })}
          />
          <div className="whatif-scale-labels">
            <span>95.0%</span>
            <span>99.0%</span>
            <span>99.8%</span>
          </div>
        </div>

        <div className="whatif-card">
          <div className="whatif-card-top">
            <span>Intensidad Consumo Planta</span>
            <span className="whatif-val-pill">
              {params.demandSurgePct > 0 ? `+${params.demandSurgePct}%` : `${params.demandSurgePct}%`}
            </span>
          </div>
          <input
            type="range"
            className="ecopetrol-slider"
            min={-20}
            max={50}
            step={5}
            value={params.demandSurgePct}
            onChange={(e) => onChange({ ...params, demandSurgePct: Number(e.target.value) })}
          />
          <div className="whatif-scale-labels">
            <span>-20%</span>
            <span>0% (base)</span>
            <span>+50% (parada)</span>
          </div>
        </div>

        <div className={`whatif-card ${params.budgetCap !== null ? "is-budget-active" : ""}`}>
          <div className="whatif-card-top">
            <span>Tope Presupuestal OC (Knapsack)</span>
            <button
              type="button"
              className="pill is-active"
              style={{ padding: "3px 9px", fontSize: 11 }}
              onClick={toggleBudgetCap}
            >
              {params.budgetCap !== null
                ? `${formatMoney(params.budgetCap, currency)} ${currency}`
                : "Sin Límite"}
            </button>
          </div>
          {params.budgetCap !== null ? (
            <>
              <input
                type="range"
                className="ecopetrol-slider"
                min={minSliderCap}
                max={maxSliderCap}
                step={stepSliderCap}
                value={Math.min(maxSliderCap, Math.max(minSliderCap, params.budgetCap))}
                onChange={(e) => onChange({ ...params, budgetCap: Number(e.target.value) })}
              />
              <div className="whatif-scale-labels">
                <span>{formatMoney(minSliderCap, currency)}</span>
                <span>Prioriza Riesgo / {currency}</span>
                <span>{formatMoney(maxSliderCap, currency)}</span>
              </div>
            </>
          ) : (
            <span className="panel-meta" style={{ marginTop: 4 }}>
              Activa para optimizar qué comprar primero si Finanzas limita la caja semanal.
            </span>
          )}
        </div>
      </div>

      {isModified && simResult && (
        <div className="whatif-summary-strip">
          <div>
            <strong>Escenario activo{loading ? " (calculando...)" : ""}:</strong>{" "}
            {simResult.simulated_critical_count} SKUs críticos (base: {simResult.base_critical_count}) · OC
            aprobada:{" "}
            <strong>
              {formatMoney(simResult.approved_purchase_cop, currency)} {currency}
            </strong>{" "}
            {params.budgetCap !== null && (
              <>
                de {formatMoney(simResult.simulated_purchase_cop, currency)} sin tope (
                <strong>{simResult.budget_cut_count} ítems ajustados por Knapsack</strong>)
              </>
            )}
          </div>
          <span className="mono-subtle">
            Riesgo de parada evitado: {formatMoney(simResult.total_downtime_risk_avoided, currency)} {currency}
          </span>
        </div>
      )}
        </>
      )}
    </section>
  );
}
