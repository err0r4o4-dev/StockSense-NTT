import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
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
  expect(screen.getByRole("table", { name: "Sales trend observations" })).toHaveTextContent("1.2");
  expect(await screen.findByRole("img", { name: "Sales trend chart" })).toHaveTextContent(JSON.stringify(series));
  expect(loaded).toHaveBeenCalledTimes(1);
});

it("switches the chart interval while keeping the original observations available", async () => {
  const series = [{ date: "2026-10-19", quantity_milli: 1200 }, { date: "2026-10-20", quantity_milli: 2300 }];
  render(<SalesTrend series={series} />);
  await screen.findByRole("img", { name: "Sales trend chart" });
  await userEvent.click(screen.getByRole("button", { name: "Weekly" }));
  expect(screen.getByRole("button", { name: "Weekly" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("img", { name: "Sales trend chart" })).toHaveTextContent('[{"date":"2026-10-19","quantity_milli":3500}]');
  expect(screen.getByRole("table", { name: "Sales trend observations" })).toHaveTextContent("1.2");
  expect(screen.getByRole("table", { name: "Sales trend observations" })).toHaveTextContent("2.3");
  await userEvent.click(screen.getByRole("button", { name: "Daily" }));
  expect(screen.getByRole("img", { name: "Sales trend chart" })).toHaveTextContent(JSON.stringify(series));
});
