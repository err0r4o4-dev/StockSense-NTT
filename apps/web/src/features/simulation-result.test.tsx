import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SimulationResult } from "./simulation-result";

describe("server-evaluated simulation result", () => {
  it("shows baseline, target, source, exact cost and timing failures", () => {
    render(<SimulationResult record={{ result: {
      hypothetical: true,
      constraints_validated: false,
      timing_policy_validated: true,
      timing_feasible: false,
      cost_minor: 245,
      baseline_projection: { ending_milli: -1000, first_stockout_day: 2, shortage_milli: 1000 },
      projection: { ending_milli: 2000, first_stockout_day: -1, shortage_milli: 0 },
      source_projection: { ending_milli: 5000, first_stockout_day: -1, shortage_milli: 0 },
      limitations: ["Supplier arrival is earlier than configured lead time."],
    } }} />);
    expect(screen.getByRole("heading", { name: "Scenario comparison" })).toBeVisible();
    expect(screen.getByText("Timing conflicts with configured lead times")).toBeVisible();
    expect(screen.getByText("245 minor units")).toBeVisible();
    expect(screen.getByRole("row", { name: /Baseline.*-1,000.*2.*1,000/ })).toBeVisible();
    expect(screen.getByRole("row", { name: /Source after transfer.*5,000/ })).toBeVisible();
    expect(screen.getByText(/No stock, reservation, or order was created/)).toBeVisible();
  });

  it("does not invent prices or validated constraints for exploratory results", () => {
    render(<SimulationResult record={{ result: { hypothetical: true, constraints_validated: false, timing_policy_validated: false, timing_feasible: null, cost_minor: null, projection: { ending_milli: 1000 }, limitations: [] } }} />);
    expect(screen.getByText("Cost not evaluated")).toBeVisible();
    expect(screen.getByText("Timing not validated")).toBeVisible();
  });
});
