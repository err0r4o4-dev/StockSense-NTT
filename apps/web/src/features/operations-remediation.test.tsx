import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { MemoryRouter } from "react-router-dom";
import { Intelligence } from "./operations";

const organization = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const branch = "00000000-0000-4000-8000-000000000003";
const product = "00000000-0000-4000-8000-000000000004";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function Switch() { const { setOrganizationId } = useOrganization(); return <button onClick={() => setOrganizationId(other)}>Switch organization</button>; }
function mount(path?: string) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, currency: "THB" }, { id: other, currency: "JPY" }] });
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    const items = url.includes("/branches?") ? [{ id: branch, name: "Central" }]
      : url.includes("/products?") ? [{ id: product, name: "Rice" }]
        : url.includes("/stock-health?") && new Headers(init?.headers).get("X-Organization-ID") === organization ? [{ branch_id: branch, product_id: product, sku: "RICE", product_name: "Rice", branch_name: "Central", severity: "critical", reason: "Projected stockout", on_hand_milli: 2000, reserved_milli: 500, available_milli: 1500, safety_stock_milli: 1000, assessment_basis: "forecast", evaluated_at: "2026-10-25T00:00:00Z", projection: { daily_milli: [-1000], first_stockout_day: 0, ending_milli: -1000, safety_stock_milli: 1000, shortage_milli: 1000 } }] : [];
    return new Response(JSON.stringify({ items, next_offset: null, summary: { critical_stock_count: items.length, warning_stock_count: 0, healthy_stock_count: 0, unknown_stock_count: 0, low_stock_count: items.length, stock_pair_count: items.length } }));
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><Switch />{path ? <MemoryRouter initialEntries={[path]}><Intelligence view="risks" /></MemoryRouter> : <Intelligence view="risks" />}</OrganizationContext></QueryClientProvider>);
  return fetcher;
}
async function applyFilters() {
  await waitFor(() => expect(screen.getByLabelText("Branch")).not.toBeDisabled());
  fireEvent.change(screen.getByLabelText("Branch"), { target: { value: branch } });
  fireEvent.change(screen.getByLabelText("Product"), { target: { value: product } });
  await screen.findByRole("columnheader", { name: "Shortage" });
}
it("shows server risk quantities without calculating sellable stock in the browser", async () => {
  mount(); await applyFilters();
  const table = screen.getByRole("columnheader", { name: "Shortage" }).closest("table")!;
  expect(within(table).getByRole("columnheader", { name: "On hand" })).toBeVisible();
  expect(within(table).getByRole("columnheader", { name: "Reserved" })).toBeVisible();
  expect(within(table).queryByRole("columnheader", { name: "Available" })).not.toBeInTheDocument();
  expect(within(table).getByRole("cell", { name: "2" })).toBeVisible();
  expect(within(table).getByRole("cell", { name: "0.5" })).toBeVisible();
  expect(within(table).getByText("Critical")).toBeVisible();
  expect(within(table).getByLabelText("Critical stock risk")).toBeVisible();
});
it("clears applied risk filters when the selected organization changes", async () => {
  const fetcher = mount(); await applyFilters();
  fireEvent.click(screen.getByRole("button", { name: "Switch organization" }));
  expect(await screen.findByText("No stock or forecast records match these filters.")).toBeVisible();
  expect(screen.queryByRole("columnheader", { name: "Shortage" })).not.toBeInTheDocument();
  expect(fetcher.mock.calls.some(([input, init]) => String(input).includes("/stock-health?limit=20&offset=0") && !String(input).includes("branch_id") && new Headers(init?.headers).get("X-Organization-ID") === other)).toBe(true);
});

it("retains notification branch/product selections while reference choices load", async () => {
 mount(`/intelligence/risks?branch_id=${branch}&product_id=${product}`);
 await waitFor(() => expect(screen.getByLabelText("Branch")).not.toBeDisabled());
 expect(screen.getByLabelText("Branch")).toHaveValue(branch);
 expect(screen.getByLabelText("Product")).toHaveValue(product);
});
