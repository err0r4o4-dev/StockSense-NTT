import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Component, useState, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { SupplierCatalog } from "./supplier-catalog";

const org = "00000000-0000-4000-8000-000000000001";
const supplier = "10000000-0000-4000-8000-000000000001";
const product = "20000000-0000-4000-8000-000000000001";
const timestamp = "2026-10-22T08:00:00Z";
const supplierRow = { id: supplier, organization_id: org, name: "Farm", lead_time_days: 2, created_at: timestamp };
const productRow = { id: product, organization_id: org, name: "Apples", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null, created_at: timestamp };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
class Boundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  render() { return this.state.crashed ? <p>Product choices crashed</p> : this.props.children; }
}
function Workspace() {
  const [shown, setShown] = useState(true);
  return <><button onClick={() => setShown((value) => !value)}>Toggle catalog workspace</button>{shown && <Boundary><SupplierCatalog /></Boundary>}</>;
}
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); sessionStorage.clear(); });

function mount(productRead: (url: URL) => unknown = () => ({ items: [productRow] }), write: (init: RequestInit) => Promise<Response> = async () => json({}, 503)) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin", currency: "THB" }] });
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/suppliers")) return json({ items: [supplierRow] });
    if (url.pathname.endsWith(`/suppliers/${supplier}`)) return json(supplierRow);
    if (url.pathname.endsWith("/products")) { const result = await productRead(url); return result instanceof Response ? result : json(result); }
    if (url.pathname.endsWith(`/products/${product}`)) return json(productRow);
    if (url.pathname.endsWith("/supplier-products")) return init?.method === "POST" ? write(init) : json({ items: [], next_offset: null });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><Workspace /></OrganizationContext></QueryClientProvider>);
  return { client, fetcher };
}

async function openTerms() {
  await screen.findByRole("option", { name: "Farm" });
  fireEvent.change(screen.getByLabelText("Catalog supplier"), { target: { value: supplier } });
  await screen.findByText("No saved terms for this supplier");
  if (!screen.queryByRole("dialog", { name: "Save product terms" })?.hasAttribute("open")) fireEvent.click(screen.getByRole("button", { name: "Add supplier terms" }));
}

