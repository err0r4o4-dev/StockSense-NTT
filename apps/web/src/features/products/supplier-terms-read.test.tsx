import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { SupplierCatalog } from "./supplier-catalog";

const org = "00000000-0000-4000-8000-000000000001";
const foreign = "00000000-0000-4000-8000-000000000002";
const supplier = "10000000-0000-4000-8000-000000000001";
const row = (index = 1) => ({ id: `20000000-0000-4000-8000-${String(index).padStart(12, "0")}`, product_id: `20000000-0000-4000-8000-${String(index).padStart(12, "0")}`, organization_id: org, supplier_id: supplier, product_name: `Saved product ${index}`, sku: `SKU-${index}`, unit_cost_minor: 125, moq_milli: 2000, pack_milli: 1000 });
const pageRows = Array.from({ length: 20 }, (_, index) => row(index + 1));
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
class Boundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  render() { return this.state.crashed ? <p>Terms rendering crashed</p> : this.props.children; }
}
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); sessionStorage.clear(); });
async function mount(read: (offset: number) => Promise<Response>) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "viewer" }] });
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/supplier-products")) return read(Number(url.searchParams.get("offset") ?? 0));
    if (url.pathname.endsWith("/suppliers")) return json({ items: [{ id: supplier, name: "Farm", organization_id: org, lead_time_days: 2, created_at: "2026-10-22T08:00:00Z" }] });
    if (url.pathname.endsWith("/suppliers/" + supplier)) return json({ id: supplier, organization_id: org, name: "Farm", lead_time_days: 2, created_at: "2026-10-22T08:00:00Z" });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<Boundary><QueryClientProvider client={client}><OrganizationContext><SupplierCatalog /></OrganizationContext></QueryClientProvider></Boundary>);
  await screen.findByRole("option", { name: "Farm" });
  fireEvent.change(screen.getByLabelText("Catalog supplier"), { target: { value: supplier } });
  return { client, fetcher };
}
const view = () => within(screen.getByRole("region", { name: "Saved supplier terms" }));

it.each([
  { items: null, next_offset: null }, {}, { items: [null], next_offset: null },
  { items: [{ ...row(), product_name: {} }], next_offset: null },
  { items: [{ ...row(), organization_id: foreign }], next_offset: null },
  { items: [{ ...row(), supplier_id: foreign }], next_offset: null },
  { items: [{ ...row(), id: supplier }], next_offset: null },
  { items: [{ ...row(), unit_cost_minor: 0.5 }], next_offset: null },
  { items: [row(), row()], next_offset: null },
  { items: [...pageRows, row(21)], next_offset: null },
  { items: [row()], next_offset: -1 }, { items: [row()], next_offset: "20" },
  { items: pageRows, next_offset: 0 }, { items: pageRows, next_offset: 40 },
  { items: [row()], next_offset: 20 }, { items: pageRows, next_offset: 100020 },
])("rejects an invalid saved terms page and recovers explicitly %j", async (payload) => {
  let broken = true;
  await mount(async () => json(broken ? payload : { items: [row()], next_offset: null }));
  const retry = await screen.findByRole("button", { name: "Retry saved supplier terms" });
  expect(screen.queryByText("Terms rendering crashed")).not.toBeInTheDocument();
  await waitFor(() => expect(view().queryByRole("table")).not.toBeInTheDocument());
  expect(view().getByRole("alert")).toHaveTextContent("Unable to load this data");
  expect(screen.getByRole("button", { name: "Next terms page" })).toBeDisabled();
  broken = false;
  fireEvent.click(retry);
  await view().findByRole("cell", { name: "SKU-1" });
});

it("uses validated server paging, refreshes the first page and keeps read-only presentation", async () => {
  const { fetcher } = await mount(async (offset) => json({ items: offset ? [row(21)] : pageRows, next_offset: offset ? null : 20 }));
  await view().findByRole("cell", { name: "SKU-1" });
  fireEvent.click(screen.getByRole("button", { name: "Next terms page" }));
  await view().findByRole("cell", { name: "SKU-21" });
  expect(view().queryByRole("cell", { name: "SKU-1" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Next terms page" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Refresh saved supplier terms" }));
  await view().findByRole("cell", { name: "SKU-1" });
  expect(screen.getByRole("button", { name: "Previous terms page" })).toBeDisabled();
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("limit=20&offset=20"))).toBe(true);
  expect(view().queryByRole("button", { name: /Edit terms/ })).not.toBeInTheDocument();
});

it("conceals saved terms while paused or denied, then recovers without exposing diagnostics", async () => {
  let denied = false;
  const { client } = await mount(async () => denied ? json({ error: { message: "Private diagnostic" } }, 403) : json({ items: [row()], next_offset: null }));
  await view().findByRole("cell", { name: "SKU-1" });
  await act(async () => { onlineManager.setOnline(false); void client.invalidateQueries({ queryKey: ["supplier-products", org, supplier] }); });
  await waitFor(() => expect(view().queryByRole("table")).not.toBeInTheDocument());
  expect(view().getByRole("status")).toHaveTextContent("Loading saved supplier terms");
  denied = true;
  await act(async () => { onlineManager.setOnline(true); await client.refetchQueries({ queryKey: ["supplier-products", org, supplier] }); });
  expect(await view().findByRole("alert")).toHaveTextContent("Permission required");
  await waitFor(() => expect(view().queryByRole("table")).not.toBeInTheDocument());
  expect(screen.queryByText("Private diagnostic")).not.toBeInTheDocument();
  denied = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry saved supplier terms" }));
  await view().findByRole("cell", { name: "SKU-1" });
});

it.each([{ items: null, next_offset: null }, { items: [{ ...row(), organization_id: foreign }], next_offset: null }, { items: [row(), row()], next_offset: null }])("contains malformed shared terms cache before rendering or editing (%j)", async (invalid) => {
  const { client } = await mount(async () => json({ items: [row()], next_offset: null }));
  await view().findByRole("cell", { name: "SKU-1" });
  await act(async () => { client.setQueryData(["supplier-products", org, supplier, 0], invalid); });
  await waitFor(() => expect(view().queryByRole("table")).not.toBeInTheDocument());
  expect(screen.queryByText("Private diagnostic")).not.toBeInTheDocument();
  expect(view().queryByRole("button", { name: /Edit terms/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry saved supplier terms" }));
  await view().findByRole("cell", { name: "SKU-1" });
});
