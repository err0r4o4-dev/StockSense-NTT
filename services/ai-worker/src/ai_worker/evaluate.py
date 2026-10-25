from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import tempfile
from pathlib import Path

from ai_worker.forecasting import HOLDOUT_DAYS, MIN_TRAINING_DAYS, ROLLING_EVALUATION_FOLDS, forecast
from ai_worker.schema import ForecastRequest, MAX_REQUEST_BYTES


def _read_request(path: Path) -> tuple[ForecastRequest, str]:
    with path.open("rb") as source:
        raw = source.read(MAX_REQUEST_BYTES + 1)
    if len(raw) > MAX_REQUEST_BYTES:
        raise ValueError("request exceeds byte limit")
    request = ForecastRequest.model_validate(json.loads(raw.decode("utf-8-sig")))
    return request, hashlib.sha256(raw).hexdigest()


def _build_report(request: ForecastRequest, request_digest: str, data_kind: str) -> dict[str, object]:
    response = forecast(request)
    observations = len(request.series)
    measured = observations >= MIN_TRAINING_DAYS
    holdout_days = HOLDOUT_DAYS if measured else 0
    rolling_folds = (
        min(ROLLING_EVALUATION_FOLDS, max(1, (observations - MIN_TRAINING_DAYS) // HOLDOUT_DAYS))
        if measured else 0
    )
    evaluation = {
        "method": "rolling_origin_recursive_holdout" if measured else "insufficient_history",
        "holdout_days": holdout_days,
        "training_observations": observations - holdout_days,
        "holdout_start": request.series[-holdout_days].date if measured else None,
        "holdout_end": request.series[-1].date if measured else None,
    }
    if measured:
        evaluation["folds"] = rolling_folds
    return {
        "report_version": "1",
        "request_sha256": request_digest,
        "data_kind": data_kind,
        "data_provenance": "caller_declared_not_verified",
        "history": {
            "start_date": request.series[0].date,
            "end_date": request.series[-1].date,
            "observations": observations,
        },
        "evaluation": evaluation,
        "forecast": response.model_dump(mode="json"),
        "limitations": [
            "Data kind is caller-declared and is not independently verified.",
            "This local report does not verify operational integration, stock effects, or business savings.",
            "One retrospective holdout does not establish generalization across products, branches or future periods.",
        ],
    }


def _write_report(path: Path, report: dict[str, object]) -> None:
    rendered = json.dumps(report, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    temporary: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", newline="\n", dir=path.parent,
            prefix=".stocksense-evaluation-", suffix=".json", delete=False,
        ) as destination:
            temporary = Path(destination.name)
            destination.write(rendered)
            destination.flush()
            os.fsync(destination.fileno())
        os.link(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Evaluate one local worker JSON request without network or database access.")
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--data-kind", choices=("observed", "synthetic"), required=True)
    arguments = parser.parse_args(argv)
    try:
        request, digest = _read_request(arguments.input)
    except (OSError, ValueError, RecursionError):
        print("Invalid forecast input: use a readable UTF-8 JSON request within the worker limits.", file=sys.stderr)
        return 2
    try:
        report = _build_report(request, digest, arguments.data_kind)
    except Exception:
        print("Forecast evaluation failed. No report written.", file=sys.stderr)
        return 1
    try:
        _write_report(arguments.output, report)
    except (OSError, ValueError):
        print("Unable to create report: choose a new filename in an existing writable directory supporting hard links.", file=sys.stderr)
        return 2
    print("Local forecast evaluation report created. Data provenance is caller-declared, not verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
