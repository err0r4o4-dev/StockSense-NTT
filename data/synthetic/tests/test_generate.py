import csv
import hashlib
import json
import sys
from datetime import date
from pathlib import Path

import pytest

from synthetic_data.generate import generate_dataset
from synthetic_data import generate


def test_generator_writes_deterministic_three_branch_inventory_scenario(tmp_path: Path) -> None:
    first = tmp_path / "first"
    second = tmp_path / "second"

    generate_dataset(first, seed=17, end_date=date(2026, 10, 18))
    generate_dataset(second, seed=17, end_date=date(2026, 10, 18))

    expected_files = {"sales.csv", "products.csv", "opening_stock.csv", "suppliers.csv", "provenance.json"}
    assert {path.name for path in first.iterdir()} == expected_files
    assert {path.name: path.read_bytes() for path in first.iterdir()} == {
        path.name: path.read_bytes() for path in second.iterdir()
    }
    assert {name: hashlib.sha256((first / name).read_bytes()).hexdigest() for name in ("sales.csv", "products.csv", "suppliers.csv", "opening_stock.csv")} == {
        "sales.csv": "41f8cf9c146069e9ab4f6172d54733bd67ca4a823166c45daa934d78f490df1b",
        "products.csv": "48b47b7978737fac643b448b3b3248ed09d6d7fbd947d76c900bec2f99fa6b84",
        "suppliers.csv": "5572e9eb380798fbb1afe214a3e7bbf292fe57f00f406b4878707c32ae967db4",
        "opening_stock.csv": "6b697232766cb59c0e0886eef0acc58ea8c8c0c405bdffaa170c6544886963e9",
    }
    with (first / "products.csv").open(newline="", encoding="utf-8") as file:
        products = list(csv.DictReader(file))
    with (first / "sales.csv").open(newline="", encoding="utf-8") as file:
        sales = list(csv.DictReader(file))
    assert len(products) == 100
    assert len(sales) == 3 * 100 * 365
    assert {row["branch_code"] for row in sales} == {"BKK-01", "CNX-01", "KKN-01"}


def test_cli_end_date_controls_sales_coverage_and_provenance(tmp_path, monkeypatch):
    output = tmp_path / "recent"
    monkeypatch.setattr(sys, "argv", [
        "generate", "--output", str(output), "--seed", "17", "--end-date", "2026-10-18",
    ])
    generate.main()
    with (output / "sales.csv").open(newline="", encoding="utf-8") as file:
        dates = {row["date"] for row in csv.DictReader(file)}
    assert min(dates) == "2025-10-19"
    assert max(dates) == "2026-10-18"
    assert len(dates) == 365
    provenance = json.loads((output / "provenance.json").read_text(encoding="utf-8"))
    assert provenance["start_date"] == "2025-10-19"
    assert provenance["end_date"] == "2026-10-18"


def test_default_end_date_is_yesterday_and_recorded(tmp_path, monkeypatch):
    class FixedDate(date):
        @classmethod
        def today(cls):
            return cls(2026, 10, 19)

    monkeypatch.setattr(generate, "date", FixedDate)
    generate_dataset(tmp_path / "default", seed=17)
    provenance = json.loads((tmp_path / "default" / "provenance.json").read_text(encoding="utf-8"))
    assert provenance["end_date"] == "2026-10-18"
    assert provenance["start_date"] == "2025-10-19"

@pytest.mark.parametrize("scenario", ["intermittent_weekly", "promotion_last_28_days"])
def test_scenarios_are_reproducible_and_explicit(tmp_path, scenario):
    first = tmp_path / "first"
    second = tmp_path / "second"
    generate_dataset(first, seed=17, end_date=date(2026, 10, 18), scenario=scenario)
    generate_dataset(second, seed=17, end_date=date(2026, 10, 18), scenario=scenario)
    assert {path.name: path.read_bytes() for path in first.iterdir()} == {
        path.name: path.read_bytes() for path in second.iterdir()
    }
    provenance = json.loads((first / "provenance.json").read_text(encoding="utf-8"))
    assert provenance["scenario"] == scenario
    assert provenance["synthetic"] is True
    assert provenance["generator_version"] == "1.2"
    assert provenance["scenario_parameters"] == ({"sale_interval_days": 7, "offset": "product_index + branch_index"} if scenario == "intermittent_weekly" else {"promotion_days": 28, "quantity_multiplier": 2})
    with (first / "sales.csv").open(newline="", encoding="utf-8") as file:
        rows = list(csv.DictReader(file))
    assert len(rows) == 3 * 100 * 365
    assert {row["scenario"] for row in rows} == {scenario}
    assert all(int(row["quantity_milli"]) >= 0 for row in rows)

def test_scenario_transformations_preserve_baseline_and_reference_data(tmp_path):
    datasets = {}
    for scenario in ("baseline_weekly_seasonality", "intermittent_weekly", "promotion_last_28_days"):
        output = tmp_path / scenario
        generate_dataset(output, seed=17, end_date=date(2026, 10, 18), scenario=scenario)
        with (output / "sales.csv").open(newline="", encoding="utf-8") as file:
            datasets[scenario] = list(csv.DictReader(file))
    baseline = datasets["baseline_weekly_seasonality"]
    for scenario, rows in datasets.items():
        for filename in ("products.csv", "suppliers.csv", "opening_stock.csv"):
            assert (tmp_path / scenario / filename).read_bytes() == (tmp_path / "baseline_weekly_seasonality" / filename).read_bytes()
        for index, row in enumerate(rows):
            day_index = index % 365
            product_index = (index // 365) % 100
            branch_index = index // (365 * 100)
            expected = int(baseline[index]["quantity_milli"])
            if scenario == "intermittent_weekly" and (day_index + product_index + branch_index) % 7:
                expected = 0
            if scenario == "promotion_last_28_days" and day_index >= 365 - 28:
                expected *= 2
            assert int(row["quantity_milli"]) == expected
            assert (row["date"], row["branch_code"], row["product_sku"]) == (baseline[index]["date"], baseline[index]["branch_code"], baseline[index]["product_sku"])

def test_unknown_scenario_is_rejected_before_any_output_changes(tmp_path):
    output = tmp_path / "invalid"
    with pytest.raises(ValueError, match="scenario"):
        generate_dataset(output, seed=17, scenario="not-real")
    assert not output.exists()
    output.mkdir()
    sentinel = output / "sales.csv"
    sentinel.write_text("existing data", encoding="utf-8")
    with pytest.raises(ValueError, match="scenario"):
        generate_dataset(output, seed=17, scenario="not-real")
    assert sentinel.read_text(encoding="utf-8") == "existing data"

def test_cli_selects_named_scenario(tmp_path, monkeypatch):
    output = tmp_path / "promotion"
    monkeypatch.setattr(sys, "argv", ["generate", "--output", str(output), "--scenario", "promotion_last_28_days", "--end-date", "2026-10-18"])
    generate.main()
    provenance = json.loads((output / "provenance.json").read_text(encoding="utf-8"))
    assert provenance["scenario"] == "promotion_last_28_days"
