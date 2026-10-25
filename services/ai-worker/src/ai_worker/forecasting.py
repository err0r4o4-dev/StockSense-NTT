from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import lightgbm
import numpy as np
from lightgbm import LGBMRegressor

from ai_worker.schema import ForecastPoint, ForecastRequest, ForecastResponse, Metrics

HOLDOUT_DAYS = 7
ROLLING_EVALUATION_FOLDS = 3
MIN_TRAINING_DAYS = 28
SEASONAL_PERIOD_DAYS = 7
MAX_LAG_DAYS = 14


@dataclass(frozen=True)
class Evaluation:
    baseline_predictions: list[int]
    lightgbm_predictions: list[int]
    actuals: list[int]
    training_rows: int


def _features(history: list[int], target_date: date) -> dict[str, float]:
    return {
        "lag_1": float(history[-1]),
        "lag_7": float(history[-7]),
        "lag_14": float(history[-14]),
        "rolling_mean_7": float(np.mean(history[-7:])),
        "rolling_mean_28": float(np.mean(history[-28:])),
        "day_of_week": float(target_date.weekday()),
        "month": float(target_date.month),
        "day_of_year": float(target_date.timetuple().tm_yday),
        "is_weekend": float(target_date.weekday() >= 5),
    }


def _fit_lightgbm(values: list[int], dates: list[date]) -> LGBMRegressor:
    features = [
        list(_features(values[:index], dates[index]).values())
        for index in range(MAX_LAG_DAYS, len(values))
    ]
    targets = values[MAX_LAG_DAYS:]
    model = LGBMRegressor(
        n_estimators=80,
        learning_rate=0.05,
        num_leaves=7,
        min_child_samples=5,
        random_state=17,
        n_jobs=1,
        verbosity=-1,
    )
    model.fit(np.asarray(features), np.asarray(targets))
    return model


def _recursive_baseline(values: list[int], start_date: date, periods: int) -> list[int]:
    history = list(values)
    predictions: list[int] = []
    for offset in range(periods):
        prediction = max(0, int(round(history[-SEASONAL_PERIOD_DAYS])))
        predictions.append(prediction)
        history.append(prediction)
    return predictions


def _recursive_lightgbm(model: LGBMRegressor, values: list[int], start_date: date, periods: int) -> list[int]:
    history = list(values)
    predictions: list[int] = []
    for offset in range(periods):
        prediction_date = start_date + timedelta(days=offset)
        features = np.asarray([list(_features(history, prediction_date).values())])
        prediction = max(0, int(round(float(model.predict(features)[0]))))
        predictions.append(prediction)
        history.append(prediction)
    return predictions


def chronological_evaluate(series: list[dict[str, object]], holdout_days: int = HOLDOUT_DAYS) -> Evaluation:
    """Fit candidates before the holdout and predict it recursively without its observations."""
    if holdout_days < 1 or len(series) <= holdout_days + MAX_LAG_DAYS:
        raise ValueError("not enough observations for chronological evaluation")
    values = [int(point["quantity_milli"]) for point in series]
    dates = [date.fromisoformat(str(point["date"])) for point in series]
    training_values = values[:-holdout_days]
    training_dates = dates[:-holdout_days]
    holdout_start = dates[-holdout_days]
    baseline = _recursive_baseline(training_values, holdout_start, holdout_days)
    model = _fit_lightgbm(training_values, training_dates)
    boosted = _recursive_lightgbm(model, training_values, holdout_start, holdout_days)
    return Evaluation(baseline, boosted, values[-holdout_days:], len(training_values))


