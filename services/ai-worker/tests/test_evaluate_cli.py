import hashlib
import json
import os
import subprocess
import sys
from datetime import date, timedelta

import pytest


def run_evaluation(input_path, output_path, data_kind="synthetic"):
    return subprocess.run(
        [sys.executable, "-m", "ai_worker.evaluate", "--input", str(input_path),
         "--output", str(output_path), "--data-kind", data_kind],
        capture_output=True, text=True, timeout=20,
        env={**os.environ, "PYTHONIOENCODING": "utf-8"},
    )


def write_request(tmp_path, observations=42, quantity=1000):
    start = date(2026, 9, 7)
    payload = {
        "series": [{"date": (start + timedelta(days=offset)).isoformat(), "quantity_milli": quantity}
                   for offset in range(observations)],
        "horizon_days": 7,
    }
    input_path = tmp_path / "request.json"
    input_path.write_text(json.dumps(payload), encoding="utf-8")
    return input_path


def test_cli_records_real_measured_forecast_and_reproducible_input_provenance(tmp_path):
    input_path = write_request(tmp_path)
    output = tmp_path / "report.json"
    result = run_evaluation(input_path, output)
    assert result.returncode == 0, result.stderr
    report = json.loads(output.read_text(encoding="utf-8"))
    assert report["report_version"] == "1"
    assert report["request_sha256"] == hashlib.sha256(input_path.read_bytes()).hexdigest()
    assert report["data_kind"] == "synthetic"
    assert report["data_provenance"] == "caller_declared_not_verified"
    assert report["history"] == {"start_date": "2026-09-07", "end_date": "2026-10-18", "observations": 42}
    assert report["evaluation"] == {
        "method": "rolling_origin_recursive_holdout", "holdout_days": 7, "folds": 2,
        "training_observations": 35, "holdout_start": "2026-10-12", "holdout_end": "2026-10-18",
    }
    assert report["forecast"]["model"] == "seasonal_naive"
    assert report["forecast"]["metrics"] == {"mae": 0.0, "wape": 0.0}
    assert report["forecast"]["points"] == [
        {"date": (date(2026, 10, 19) + timedelta(days=offset)).isoformat(), "quantity_milli": 1000}
        for offset in range(7)
    ]
    assert report["forecast"]["limitations"]
    assert "not independently verified" in " ".join(report["limitations"])
    assert str(input_path) not in output.read_text(encoding="utf-8")
    assert "quantity_milli" not in result.stdout
    repeated = tmp_path / "repeat.json"
    assert run_evaluation(input_path, repeated).returncode == 0
    second = json.loads(repeated.read_text(encoding="utf-8"))
    assert second["request_sha256"] == report["request_sha256"]
    assert second["forecast"]["points"] == report["forecast"]["points"]
    assert second["forecast"]["metrics"] == report["forecast"]["metrics"]


def test_cli_labels_unmeasured_fallback_without_inventing_holdout_metrics(tmp_path):
    output = tmp_path / "report.json"
    result = run_evaluation(write_request(tmp_path, observations=6), output, data_kind="observed")
    assert result.returncode == 0, result.stderr
    report = json.loads(output.read_text(encoding="utf-8"))
    assert report["data_kind"] == "observed"
    assert report["data_provenance"] == "caller_declared_not_verified"
    assert report["evaluation"] == {
        "method": "insufficient_history", "holdout_days": 0, "training_observations": 6,
        "holdout_start": None, "holdout_end": None,
    }
    assert report["forecast"]["model"] == "fallback_last_observation"
    assert report["forecast"]["metrics"] == {"mae": None, "wape": None}


def test_cli_reports_undefined_wape_for_actual_zero_demand(tmp_path):
    output = tmp_path / "report.json"
    result = run_evaluation(write_request(tmp_path, quantity=0), output)
    assert result.returncode == 0, result.stderr
    report = json.loads(output.read_text(encoding="utf-8"))
    assert report["forecast"]["metrics"] == {"mae": 0.0, "wape": None}


