import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ForecastRows, RecommendationRows, ForecastExplanation } from "./intelligence-results";

afterEach(cleanup);

it("shows saved forecast identities, daily product-unit quantities and limitations", () => {
  render(<ForecastRows items={[{ id: "forecast", branch_name: "Central", product_name: "Rice", result: { model: "seasonal", model_version: "v1", generated_at: "2026-10-25T00:00:00Z", training_rows: 30, limitations: ["Limited history"], points: [{ date: "2026-10-26", quantity_milli: 1250 }] } }]} />);
  expect(screen.getByRole("heading", { name: "Rice" })).toBeVisible();
  expect(screen.getByText("Central")).toBeVisible();
  expect(screen.getByRole("cell", { name: "1.25" })).toBeVisible();
  expect(screen.getByText("Limited history")).toBeVisible();
});

it("formats plan minor units using the supplied organization currency", () => {
  render(<RecommendationRows currency="EUR" items={[{ product_id: "product", plans: [{ name: "purchase", rank: 1, cost_minor: 100 }] }]} />);
  expect(screen.getByRole("cell", { name: "€1.00" })).toBeVisible();
  expect(screen.queryByRole("cell", { name: "100" })).not.toBeInTheDocument();
});

it("does not invent a currency when organization currency is unavailable", () => {
  render(<RecommendationRows items={[{ product_id: "product", plans: [{ name: "purchase", cost_minor: 100 }] }]} />);
  expect(screen.getByRole("cell", { name: "Currency unavailable" })).toBeVisible();
});

it("presents only selected saved facts and keeps provenance in expandable details", () => {
  const { container } = render(<ForecastExplanation data={{ forecast_id: "forecast", facts: { shortage_milli: 1250, on_hand_milli: 9000 }, explanation: { fact_ids: ["shortage_milli"], caveat_codes: ["limited_history"], provider: "bedrock", prompt_version: "v1" } }} />);
  expect(screen.getByText("Shortage")).toBeVisible();
  expect(screen.getByText("1.25")).toBeVisible();
  expect(screen.queryByText("9")).not.toBeInTheDocument();
  expect(screen.getByText("limited history")).toBeVisible();
  expect(container.querySelector("pre")).toBeNull();
  expect(screen.queryByText("bedrock")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "View details" })).toBeVisible();
});