def rolling_chronological_evaluate(
    series: list[dict[str, object]],
    holdout_days: int = HOLDOUT_DAYS,
    folds: int = ROLLING_EVALUATION_FOLDS,
) -> list[Evaluation]:
    """Evaluate recent chronological origins without using later observations.

    The oldest origin keeps at least the normal minimum history when possible.
    Short histories still receive one measured holdout, matching the existing
    worker boundary, while longer histories use up to three recent origins.
    """
    if holdout_days < 1 or folds < 1:
        raise ValueError("holdout_days and folds must be positive")
    if len(series) <= holdout_days + MAX_LAG_DAYS:
        raise ValueError("not enough observations for chronological evaluation")
    max_folds_with_minimum_history = max(0, (len(series) - MIN_TRAINING_DAYS) // holdout_days)
    fold_count = min(folds, max_folds_with_minimum_history) if max_folds_with_minimum_history else 1
    return [
        chronological_evaluate(
            series[: len(series) - holdout_days * (fold_count - index - 1)],
            holdout_days,
        )
        for index in range(fold_count)
    ]


def _metrics(predictions: list[int], actuals: list[int]) -> Metrics:
    errors = [abs(prediction - actual) for prediction, actual in zip(predictions, actuals)]
    total_actual = sum(actuals)
    return Metrics(
        mae=float(sum(errors) / len(errors)),
        wape=None if total_actual == 0 else float(sum(errors) / total_actual),
    )


def _generated_at(value: str | None) -> str:
    if value is not None:
        return value
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def forecast(request: ForecastRequest, generated_at: str | None = None) -> ForecastResponse:
    values = [point.quantity_milli for point in request.series]
    dates = [date.fromisoformat(point.date) for point in request.series]
    forecast_start = dates[-1] + timedelta(days=1)
    if len(values) < MIN_TRAINING_DAYS:
        last_observation = values[-1]
        points = [
            ForecastPoint(date=(forecast_start + timedelta(days=offset)).isoformat(), quantity_milli=last_observation)
            for offset in range(request.horizon_days)
        ]
        return ForecastResponse(
            model="fallback_last_observation",
            model_version="fallback-v1",
            metrics=Metrics(mae=None, wape=None),
            points=points,
            training_rows=len(values),
            generated_at=_generated_at(generated_at),
            limitations=[
                "Insufficient history for chronological evaluation; returned the last observed quantity.",
                f"At least {MIN_TRAINING_DAYS} contiguous daily observations are required for model selection.",
            ],
        )

    raw_series = [point.model_dump() for point in request.series]
    evaluations = rolling_chronological_evaluate(raw_series)
    baseline_metrics = _metrics(
        [prediction for evaluation in evaluations for prediction in evaluation.baseline_predictions],
        [actual for evaluation in evaluations for actual in evaluation.actuals],
    )
    lightgbm_metrics = _metrics(
        [prediction for evaluation in evaluations for prediction in evaluation.lightgbm_predictions],
        [actual for evaluation in evaluations for actual in evaluation.actuals],
    )
    choose_lightgbm = lightgbm_metrics.mae is not None and lightgbm_metrics.mae < baseline_metrics.mae
    if choose_lightgbm:
        model = _fit_lightgbm(values, dates)
        quantities = _recursive_lightgbm(model, values, forecast_start, request.horizon_days)
        model_name = "lightgbm"
        model_version = f"lightgbm-{lightgbm.__version__}-features-v2"
        metrics = lightgbm_metrics
    else:
        quantities = _recursive_baseline(values, forecast_start, request.horizon_days)
        model_name = "seasonal_naive"
        model_version = "seasonal-naive-v1"
        metrics = baseline_metrics
    return ForecastResponse(
        model=model_name,
        model_version=model_version,
        metrics=metrics,
        points=[
            ForecastPoint(date=(forecast_start + timedelta(days=offset)).isoformat(), quantity_milli=quantity)
            for offset, quantity in enumerate(quantities)
        ],
        training_rows=len(values),
        generated_at=_generated_at(generated_at),
        limitations=[
            "Forecasts are demand estimates from one product-location daily series; promotions, stockouts, and lead times are not modeled.",
            f"Metrics use up to {ROLLING_EVALUATION_FOLDS} recent seven-day chronological holdouts and are not a guarantee of future accuracy.",
        ],
    )