it.each([{ items: null }, { items: [{ ...productRow, organization_id: "00000000-0000-4000-8000-000000000002" }] }, { items: [{ ...productRow, id: "not-a-uuid" }] }, { items: [productRow, productRow] }])("rejects unsafe product choices in supplier terms before exposing labels %j", async (invalid) => {
  let broken = true;
  mount(() => broken ? invalid : { items: [productRow] });
  await openTerms();
  const retry = await screen.findByRole("button", { name: "Retry loading products" });
  expect(screen.queryByRole("option", { name: "Apples (APPLE)" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Catalog product")).toBeDisabled();
  broken = false;
  fireEvent.click(retry);
  expect(await screen.findByRole("option", { name: "Apples (APPLE)" })).toBeVisible();
});

it("keeps validated earlier products after a failed continuation and loads the 21st row only on retry", async () => {
  let broken = true;
  const rows = Array.from({ length: 25 }, (_, index) => ({ ...productRow, id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, name: `Product ${index + 1}` }));
  const { fetcher } = mount((url) => {
    const offset = Number(url.searchParams.get("offset"));
    return offset > 0 && broken ? { items: [{ ...rows[20], organization_id: supplier }] } : { items: rows.slice(offset, offset + 21) };
  });
  await openTerms();
  await screen.findByRole("option", { name: "Product 20 (APPLE)" });
  expect(screen.queryByRole("option", { name: "Product 21 (APPLE)" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Catalog product"), { target: { value: product } });
  fireEvent.click(screen.getByRole("button", { name: "Load more products" }));
  await screen.findByRole("button", { name: "Retry loading more products" });
  expect(screen.getByRole("option", { name: "Product 1 (APPLE)" })).toBeVisible();
  expect(screen.queryByRole("option", { name: "Product 21 (APPLE)" })).not.toBeInTheDocument();
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry loading more products" }));
  await screen.findByRole("option", { name: "Product 25 (APPLE)" });
  expect(screen.queryByRole("button", { name: "Load more products" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Catalog product")).toHaveValue(product);
  const urls = fetcher.mock.calls.filter(([input]) => new URL(String(input), "http://localhost").pathname.endsWith("/products")).map(([input]) => new URL(String(input), "http://localhost").search);
  expect(urls).toEqual(["?limit=21&offset=0", "?limit=21&offset=20", "?limit=21&offset=20"]);
});

it("conceals products during an actually paused refresh and restores the form selection and draft on resume", async () => {
  const { client } = mount();
  await openTerms();
  await screen.findByRole("option", { name: "Apples (APPLE)" });
  fireEvent.change(screen.getByLabelText("Catalog product"), { target: { value: product } });
  fireEvent.change(screen.getByLabelText("Unit cost (THB per product unit)"), { target: { value: "0001.75" } });
  onlineManager.setOnline(false);
  let refresh!: Promise<void>;
  act(() => { refresh = client.invalidateQueries({ queryKey: choiceKey, exact: true }); });
  await waitFor(() => expect(client.getQueryState(choiceKey)?.fetchStatus).toBe("paused"));
  await waitFor(() => expect(screen.queryByRole("option", { name: /Apples/ })).not.toBeInTheDocument());
  expect(screen.getByLabelText("Catalog product")).toBeDisabled();
  act(() => { onlineManager.setOnline(true); });
  await act(async () => { await refresh; });
  await screen.findByRole("option", { name: "Apples (APPLE)" });
  expect(screen.getByLabelText("Catalog product")).toHaveValue(product);
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
});

it("preserves the immutable terms attempt and key through malformed product choices and explicit recovery", async () => {
  let writes = 0;
  const { client, fetcher } = mount(undefined, async (init) => ++writes === 1 ? json({}, 503) : json({ ...JSON.parse(String(init.body)), id: product, organization_id: org }));
  await openTerms();
  await screen.findByRole("option", { name: "Apples (APPLE)" });
  fireEvent.change(screen.getByLabelText("Catalog product"), { target: { value: product } });
  for (const [label, value] of [["Unit cost (THB per product unit)", "0001.75"], ["Minimum order (product units)", "0002"], ["Pack multiple (product units)", "0001"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Save supplier terms" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Save supplier terms" }));
  await screen.findByRole("button", { name: "Retry same supplier terms" });
  await act(async () => { client.setQueryData(choiceKey, { pages: null, pageParams: null }); });
  const readRetry = await screen.findByRole("button", { name: "Retry loading products" });
  expect(readRetry).toBeEnabled();
  await userEvent.click(readRetry);
  await screen.findByRole("option", { name: "Apples (APPLE)" });
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  fireEvent.click(screen.getByRole("button", { name: "Retry same supplier terms" }));
  await screen.findByText("Supplier terms saved.");
  const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
  expect(posts).toHaveLength(2);
  expect(JSON.parse(String(posts[0][1]?.body))).toEqual({ supplier_id: supplier, product_id: product, unit_cost_minor: 175, moq_milli: 2000, pack_milli: 1000 });
  expect(posts[1][1]?.body).toBe(posts[0][1]?.body);
  expect(new Headers(posts[0][1]?.headers).get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});

const choiceKey = ["products", org, "paginated"];
const validCache = { pages: [{ items: [productRow] }], pageParams: [0] };

// These fail if validation only checks individual pages or trusts a stale
// render instead of current cache at the selection boundary.
it.each([
  { pages: null, pageParams: [0] }, { pages: [], pageParams: [] },
  { pages: [{ items: [productRow] }], pageParams: [20] },
  { pages: [{ items: [productRow] }], pageParams: null },
  { pages: [{ items: [productRow] }], pageParams: [0, 20] },
  { pages: [{ items: [productRow] }, { items: [productRow] }], pageParams: [0, 20] },
])("conceals malformed aggregate product cache and recovers without dropping numeric drafts %j", async (invalid) => {
  const { client } = mount();
  await openTerms();
  await screen.findByRole("option", { name: "Apples (APPLE)" });
  fireEvent.change(screen.getByLabelText("Catalog product"), { target: { value: product } });
  fireEvent.change(screen.getByLabelText("Unit cost (THB per product unit)"), { target: { value: "0001.75" } });
  await act(async () => { client.setQueryData(choiceKey, invalid); });
  await screen.findByRole("button", { name: "Retry loading products" });
  expect(screen.queryByText("Product choices crashed")).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /Apples/ })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Catalog product")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading products" }));
  await screen.findByRole("option", { name: "Apples (APPLE)" });
  expect(screen.getByLabelText("Catalog product")).toHaveValue(product);
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
});

it("rejects a product selection batched with a foreign cache replacement", async () => {
  const { client, fetcher } = mount();
  await openTerms();
  await screen.findByRole("option", { name: "Apples (APPLE)" });
  const select = screen.getByLabelText("Catalog product");
  await act(async () => {
    client.setQueryData(choiceKey, { pages: [{ items: [{ ...productRow, organization_id: supplier }] }], pageParams: [0] });
    fireEvent.change(select, { target: { value: product } });
  });
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading products" }));
  await screen.findByRole("option", { name: "Apples (APPLE)" });
  for (const [label, value] of [["Unit cost (THB per product unit)", "1.75"], ["Minimum order (product units)", "2"], ["Pack multiple (product units)", "1"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Save supplier terms" }));
  await screen.findByText("Choose a saved product.");
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
});

it.each([401, 403])("retains product-choice denial after favorable cache and workspace remount until explicit retry (%s)", async (status) => {
  let denied = false;
  const { client } = mount(() => denied ? json({ error: { message: "Private diagnostic" } }, status) : { items: [productRow] });
  await openTerms();
  await screen.findByRole("option", { name: "Apples (APPLE)" });
  denied = true;
  await act(async () => { await client.invalidateQueries({ queryKey: choiceKey, exact: true }); });
  await screen.findByRole("button", { name: "Retry loading products" });
  await act(async () => { client.setQueryData(choiceKey, validCache); });
  expect(screen.getByLabelText("Catalog product")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Toggle catalog workspace" }));
  fireEvent.click(screen.getByRole("button", { name: "Toggle catalog workspace" }));
  await openTerms();
  expect(screen.getByLabelText("Catalog product")).toBeDisabled();
  expect(screen.queryByRole("option", { name: /Apples/ })).not.toBeInTheDocument();
  denied = false;
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading products" }));
  await screen.findByRole("option", { name: "Apples (APPLE)" });
});

it("contains an unsafe shared product cache before rendering or selecting a supplier term", async () => {
  const { client } = mount();
  await openTerms();
  await screen.findByRole("option", { name: "Apples (APPLE)" });
  await act(async () => { client.setQueryData(["products", org, "paginated"], { pages: [{ items: null }], pageParams: [0] }); });
  await waitFor(() => expect(screen.queryByRole("option", { name: "Apples (APPLE)" })).not.toBeInTheDocument());
  expect(screen.getByLabelText("Catalog product")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading products" }));
  expect(await screen.findByRole("option", { name: "Apples (APPLE)" })).toBeVisible();
});
