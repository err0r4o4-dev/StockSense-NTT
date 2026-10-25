import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { Intelligence } from "./operations";

const organization = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const branch = "00000000-0000-4000-8000-000000000003";
const product = "00000000-0000-4000-8000-000000000004";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function Switch() { const { setOrganizationId } = useOrganization(); return <button onClick={() => setOrganizationId(other)}>Switch organization</button>; }
function mount() {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, currency: "THB" }, { id: other, currency: "JPY" }] });
  const fetcher = vi.fn<typeof fetch>(async input => {
    const url = String(input);
    const items = url.includes("/branches?") ? [{ id: branch, name: "Central" }]
      : url.includes("/products?") ? [{ id: product, name: "Rice" }]
        : url.includes("/risks?") ? [{ forecast_id: product, product_name: "Rice", on_hand_milli: 2000, reserved_milli: 500, projection: { shortage_milli: 1000 } }] : [];
    return new Response(JSON.stringify({ items, next_offset: null }));
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><Switch /><Intelligence view="risks" /></OrganizationContext></QueryClientProvider>);
  return fetcher;
}
async function applyFilters() {
  await waitFor(() => expect(screen.getByLabelText("Branch")).not.toBeDisabled());
  fireEvent.change(screen.getByLabelText("Branch"), { target: { value: branch } });
  fireEvent.change(screen.getByLabelText("Product"), { target: { value: product } });
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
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
});
it("clears applied risk filters when the selected organization changes", async () => {
  const fetcher = mount(); await applyFilters();
  fireEvent.click(screen.getByRole("button", { name: "Switch organization" }));
  expect(await screen.findByText("Select a branch and product to query current risks.")).toBeVisible();
  expect(screen.queryByRole("columnheader", { name: "Shortage" })).not.toBeInTheDocument();
  expect(fetcher.mock.calls.filter(([input]) => String(input).includes("/risks?"))).toHaveLength(1);
});
