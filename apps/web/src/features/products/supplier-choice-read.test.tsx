import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { SupplierCatalog } from "./supplier-catalog";

const org = "00000000-0000-4000-8000-000000000001";
const foreign = "00000000-0000-4000-8000-000000000002";
const id = "10000000-0000-4000-8000-000000000001";
const timestamp = "2026-10-22T08:00:00Z";
const row = { id, organization_id: org, name: "Farm", lead_time_days: 2, created_at: timestamp };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const cacheKey = ["suppliers", org, "paginated", ""];
const page = (items: unknown) => ({ pages: [{ items }], pageParams: [0] });

class Boundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  render() { return this.state.crashed ? <p>Supplier choices crashed</p> : this.props.children; }
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount(read: (offset: number) => Promise<Response> = async () => json({ items: [row] })) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }] });
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/suppliers")) return read(Number(url.searchParams.get("offset") ?? 0));
    if (url.pathname.endsWith(`/suppliers/${id}`)) return json(row);
    if (url.pathname.endsWith("/supplier-products")) return json({ items: [], next_offset: null });
    if (init?.method === "POST" || init?.method === "PATCH") return json({}, 503);
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<Boundary><QueryClientProvider client={client}><OrganizationContext><SupplierCatalog /></OrganizationContext></QueryClientProvider></Boundary>);
  return { client, fetcher };
}
async function choose() {
  await screen.findByRole("option", { name: "Farm" });
  fireEvent.change(screen.getByLabelText("Catalog supplier"), { target: { value: id } });
  await screen.findByText("No saved terms for this supplier");
}
const retry = () => screen.findByRole("button", { name: "Retry loading suppliers" });

it.each([
  { ...row, organization_id: foreign }, { ...row, id: "not-a-uuid" },
  { ...row, name: "" }, { ...row, lead_time_days: 0.5 }, { ...row, lead_time_days: 366 },
  { ...row, created_at: "invalid" },
])("rejects unsafe supplier HTTP rows before showing their labels and recovers explicitly %j", async (invalid) => {
  let broken = true;
  mount(async () => json({ items: [broken ? invalid : row] }));
  const button = await retry();
  expect(screen.queryByRole("option", { name: "Farm" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Catalog supplier")).toBeDisabled();
  broken = false; fireEvent.click(button);
  expect(await screen.findByRole("option", { name: "Farm" })).toBeVisible();
});

it("rejects duplicate IDs within an HTTP page instead of silently merging them", async () => {
  mount(async () => json({ items: [row, { ...row, name: "Other label for same ID" }] }));
  await retry();
  expect(screen.queryByRole("option", { name: "Farm" })).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "Other label for same ID" })).not.toBeInTheDocument();
});

it.each([
  page(null), page([{ ...row, organization_id: foreign }]), page([{ ...row, id: "bad" }]),
  page([row, row]), { pages: null, pageParams: [0] }, { pages: [{ items: [row] }], pageParams: [20] },
])("contains unsafe raw supplier cache without crashing or showing saved labels (%j)", async (invalid) => {
  const { client } = mount();
  await choose();
  fireEvent.click(await screen.findByRole("button", { name: "Edit supplier details" }));
  fireEvent.change(screen.getByLabelText("Supplier display name"), { target: { value: "Unsaved supplier name" } });
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  await act(async () => { client.setQueryData(cacheKey, invalid); });
  const button = await retry();
  expect(screen.queryByText("Supplier choices crashed")).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /Farm/ })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Catalog supplier")).toBeDisabled();
  fireEvent.click(button);
  await screen.findByRole("option", { name: "Farm" });
  expect(screen.getByLabelText("Catalog supplier")).toHaveValue(id);
  expect(screen.getByLabelText("Supplier display name")).toHaveValue("Unsaved supplier name");
  consoleError.mockRestore();
});

it("rechecks raw supplier cache during a batched selection event", async () => {
  const { client, fetcher } = mount();
  await screen.findByRole("option", { name: "Farm" });
  const select = screen.getByLabelText("Catalog supplier");
  await act(async () => {
    client.setQueryData(cacheKey, page([{ ...row, organization_id: foreign }]));
    fireEvent.change(select, { target: { value: id } });
  });
  await retry();
  expect(fetcher.mock.calls.some(([input]) => String(input).endsWith(`/suppliers/${id}`))).toBe(false);
  expect(screen.queryByRole("region", { name: "Saved supplier terms" })).not.toBeInTheDocument();
});

it("preserves validated earlier choices after an invalid additional HTTP page and retries that offset", async () => {
  let broken = true;
  const rows = Array.from({ length: 25 }, (_, index) => ({ ...row, id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, name: `Farm ${index + 1}` }));
  mount(async (offset) => json({ items: offset === 20 && broken ? [{ ...rows[20], organization_id: foreign }] : rows.slice(offset, offset + 21) }));
  await screen.findByRole("option", { name: "Farm 1" });
  fireEvent.click(screen.getByRole("button", { name: "Load more suppliers" }));
  await screen.findByRole("button", { name: "Retry loading more suppliers" });
  expect(screen.getByRole("option", { name: "Farm 1" })).toBeVisible();
  expect(screen.queryByRole("option", { name: "Farm 21" })).not.toBeInTheDocument();
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry loading more suppliers" }));
  await waitFor(() => expect(screen.getByRole("option", { name: "Farm 25" })).toBeVisible());
});
