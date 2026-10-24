import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SalesTrend } from "./sales-trend";

vi.mock("./sales-trend-chart", () => { throw new Error("Private bundler detail"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("retains server observations without exposing module failures when the optional chart cannot load", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  render(<SalesTrend series={[{ date: "2026-10-19", quantity_milli: 1000 }]} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Sales chart could not load");
  expect(screen.getByRole("table", { name: "Sales trend observations" })).toHaveTextContent("1,000");
  expect(screen.queryByText("Private bundler detail")).not.toBeInTheDocument();
});
