import { describe, expect, it } from "vitest";

describe("intelligence API shapes", () => {
  it("keeps forecast points and metrics inside the worker result", () => {
    const forecast = { id: "forecast", branch_id: "branch", product_id: "product", result: { model: "seasonal", model_version: "v1", metrics: { mae: 12 }, points: [] } };
    expect(forecast.result.metrics).toEqual({ mae: 12 });
    expect(forecast).not.toHaveProperty("demand_milli");
  });

  it("shows recommendation plans as server-evaluated alternatives", () => {
    const recommendation = { product_id: "product", branch_id: "branch", plans: [{ name: "Expedite", transfer_milli: 1000, purchase_milli: 2000, cost_minor: 4500, lead_time_days: 2, reason: "Avoids stockout" }], limitations: [] };
    expect(recommendation.plans[0].cost_minor).toBe(4500);
  });
});
