import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { StockAlerts } from "./stock-alerts";

const org = "00000000-0000-4000-8000-000000000001";
const branch = "00000000-0000-4000-8000-000000000002";
const product = "00000000-0000-4000-8000-000000000003";
const alert = "00000000-0000-4000-8000-000000000004";
const snapshot = { branch_id: branch, branch_name: "Central", product_id: product, product_name: "Rice", sku: "RICE", on_hand_milli: 0, reserved_milli: 0, available_milli: 0, safety_stock_milli: 1000, severity: "critical", reason: "No stock is available after reservations.", assessment_basis: "current_stock", evaluated_at: "2026-10-25T00:00:00Z" };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function mount(organizationId = org) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><StockAlerts key={organizationId} organizationId={organizationId} /></QueryClientProvider></MemoryRouter>);
  return client;
}
function fixture() {
  let acknowledged = false;
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith("/acknowledge")) { acknowledged = true; return Response.json({ alert_id: alert }); }
    return Response.json({ items: [{ id: alert, organization_id: org, branch_id: branch, product_id: product, severity: "critical", snapshot, created_at: snapshot.evaluated_at, resolved_at: null, resolution: null, acknowledged_at: acknowledged ? snapshot.evaluated_at : null }], unread_count: acknowledged ? 0 : 1, next_offset: null });
  });
  vi.stubGlobal("fetch", fetcher); return fetcher;
}
it("links persisted alerts to the exact product and branch and acknowledges them", async () => {
  const fetcher = fixture(); mount();
  await userEvent.click(await screen.findByRole("button", { name: "Notifications (1)" }));
  const link = await screen.findByRole("link", { name: /Rice Critical/ });
  expect(link).toHaveAttribute("href", `/intelligence/risks?branch_id=${branch}&product_id=${product}`);
  await userEvent.click(screen.getByRole("button", { name: "Acknowledge" }));
  expect(await screen.findByText("Acknowledged")).toBeVisible();
  expect(screen.getByRole("button", { name: "Notifications" })).toBeVisible();
  const call = fetcher.mock.calls.find(([input]) => String(input).endsWith("/acknowledge"))!;
  expect(new Headers(call[1]?.headers).get("Idempotency-Key")).toBeTruthy();
  expect(fetcher.mock.calls.filter(([input]) => String(input).endsWith("/evaluate"))).toHaveLength(1);
});
it("restores focus to the bell on Escape", async () => {
  fixture(); mount();
  const bell = await screen.findByRole("button", { name: "Notifications (1)" });
  await userEvent.click(bell);
  expect(screen.getByRole("heading", { name: "Stock notifications" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  expect(bell).toHaveFocus();
  expect(screen.queryByRole("region", { name: "Stock notifications" })).not.toBeInTheDocument();
});
it("shows a retry state and conceals previously cached alerts when access fails", async () => {
  const fetcher = fixture(); const client = mount();
  await userEvent.click(await screen.findByRole("button", { name: "Notifications (1)" }));
  await screen.findByText("Rice");
  fetcher.mockImplementation(async () => Response.json({ error: { code: "forbidden" } }, { status: 403 }));
  await client.invalidateQueries({ queryKey: ["stock-alerts", org] });
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry notifications" })).toBeVisible());
  expect(screen.queryByText("Rice")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Notifications (1)" })).not.toBeInTheDocument();
});
it("rejects a notification snapshot belonging to another organization", async () => {
  fixture(); mount("00000000-0000-4000-8000-000000000099");
  await userEvent.click(screen.getByRole("button", { name: "Notifications" }));
  expect(await screen.findByRole("button", { name: "Retry notifications" })).toBeVisible();
  expect(screen.queryByText("Rice")).not.toBeInTheDocument();
});
it("asks for an organization without fetching or loading forever", async () => {
  const fetcher = fixture(); mount("");
  await userEvent.click(screen.getByRole("button", { name: "Notifications" }));
  expect(screen.getByText("Select an organization to view stock alerts.")).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});
