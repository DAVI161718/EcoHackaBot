"""Pruebas unitarias para el motor de pronóstico ADI/CV² y modelos intermitentes."""
from __future__ import annotations

import math

from app.services.forecasting import (
    classify_demand_pattern,
    forecast_croston_sba,
    forecast_holt_winters,
    forecast_sma,
    forecast_tsb,
    run_forecast_and_backtest,
)


def test_classify_four_quadrants():
    regular = [4, 5, 4, 5, 6, 4, 5, 4, 5, 5, 4, 5]
    erratic = [1, 12, 2, 18, 1, 15, 3, 20, 1, 14, 2, 16]
    intermittent = [2, 0, 0, 2, 0, 0, 2, 0, 0, 2, 0, 0]
    lumpy = [1, 0, 0, 14, 0, 0, 0, 2, 0, 0, 18, 0]

    p_reg, adi_reg, cv2_reg = classify_demand_pattern(regular)
    p_err, adi_err, cv2_err = classify_demand_pattern(erratic)
    p_int, adi_int, cv2_int = classify_demand_pattern(intermittent)
    p_lum, adi_lum, cv2_lum = classify_demand_pattern(lumpy)

    assert p_reg == "Regular" and adi_reg < 1.32 and cv2_reg < 0.49
    assert p_err == "Errática" and adi_err < 1.32 and cv2_err >= 0.49
    assert p_int == "Intermitente" and adi_int >= 1.32 and cv2_int < 0.49
    assert p_lum == "Esporádica" and adi_lum >= 1.32 and cv2_lum >= 0.49


def test_zero_demand_and_single_spike():
    zeros = [0, 0, 0, 0, 0, 0]
    p_z, adi_z, cv2_z = classify_demand_pattern(zeros)
    assert p_z == "Sin Movimiento"
    assert adi_z == 999.0
    assert cv2_z == 0.0

    res_z = run_forecast_and_backtest(zeros)
    assert res_z.forecast == [0.0] * 6
    assert res_z.daily_demand == 0.0

    single = [0, 0, 0, 3, 0, 0, 0, 0]
    p_s, adi_s, _ = classify_demand_pattern(single)
    assert p_s == "Esporádica"
    assert adi_s == 8.0
    res_s = run_forecast_and_backtest(single)
    assert all(math.isfinite(x) and x >= 0 for x in res_s.forecast)


def test_short_series_and_models_no_nan():
    short = [2, 0, 3]
    res = run_forecast_and_backtest(short, horizon=4)
    assert len(res.forecast) == 4
    assert all(math.isfinite(x) and x >= 0 for x in res.forecast)

    sba = forecast_croston_sba([2, 0, 0, 3, 0, 0, 2, 0, 2, 0], horizon=6)
    tsb = forecast_tsb([2, 0, 0, 3, 0, 0, 0, 0, 0, 0], horizon=6)
    hw = forecast_holt_winters(list(range(1, 25)), horizon=6)
    sma = forecast_sma([2, 4, 6], horizon=3)

    assert len(sba) == 6 and sba[0] > 0
    assert len(tsb) == 6 and tsb[0] >= 0
    assert len(hw) == 6 and all(math.isfinite(x) and x >= 0 for x in hw)
    assert sma == [4.0, 4.0, 4.0]


def test_tsb_decays_on_trailing_zeros_for_obsolescence():
    active = [3, 0, 3, 0, 3, 0, 3, 3, 3, 3]
    obsolete = [3, 3, 3, 3, 0, 0, 0, 0, 0, 0]
    assert forecast_tsb(obsolete, horizon=1)[0] < forecast_tsb(active, horizon=1)[0]


def test_backtest_metrics_consistent():
    series = [2, 0, 1, 0, 2, 0, 2, 1, 0, 2, 0, 1, 2, 0, 1, 0]
    res = run_forecast_and_backtest(series)
    assert res.model_used == "Croston-SBA"
    assert 0.0 <= res.accuracy_pct <= 99.5
    assert 0.0 <= res.sma_accuracy_pct <= 99.5
    assert res.backtest_mae >= 0.0
    assert res.sma_mae >= 0.0


def test_xyz_classification_obsolete_and_calibrated_fields():
    from app.services.forecasting import classify_demand_pattern_detailed

    reg = classify_demand_pattern_detailed([4, 5, 4, 5, 6, 4, 5, 4, 5, 5, 4, 5])
    err = classify_demand_pattern_detailed([1, 12, 2, 18, 1, 15, 3, 20, 1, 14, 2, 16])
    obs = classify_demand_pattern_detailed([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])

    assert reg["xyz_class"] == "X"
    assert err["xyz_class"] == "Y"
    assert obs["pattern"] == "Obsoleta"
    assert obs["xyz_class"] == "Z"

    fc_obs = run_forecast_and_backtest([1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    assert fc_obs.model_used == "TSB"
    assert fc_obs.trailing_zero_months == 10
    assert fc_obs.demand_30d >= fc_obs.forecast[-1]

    fc_reg = run_forecast_and_backtest([10, 12, 11, 13, 12, 14, 11, 13, 15, 12, 14, 15])
    assert fc_reg.xyz_class == "X"
    assert fc_reg.smoothing_alpha in (0.25, 0.38, 0.5)
    assert fc_reg.demand_90d > 0
