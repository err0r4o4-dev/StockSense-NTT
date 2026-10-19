import csv
import json
import sys
from datetime import date
from pathlib import Path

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
