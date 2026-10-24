import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { RecordTable } from "../app";
import { formatQuantity } from "../i18n/core";
import { I18nProvider } from "../i18n/provider";
import { StatusBadge } from "./status-badge";
import { DocumentProgress } from "./document-progress";

afterEach(cleanup);

it("formats persisted thousandths exactly without changing ordinary number formatting", () => {
  expect(formatQuantity(123456, "en")).toBe("123.456");
  expect(formatQuantity(1, "th")).toBe("0.001");
  expect(formatQuantity(0, "en")).toBe("0");
  expect(formatQuantity(-1250, "en")).toBe("-1.25");
  expect(formatQuantity(1000000000000, "en")).toBe("1,000,000,000");
  expect(() => formatQuantity(1.2, "en")).toThrow();
  expect(() => formatQuantity(Number.MAX_SAFE_INTEGER + 1, "en")).toThrow();
});

it.each([["completed", "success"], ["pending_approval", "warning"], ["in_transit", "info"], ["rejected", "danger"], ["draft", "neutral"], ["future_state", "neutral"]])("labels %s with the appropriate semantic tone", (status, tone) => {
  render(<StatusBadge value={status} />);
  expect(screen.getByText(status === "pending_approval" ? "Pending approval" : status === "in_transit" ? "In transit" : status === "future_state" ? status : status[0].toUpperCase() + status.slice(1))).toHaveAttribute("data-tone", tone);
});

it("localizes status text without relying on color alone", () => {
  render(<I18nProvider initialLocale="th"><StatusBadge value="in_transit" /></I18nProvider>);
  expect(screen.getByText("ระหว่างขนส่ง")).toBeVisible();
});

it("uses a semantic Lucide icon alongside every status label", () => {
  render(<StatusBadge value="received" />);
  const badge = screen.getByText("Received").closest(".status-badge");
  expect(badge).toBeInTheDocument();
  expect(badge?.querySelector("svg")).toBeInTheDocument();
  expect(badge?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
});

it("gives shared data tables a caption, column headers and a keyboard scrolling region", () => {
  render(<RecordTable items={[{ id: "row", status: "completed", quantity_milli: 1250 }]} columns={[["status", "Status"], ["quantity_milli", "Quantity"]]} label="Order items" />);
  const region = screen.getByRole("region", { name: "Order items" });
  expect(region).toHaveAttribute("tabindex", "0");
  const table = within(region).getByRole("table", { name: "Order items" });
  expect(within(table).getByRole("columnheader", { name: "Quantity" })).toHaveAttribute("scope", "col");
  expect(within(table).getByRole("cell", { name: "1.25" })).toHaveClass("numeric-cell");
  expect(within(table).getByText("Completed")).toHaveAttribute("data-tone", "success");
});

it("shows the actual transit step and never labels a cancelled document completed", () => {
  const view = render(<DocumentProgress kind="transfer" status="in_transit" />);
  expect(screen.getByText("Dispatch").closest("li")).toHaveAttribute("aria-current", "step");
  expect(screen.getByText("Receive").closest("li")).not.toHaveAttribute("aria-current");
  view.rerender(<DocumentProgress kind="transfer" status="cancelled" />);
  expect(screen.getByText("Cancelled")).toHaveAttribute("data-tone", "danger");
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});
