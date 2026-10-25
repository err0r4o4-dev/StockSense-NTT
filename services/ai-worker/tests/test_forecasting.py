from datetime import date, timedelta

import pytest

from ai_worker.forecasting import chronological_evaluate, forecast, rolling_chronological_evaluate
from ai_worker.forecasting import _features
from ai_worker.schema import ForecastRequest


def test_features_use_prior_lags_rolling_windows_and_target_calendar():
    features = _features(list(range(1, 29)), date(2025, 2, 23))
    assert features == {
        "lag_1": 28.0,
        "lag_7": 22.0,
        "lag_14": 15.0,
        "rolling_mean_7": 25.0,
        "rolling_mean_28": 14.5,
        "day_of_week": 6.0,
        "month": 2.0,
        "day_of_year": 54.0,
        "is_weekend": 1.0,
    }


def test_rolling_28_uses_only_available_past_for_short_training_history():
    features = _features(list(range(1, 15)), date(2025, 2, 24))
    assert features["rolling_mean_28"] == 7.5
    assert features["lag_14"] == 1.0


@pytest.mark.parametrize("quantity", [-1, 1_000_000_000_001, True, 1.5, "1000"])
def test_request_rejects_out_of_bounds_or_noninteger_quantity(quantity):
    with pytest.raises(ValueError):
        ForecastRequest.model_validate({
            "series": [{"date": "2026-10-18", "quantity_milli": quantity}], "horizon_days": 7,
        })


def test_request_accepts_maximum_quantity():
    request = ForecastRequest.model_validate({
        "series": [{"date": "2026-10-18", "quantity_milli": 1_000_000_000_000}], "horizon_days": 7,
    })
    assert request.series[0].quantity_milli == 1_000_000_000_000

@pytest.mark.parametrize("observation_date", ["20261018", "2026-W42-7", "2026-10-18T00:00:00", "2026-02-30"])
def test_request_rejects_noncanonical_calendar_dates(observation_date):
    with pytest.raises(ValueError, match="YYYY-MM-DD"):
        ForecastRequest.model_validate({
            "series": [{"date": observation_date, "quantity_milli": 1000}], "horizon_days": 7,
        })

@pytest.mark.parametrize(("last_date", "horizon"), [("9999-12-31", 1), ("9999-12-30", 2), ("9999-12-01", 90)])
def test_request_rejects_forecast_horizon_outside_calendar(last_date, horizon):
    with pytest.raises(ValueError, match="horizon"):
        ForecastRequest.model_validate({
            "series": [{"date": last_date, "quantity_milli": 1000}], "horizon_days": horizon,
        })

def test_forecast_accepts_horizon_ending_on_last_calendar_day():
    request = ForecastRequest.model_validate({
        "series": [{"date": "9999-12-29", "quantity_milli": 1000}], "horizon_days": 2,
    })
    response = forecast(request)
    assert [point.date for point in response.points] == ["9999-12-30", "9999-12-31"]
    assert [point.quantity_milli for point in response.points] == [1000, 1000]


def test_recursive_multistep_holdout_cannot_see_future_observations():
    original = make_series(70)
    revised = [dict(point) for point in original]
    for point in revised[-14:]:
        point["quantity_milli"] += 500_000
    first = chronological_evaluate(original, holdout_days=14)
    second = chronological_evaluate(revised, holdout_days=14)
    assert first.baseline_predictions == second.baseline_predictions
    assert first.lightgbm_predictions == second.lightgbm_predictions
    assert first.training_rows == 56


def make_series(days: int = 42, final_shift: int = 0) -> list[dict[str, object]]:
    start = date(2025, 1, 1)
    return [
        {
            "date": (start + timedelta(days=index)).isoformat(),
            "quantity_milli": 1_000 + ((index % 7) * 100) + (final_shift if index >= days - 7 else 0),
        }
        for index in range(days)
    ]


def test_request_sorts_dates_and_rejects_gaps() -> None:
    unordered = ForecastRequest.model_validate(
        {"series": list(reversed(make_series(2))), "horizon_days": 7}
    )
    assert [point.date for point in unordered.series] == ["2025-01-01", "2025-01-02"]
    with pytest.raises(ValueError):
        ForecastRequest.model_validate(
            {"series": [make_series(1)[0], make_series(3)[2]], "horizon_days": 7}
        )


def test_chronological_evaluation_never_uses_holdout_values_to_fit_predictions() -> None:
    original = make_series()
    revised_holdout = make_series(final_shift=900_000)

    original_result = chronological_evaluate(original, holdout_days=7)
    revised_result = chronological_evaluate(revised_holdout, holdout_days=7)

    assert original_result.baseline_predictions == revised_result.baseline_predictions
    assert original_result.lightgbm_predictions == revised_result.lightgbm_predictions
    assert original_result.training_rows == 35
    assert original_result.actuals != revised_result.actuals


def test_rolling_evaluation_uses_recent_origins_without_future_leakage() -> None:
    original = make_series(70)
    revised = make_series(70)
    for point in revised[-7:]:
        point["quantity_milli"] += 900_000

    first = rolling_chronological_evaluate(original, holdout_days=7, folds=3)
    second = rolling_chronological_evaluate(revised, holdout_days=7, folds=3)

    assert [evaluation.training_rows for evaluation in first] == [49, 56, 63]
    assert [evaluation.baseline_predictions for evaluation in first] == [
        evaluation.baseline_predictions for evaluation in second
    ]
    assert [evaluation.lightgbm_predictions for evaluation in first] == [
        evaluation.lightgbm_predictions for evaluation in second
    ]
    assert first[-1].actuals != second[-1].actuals


def test_forecast_is_reproducible_and_uses_contract_fields() -> None:
    request = ForecastRequest.model_validate({"series": make_series(), "horizon_days": 7})

    first = forecast(request, generated_at="2026-10-19T00:00:00Z")
    second = forecast(request, generated_at="2026-10-19T00:00:00Z")

    assert first.model in {"seasonal_naive", "lightgbm"}
    assert first.model_version
    assert first == second
    assert first.training_rows == 42
    assert [point.date for point in first.points] == [
        "2025-02-12",
        "2025-02-13",
        "2025-02-14",
        "2025-02-15",
        "2025-02-16",
        "2025-02-17",
        "2025-02-18",
    ]
    assert all(point.quantity_milli >= 0 for point in first.points)


def test_insufficient_history_is_labeled_and_has_no_fabricated_metrics() -> None:
    request = ForecastRequest.model_validate({"series": make_series(6), "horizon_days": 7})

    response = forecast(request, generated_at="2026-10-19T00:00:00Z")

    assert response.model == "fallback_last_observation"
    assert response.metrics.mae is None
    assert response.metrics.wape is None
    assert response.training_rows == 6
    assert response.limitations
