import csv
import math
from datetime import date, timedelta

import pytest

from ai_worker.forecasting import chronological_evaluate, forecast
from ai_worker.schema import ForecastRequest
from synthetic_data.generate import generate_dataset


@pytest.mark.parametrize("scenario", ["baseline_weekly_seasonality", "intermittent_weekly", "promotion_last_28_days"])
def test_generated_scenarios_support_real_chronological_forecasts(tmp_path, scenario):
    end_date = date(2026, 10, 18)
    generate_dataset(tmp_path, seed=17, end_date=end_date, scenario=scenario)
    with (tmp_path / "sales.csv").open(newline="", encoding="utf-8") as file:
        series = [
            {"date": row["date"], "quantity_milli": int(row["quantity_milli"])}
            for row in csv.DictReader(file)
            if row["branch_code"] == "BKK-01" and row["product_sku"] == "SKU-0001"
        ]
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
