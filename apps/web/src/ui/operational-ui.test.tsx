import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RecordTable } from "../app";
import { formatQuantity } from "../i18n/core";
import { I18nProvider } from "../i18n/provider";
import { StatusBadge } from "./status-badge";
import { DocumentProgress } from "./document-progress";
import { AsyncState, ConfirmDialog, FormActions, PaginationBar, SectionHeader } from "./operational-primitives";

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

it("renders a shared section header with an optional action region", () => {
  render(<SectionHeader title="Inventory balances" description="Current stock by location." actions={<button type="button">Refresh</button>} />);
  const header = document.querySelector(".section-header");
  expect(header).toBeInTheDocument();
  expect(within(header as HTMLElement).getByRole("heading", { name: "Inventory balances" })).toBeVisible();
  expect(within(header as HTMLElement).getByText("Current stock by location.")).toBeVisible();
  expect(within(header as HTMLElement).getByRole("button", { name: "Refresh" })).toBeVisible();
});

it("uses one shared form action group for search and reset controls", () => {
  render(<FormActions><button type="submit">Apply</button><button type="button">Clear</button></FormActions>);
  const actions = document.querySelector(".form-actions");
  expect(actions).toBeInTheDocument();
  expect(within(actions as HTMLElement).getAllByRole("button")).toHaveLength(2);
});

it("keeps pagination controls semantic and calls only the enabled direction", async () => {
  const previous = vi.fn();
  const next = vi.fn();
  render(<PaginationBar label="Inventory pages" page={2} previousDisabled={false} nextDisabled={true} onPrevious={previous} onNext={next} />);
  const nav = screen.getByRole("navigation", { name: "Inventory pages" });
  expect(within(nav).getByText("Page 2")).toBeVisible();
  await import("@testing-library/user-event").then(({ default: userEvent }) => userEvent.click(within(nav).getByRole("button", { name: "Previous page" })));
  expect(previous).toHaveBeenCalledOnce();
  expect(within(nav).getByRole("button", { name: "Next page" })).toBeDisabled();
  expect(next).not.toHaveBeenCalled();
});

it("localizes shared pagination and announces the current page after navigation", async () => {
  const next = vi.fn();
  const view = render(<I18nProvider initialLocale="th"><PaginationBar label="รายการสินค้า" page={1} previousDisabled nextDisabled={false} onPrevious={vi.fn()} onNext={next} /></I18nProvider>);
  const nav = screen.getByRole("navigation", { name: "รายการสินค้า" });
  expect(within(nav).getByRole("button", { name: "ย้อนกลับ" })).toBeDisabled();
  expect(within(nav).getByText("หน้า 1")).toHaveAttribute("aria-live", "polite");
  const userEvent = (await import("@testing-library/user-event")).default;
  await userEvent.click(within(nav).getByRole("button", { name: "ถัดไป" }));
  expect(next).toHaveBeenCalledOnce();
  view.rerender(<I18nProvider initialLocale="th"><PaginationBar label="รายการสินค้า" page={2} previousDisabled={false} nextDisabled onPrevious={vi.fn()} onNext={next} /></I18nProvider>);
  expect(within(nav).getByText("หน้า 2")).toBeVisible();
  expect(nav).toHaveAttribute("data-live-page", "2");
  expect(within(nav).getByRole("button", { name: "ถัดไป" })).toBeDisabled();
});

it("uses one confirmation dialog shell for cancel and destructive actions", async () => {
  const cancel = vi.fn();
  const confirm = vi.fn();
  render(<I18nProvider initialLocale="en"><ConfirmDialog open title="Discard changes" description="Your edits will be lost." cancelLabel="Keep editing" confirmLabel="Discard" danger onCancel={cancel} onConfirm={confirm} /></I18nProvider>);
  const dialog = screen.getByRole("dialog", { name: "Discard changes" });
  expect(within(dialog).getByText("Your edits will be lost.")).toBeVisible();
  const userEvent = (await import("@testing-library/user-event")).default;
  await userEvent.click(within(dialog).getByRole("button", { name: "Keep editing" }));
  await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
  expect(cancel).toHaveBeenCalledOnce();
  expect(confirm).toHaveBeenCalledOnce();
});

it("keeps loading, empty and error states in one accessible shell", () => {
  const view = render(<AsyncState status="loading" />);
  expect(screen.getByRole("status")).toBeVisible();
  view.rerender(<AsyncState status="empty" empty="No records" />);
  expect(screen.getByText("No records")).toBeVisible();
  view.rerender(<AsyncState status="error" error="Unable to load" retryLabel="Try again" onRetry={() => undefined} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Unable to load");
  expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
});