@pytest.mark.parametrize("bom", [b"", b"\xef\xbb\xbf"], ids=["plain", "utf8-bom"])
def test_cli_accepts_exact_byte_limit_and_hashes_original_bytes_including_bom(tmp_path, bom):
    input_path = write_request(tmp_path, observations=6)
    raw = bom + input_path.read_bytes()
    raw += b" " * (1_000_000 - len(raw))
    input_path.write_bytes(raw)
    output = tmp_path / "report.json"
    result = run_evaluation(input_path, output)
    assert result.returncode == 0, result.stderr
    report = json.loads(output.read_text(encoding="utf-8"))
    assert report["request_sha256"] == hashlib.sha256(raw).hexdigest()
    assert report["forecast"]["metrics"] == {"mae": None, "wape": None}


@pytest.mark.parametrize("raw", [b"private-demand-invalid-json", b"\xff", b'{"series": [], "horizon_days": 7}',
                                 b'{"series": [{"date": "9999-12-31", "quantity_milli": 1}], "horizon_days": 7}',
                                 b" " * 1_000_001, b"[" * 20_000 + b"]" * 20_000],
                         ids=["invalid-json", "invalid-utf8", "empty-series", "calendar-overflow", "oversized", "excessive-nesting"])
def test_cli_rejects_invalid_or_oversized_input_without_report_or_private_error_values(tmp_path, raw):
    input_path = tmp_path / "request.json"
    input_path.write_bytes(raw)
    output = tmp_path / "report.json"
    result = run_evaluation(input_path, output)
    assert result.returncode == 2
    assert not output.exists()
    assert "Invalid forecast input" in result.stderr
    assert "private-demand" not in result.stderr
    assert "Traceback" not in result.stderr
    assert not list(tmp_path.glob(".stocksense-evaluation-*"))


def test_cli_preserves_existing_report_and_input_files(tmp_path):
    input_path = write_request(tmp_path)
    before = input_path.read_bytes()
    output = tmp_path / "report.json"
    output.write_text("user-owned-report", encoding="utf-8")
    assert run_evaluation(input_path, output).returncode == 2
    assert output.read_text(encoding="utf-8") == "user-owned-report"
    assert run_evaluation(input_path, input_path).returncode == 2
    assert input_path.read_bytes() == before
    assert not list(tmp_path.glob(".stocksense-evaluation-*"))


def test_cli_requires_explicit_data_kind_and_never_creates_missing_output_directories(tmp_path):
    input_path = write_request(tmp_path)
    result = subprocess.run(
        [sys.executable, "-m", "ai_worker.evaluate", "--input", str(input_path), "--output", str(tmp_path / "missing.json")],
        capture_output=True, text=True, timeout=20,
    )
    assert result.returncode == 2
    assert not (tmp_path / "missing.json").exists()
    result = run_evaluation(input_path, tmp_path / "missing" / "report.json")
    assert result.returncode == 2
    assert not (tmp_path / "missing").exists()


def test_report_publication_race_preserves_competing_file_and_removes_temporary_output(tmp_path, monkeypatch):
    from ai_worker import evaluate

    input_path = write_request(tmp_path, observations=6)
    output = tmp_path / "report.json"
    original_link = os.link

    def create_competing_report(source, destination):
        destination.write_text("competing-user-report", encoding="utf-8")
        original_link(source, destination)

    monkeypatch.setattr(evaluate.os, "link", create_competing_report)
    status = evaluate.main(["--input", str(input_path), "--output", str(output), "--data-kind", "synthetic"])
    assert status == 2
    assert output.read_text(encoding="utf-8") == "competing-user-report"
    assert not list(tmp_path.glob(".stocksense-evaluation-*"))


def test_evaluation_failure_keeps_private_details_out_of_diagnostics_and_creates_no_report(tmp_path, monkeypatch, capsys):
    from ai_worker import evaluate

    def fail_forecast(request):
        raise RuntimeError("private-demand-and-model-details")

    monkeypatch.setattr(evaluate, "forecast", fail_forecast)
    output = tmp_path / "report.json"
    status = evaluate.main(["--input", str(write_request(tmp_path)), "--output", str(output), "--data-kind", "observed"])
    assert status == 1
    assert not output.exists()
    captured = capsys.readouterr()
    assert captured.out == ""
    assert captured.err == "Forecast evaluation failed. No report written.\n"
    assert not list(tmp_path.glob(".stocksense-evaluation-*"))
