import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SalesTrend } from "./sales-trend";

const loaded = vi.hoisted(() => vi.fn());
vi.mock("./sales-trend-chart", () => {
  loaded();
  return { default: ({ series }: { series: Array<Record<string, unknown>> }) => <div role="img" aria-label="Sales trend chart">{JSON.stringify(series)}</div> };
});

afterEach(() => { cleanup(); });

it("does not load the chart dependency when no server history exists", () => {
  render(<SalesTrend series={[]} />);
  expect(loaded).not.toHaveBeenCalled();
  expect(screen.queryByRole("img", { name: "Sales trend chart" })).not.toBeInTheDocument();
});

it("loads the optional chart only for real server rows and keeps an accessible data table", async () => {
  const series = [{ date: "2026-10-19", quantity_milli: 1200 }, { date: "2026-10-20", quantity_milli: 0 }];
  render(<SalesTrend series={series} />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading sales chart");
  expect(screen.getByRole("table", { name: "Sales trend observations" })).toHaveTextContent("1,200");
  expect(await screen.findByRole("img", { name: "Sales trend chart" })).toHaveTextContent(JSON.stringify(series));
  expect(loaded).toHaveBeenCalledTimes(1);
});
