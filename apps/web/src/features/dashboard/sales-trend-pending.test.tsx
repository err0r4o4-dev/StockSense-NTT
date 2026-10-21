import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SalesTrend } from "./sales-trend";

const pending = vi.hoisted(() => {
  let resolve!: (value: { default: (props: { series: Array<Record<string, unknown>> }) => React.ReactNode }) => void;
  const promise = new Promise<{ default: (props: { series: Array<Record<string, unknown>> }) => React.ReactNode }>((complete) => { resolve = complete; });
  return { promise, resolve };
});
vi.mock("./sales-trend-chart", () => pending.promise);

afterEach(cleanup);

it("renders only the current tenant observations after a pending chart resolves", async () => {
  const first = [{ date: "2026-10-18", quantity_milli: 1111 }];
  const second = [{ date: "2026-10-19", quantity_milli: 2222 }];
  const view = render(<SalesTrend series={first} />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading sales chart");
  view.rerender(<SalesTrend series={second} />);
  expect(screen.queryByText("1111")).not.toBeInTheDocument();
  await act(async () => { pending.resolve({ default: ({ series }) => <div role="img" aria-label="Sales trend chart">{JSON.stringify(series)}</div> }); });
  expect(await screen.findByRole("img", { name: "Sales trend chart" })).toHaveTextContent(JSON.stringify(second));
  expect(screen.queryByText("1111")).not.toBeInTheDocument();
  view.rerender(<SalesTrend series={[]} />);
  expect(screen.queryByRole("region", { name: "Sales history" })).not.toBeInTheDocument();
});
