from __future__ import annotations

import argparse
import csv
import json
from datetime import date, timedelta
from pathlib import Path

import numpy as np

BRANCHES = ("BKK-01", "CNX-01", "KKN-01")
PRODUCT_COUNT = 100
DAYS = 365
GENERATOR_VERSION = "1.2"
DEFAULT_SCENARIO = "baseline_weekly_seasonality"
SCENARIOS = {
    DEFAULT_SCENARIO: {"weekend_multiplier": 1.25},
    "intermittent_weekly": {"sale_interval_days": 7, "offset": "product_index + branch_index"},
    "promotion_last_28_days": {"promotion_days": 28, "quantity_multiplier": 2},
}


def _write_csv(path: Path, fieldnames: list[str], rows: list[dict[str, object]]) -> None:
    with path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=fieldnames, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def generate_dataset(output: Path, seed: int, end_date: date | None = None, scenario: str = DEFAULT_SCENARIO) -> None:
    """Write an explicitly requested, deterministic synthetic inventory dataset."""
    if scenario not in SCENARIOS:
        raise ValueError(f"unknown synthetic scenario: {scenario}")
    resolved_end_date = end_date if end_date is not None else date.today() - timedelta(days=1)
    start_date = resolved_end_date - timedelta(days=DAYS - 1)
    output.mkdir(parents=True, exist_ok=True)
    random = np.random.default_rng(seed)
    suppliers = [
        {"supplier_code": f"SUP-{index:03d}", "supplier_name": f"Synthetic Supplier {index:03d}", "lead_time_days": 3 + index % 12}
        for index in range(1, 11)
    ]
    products = [
        {
            "product_sku": f"SKU-{index:04d}",
            "product_name": f"Synthetic Product {index:04d}",
            "supplier_code": suppliers[(index - 1) % len(suppliers)]["supplier_code"],
            "unit": "each",
        }
        for index in range(1, PRODUCT_COUNT + 1)
    ]
    opening_stock: list[dict[str, object]] = []
    sales: list[dict[str, object]] = []
    for branch_index, branch_code in enumerate(BRANCHES):
        for product_index, product in enumerate(products):
            base_demand = 4 + (product_index % 17)
            opening_stock.append(
                {
                    "branch_code": branch_code,
                    "product_sku": product["product_sku"],
                    "quantity_milli": int((base_demand * 21 + branch_index * 5) * 1_000),
                }
            )
            for day_index in range(DAYS):
                current_date = start_date + timedelta(days=day_index)
                weekend_factor = 1.25 if current_date.weekday() >= 5 else 1.0
                trend = 1 + (day_index / DAYS) * ((product_index % 5) - 2) * 0.12
                noise = max(0.35, random.normal(1.0, 0.11))
                quantity = max(0, int(round(base_demand * weekend_factor * trend * noise * 1_000)))
                if scenario == "intermittent_weekly" and (day_index + product_index + branch_index) % 7:
                    quantity = 0
                if scenario == "promotion_last_28_days" and day_index >= DAYS - 28:
                    quantity *= 2
                sales.append(
                    {
                        "date": current_date.isoformat(),
                        "branch_code": branch_code,
                        "product_sku": product["product_sku"],
                        "quantity_milli": quantity,
                        "scenario": scenario,
                    }
                )
    _write_csv(output / "suppliers.csv", ["supplier_code", "supplier_name", "lead_time_days"], suppliers)
    _write_csv(output / "products.csv", ["product_sku", "product_name", "supplier_code", "unit"], products)
    _write_csv(output / "opening_stock.csv", ["branch_code", "product_sku", "quantity_milli"], opening_stock)
    _write_csv(output / "sales.csv", ["date", "branch_code", "product_sku", "quantity_milli", "scenario"], sales)
    (output / "provenance.json").write_text(
        json.dumps(
            {
                "synthetic": True,
                "generator_version": GENERATOR_VERSION,
                "seed": seed,
                "start_date": start_date.isoformat(),
                "end_date": resolved_end_date.isoformat(),
                "days": DAYS,
                "branches": list(BRANCHES),
                "products": PRODUCT_COUNT,
                "scenario": scenario,
                "scenario_parameters": SCENARIOS[scenario],
                "warning": "Synthetic data only. It must not be treated as observed inventory or sales data.",
            },
            indent=2,
            sort_keys=True,
        )
        + "\n",
        encoding="utf-8",
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate opt-in deterministic StockSense synthetic CSV data.")
    parser.add_argument("--output", type=Path, required=True, help="Directory to write the generated files")
    parser.add_argument("--seed", type=int, default=20261019, help="Deterministic random seed")
    parser.add_argument("--scenario", choices=tuple(SCENARIOS), default=DEFAULT_SCENARIO, help="Explicit synthetic sales pattern; never applied to observed data")
    parser.add_argument(
        "--end-date", type=date.fromisoformat,
        help="Inclusive sales end date (YYYY-MM-DD); defaults to yesterday in the local timezone. Pin for reproducibility.",
    )
    arguments = parser.parse_args()
    generate_dataset(arguments.output, arguments.seed, end_date=arguments.end_date, scenario=arguments.scenario)


if __name__ == "__main__":
    main()
