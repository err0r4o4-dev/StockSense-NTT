import math
from datetime import date, timedelta

import pytest

from ai_worker.forecasting import chronological_evaluate, forecast
from ai_worker.schema import ForecastRequest


@pytest.mark.parametrize("scenario", ["baseline_weekly_seasonality", "intermittent_weekly", "promotion_last_28_days"])
def test_history_patterns_support_chronological_forecasts(scenario):
    end_date = date(2026, 10, 18)
    series = []
    for index in range(365):
        quantity = (index % 7 + 1) * 1000
        if scenario == "intermittent_weekly" and index % 7 != 0:
            quantity = 0
        elif scenario == "promotion_last_28_days" and index >= 337:
            quantity *= 2
        series.append({"date": (end_date - timedelta(days=364 - index)).isoformat(), "quantity_milli": quantity})
    request = ForecastRequest.model_validate({"series": series, "horizon_days": 7})
    assert len(request.series) == 365
    result = forecast(request)
    assert result.training_rows == 365
    assert len(result.points) == 7
    assert [point.date for point in result.points] == [(end_date + timedelta(days=offset)).isoformat() for offset in range(1, 8)]
    assert all(type(point.quantity_milli) is int and point.quantity_milli >= 0 for point in result.points)
    assert result.metrics.mae is not None and math.isfinite(result.metrics.mae) and result.metrics.mae >= 0
    assert result.metrics.wape is not None and math.isfinite(result.metrics.wape) and result.metrics.wape >= 0
    evaluation = chronological_evaluate(series)
    changed_holdout = [dict(point) for point in series]
    for point in changed_holdout[-7:]:
        point["quantity_milli"] += 100_000
    changed_evaluation = chronological_evaluate(changed_holdout)
    assert evaluation.baseline_predictions == changed_evaluation.baseline_predictions
    assert evaluation.lightgbm_predictions == changed_evaluation.lightgbm_predictions
    assert evaluation.actuals != changed_evaluation.actuals
