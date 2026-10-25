import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { ProductMetadata } from "./product-metadata";

const org = "00000000-0000-4000-8000-000000000001";
const foreign = "00000000-0000-4000-8000-000000000002";
const id = "10000000-0000-4000-8000-000000000001";
const otherID = "10000000-0000-4000-8000-000000000002";
const category = "20000000-0000-4000-8000-000000000001";
const timestamp = "2026-10-22T08:00:00Z";
const row = { id, organization_id: org, name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null, created_at: timestamp };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
class Boundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  render() { return this.state.crashed ? <p>Selection rendering crashed</p> : this.props.children; }
}
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); sessionStorage.clear(); });
async function mount(list: (url: URL) => Promise<Response> = async () => json({ items: [row] }), detail: () => Promise<Response> = async () => json(row), write: (init: RequestInit) => Promise<Response> = async () => json({}, 503)) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }] });
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    const path = url.pathname;
    if (init?.method === "POST" || init?.method === "PATCH") return write(init);
    if (path.endsWith("/products")) return list(url);
    if (path.endsWith(`/products/${id}`)) return detail();
    if (path.endsWith("/product-categories")) return json({ items: [{ id: category, organization_id: org, name: "Pantry", created_at: timestamp, updated_at: timestamp }] });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<Boundary><QueryClientProvider client={client}><OrganizationContext><ProductMetadata /></OrganizationContext></QueryClientProvider></Boundary>);
  return { client, fetcher };
}
const listKey = ["products", org, "metadata", "", 0];
const detailKey = ["product", org, id];
async function choose() {
  await screen.findByRole("option", { name: "Apple (APPLE)" });
  fireEvent.change(screen.getByLabelText("Product"), { target: { value: id } });
}
async function openAction(title: string, trigger: string) {
  if (!screen.queryByRole("dialog", { name: title })?.hasAttribute("open")) fireEvent.click(await screen.findByRole("button", { name: trigger }));
}
const retry = (source: "list" | "detail") => screen.findByRole("button", { name: source === "list" ? "Retry products" : "Retry selected product" });

it.each([
  { items: null }, { items: [{ ...row, organization_id: foreign }] }, { items: [{ ...row, id: "bad-id" }] },
  { items: [row, row] }, { items: [{ ...row, category_id: "bad-category" }] }, { items: [{ ...row, safety_stock_milli: 0.5 }] },
  { items: Array.from({ length: 22 }, (_, i) => ({ ...row, id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}` })) },
])("rejects unsafe product chooser HTTP pages and recovers explicitly (%j)", async (invalid) => {
  let broken = true;
  await mount(async () => json(broken ? invalid : { items: [row] }));
  const button = await retry("list");
  expect(screen.queryByText("Selection rendering crashed")).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "Apple (APPLE)" })).not.toBeInTheDocument();
  broken = false; fireEvent.click(button);
  await screen.findByRole("option", { name: "Apple (APPLE)" });
});

it.each([{}, { ...row, organization_id: foreign }, { ...row, id: otherID }, { ...row, category_id: "invalid" }])("rejects mismatched selected product HTTP details before exposing metadata writes (%j)", async (invalid) => {
  let broken = true;
  await mount(undefined, async () => json(broken ? invalid : row));
  await choose();
  const button = await retry("detail");
  expect(screen.queryByLabelText("Category")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Barcode")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Unit name")).not.toBeInTheDocument();
  broken = false; fireEvent.click(button);
  expect(await screen.findByLabelText("Barcode")).toBeEnabled();
});

for (const source of ["list", "detail"] as const) {
  const key = source === "list" ? listKey : detailKey;
  it(`contains unsafe ${source} shared cache without discarding open metadata and identity drafts`, async () => {
    const { client } = await mount();
    await choose();
    fireEvent.click(await screen.findByRole("button", { name: "Edit product details" }));
    fireEvent.change(screen.getByLabelText("Product display name"), { target: { value: "My identity draft" } });
    fireEvent.change(screen.getByLabelText("Barcode"), { target: { value: "000456" } });
    fireEvent.change(screen.getByLabelText("Unit name"), { target: { value: " crate " } });
    fireEvent.change(screen.getByLabelText("Conversion (product units)"), { target: { value: "00024" } });
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: category } });
    await act(async () => { client.setQueryData(key, source === "list" ? { items: null } : { ...row, organization_id: foreign }); });
    await retry(source);
    expect(screen.queryByText("Selection rendering crashed")).not.toBeInTheDocument();
    for (const label of ["Product display name", "Barcode", "Unit name", "Category"]) expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    fireEvent.click(await retry(source));
    expect(await screen.findByLabelText("Product display name")).toHaveValue("My identity draft");
    expect(screen.getByLabelText("Barcode")).toHaveValue("000456");
    expect(screen.getByLabelText("Unit name")).toHaveValue(" crate ");
    expect(screen.getByLabelText("Conversion (product units)")).toHaveValue("00024");
    expect(screen.getByLabelText("Category")).toHaveValue(category);
  });

  it.each([false, true])(`conceals selected metadata during pending/paused ${source} refresh without losing the draft (%s)`, async (offline) => {
    let held = false; let finish!: (response: Response) => void;
    const read = async () => held ? new Promise<Response>((resolve) => { finish = resolve; }) : json(source === "list" ? { items: [row] } : row);
    const { client } = await mount(source === "list" ? read : undefined, source === "detail" ? read : undefined);
    await choose();
    fireEvent.change(await screen.findByLabelText("Barcode"), { target: { value: "000456" } });
    held = true;
    if (offline) onlineManager.setOnline(false);
    let pending!: Promise<void>;
    act(() => { pending = client.invalidateQueries({ queryKey: key, exact: true }); });
    await waitFor(() => expect(client.getQueryState(key)?.fetchStatus).toBe(offline ? "paused" : "fetching"));
    await waitFor(() => expect(screen.queryByLabelText("Barcode")).not.toBeInTheDocument());
    if (offline) act(() => { onlineManager.setOnline(true); });
    await waitFor(() => expect(finish).toBeDefined());
    await act(async () => { finish(json(source === "list" ? { items: [row] } : row)); await pending; });
    expect(await screen.findByLabelText("Barcode")).toHaveValue("000456");
  });

  it.each([401, 403])(`keeps ${source} read denial quarantined after favorable cache updates until explicit retry (%s)`, async (status) => {
    let denied = false;
    const read = async () => denied ? json({ error: { code: "forbidden", message: "Private diagnostic" } }, status) : json(source === "list" ? { items: [row] } : row);
    const { client } = await mount(source === "list" ? read : undefined, source === "detail" ? read : undefined);
    await choose();
    fireEvent.change(await screen.findByLabelText("Barcode"), { target: { value: "000456" } });
    denied = true;
    await act(async () => { await client.invalidateQueries({ queryKey: key, exact: true }); });
    await retry(source);
    await act(async () => { client.setQueryData(key, source === "list" ? { items: [row] } : row); });
    expect(screen.queryByLabelText("Barcode")).not.toBeInTheDocument();
    expect(screen.queryByText("Private diagnostic")).not.toBeInTheDocument();
    denied = false; fireEvent.click(await retry(source));
    expect(await screen.findByLabelText("Barcode")).toHaveValue("000456");
  });

  it(`checks live ${source} cache before a batched metadata submit`, async () => {
    const { client, fetcher } = await mount();
    await choose();
    await openAction("Add barcode", "Add barcode");
    fireEvent.change(await screen.findByLabelText("Barcode"), { target: { value: "000456" } });
    const form = screen.getByRole("form", { name: "Add barcode" });
    act(() => { client.setQueryData(key, source === "list" ? { items: null } : { ...row, organization_id: foreign }); fireEvent.submit(form); });
    await retry(source);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });

  it.each(["category", "unit", "identity"] as const)(`checks live ${source} cache before a batched %s submit`, async (kind) => {
    const { client, fetcher } = await mount();
    await choose();
    if (kind === "category") { await openAction("Category assignment", "Assign category"); fireEvent.change(screen.getByLabelText("Category"), { target: { value: category } }); }
    if (kind === "unit") {
      await openAction("Add unit", "Add unit");
      fireEvent.change(screen.getByLabelText("Unit name"), { target: { value: "crate" } });
      fireEvent.change(screen.getByLabelText("Conversion (product units)"), { target: { value: "24000" } });
    }
    if (kind === "identity") {
      fireEvent.click(await screen.findByRole("button", { name: "Edit product details" }));
      fireEvent.change(screen.getByLabelText("Product display name"), { target: { value: "Revised name" } });
    }
    const form = screen.getByRole("form", { name: kind === "category" ? "Category assignment" : kind === "unit" ? "Add unit" : "Edit product details" });
    act(() => { client.setQueryData(key, source === "list" ? { items: null } : { ...row, organization_id: foreign }); fireEvent.submit(form); });
    await retry(source);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST" || init?.method === "PATCH")).toHaveLength(0);
  });

  it(`preserves the original barcode attempt after late success during an unreadable ${source} snapshot`, async () => {
    let held = false; let writes = 0; let finish!: (response: Response) => void;
    const saved = { id: category, organization_id: org, product_id: id, created_at: timestamp, barcode: "000456" };
    const read = async () => held ? json({ error: { code: "forbidden" } }, 403) : json(source === "list" ? { items: [row] } : row);
    const { client, fetcher } = await mount(source === "list" ? read : undefined, source === "detail" ? read : undefined, async () => ++writes === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(saved));
    await choose();
    await openAction("Add barcode", "Add barcode");
    fireEvent.change(await screen.findByLabelText("Barcode"), { target: { value: "000456" } });
    fireEvent.click(screen.getByRole("button", { name: "Add barcode" }));
    await waitFor(() => expect(finish).toBeDefined()); held = true;
    await act(async () => { await client.invalidateQueries({ queryKey: key, exact: true }); });
    await retry(source);
    await act(async () => { finish(json(saved)); });
    expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
    held = false; fireEvent.click(await retry(source));
    expect(await screen.findByLabelText("Barcode")).toHaveValue("000456");
    fireEvent.click(await screen.findByRole("button", { name: "Retry same barcode creation" }));
    expect(await screen.findAllByText("Saved. The server returned the persisted metadata.")).not.toHaveLength(0);
    const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts[1][1]?.body).toBe(posts[0][1]?.body);
    expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
  });
}

it("rechecks the live product page before accepting a stale selection event", async () => {
  const { client, fetcher } = await mount();
  await screen.findByRole("option", { name: "Apple (APPLE)" });
  const select = screen.getByLabelText("Product");
  act(() => { client.setQueryData(listKey, { items: [{ ...row, organization_id: foreign }] }); fireEvent.change(select, { target: { value: id } }); });
  await retry("list");
  expect(screen.queryByLabelText("Barcode")).not.toBeInTheDocument();
  expect(fetcher.mock.calls.some(([url]) => String(url).endsWith(`/products/${id}`))).toBe(false);
});

it("keeps the selected product and mounted drafts through changed and cleared searches", async () => {
  await mount(async (url) => json({ items: url.searchParams.get("search") ? [] : [row] }));
  await choose();
  fireEvent.change(await screen.findByLabelText("Barcode"), { target: { value: "000456" } });
  fireEvent.change(screen.getByLabelText("Search products"), { target: { value: "No match" } });
  await screen.findByText("No products match this server search.");
  expect(await screen.findByLabelText("Barcode")).toHaveValue("000456");
  expect(screen.getByLabelText("Product")).toHaveValue(id);
  expect(screen.getByRole("option", { name: "Apple (APPLE) · selected outside these results" })).toBeVisible();
  fireEvent.change(screen.getByLabelText("Search products"), { target: { value: "" } });
  await screen.findByRole("option", { name: "Apple (APPLE)" });
  expect(screen.getByLabelText("Barcode")).toHaveValue("000456");
});

it("changing product search cannot clear denied-read quarantine or replace a hidden draft", async () => {
  let denied = false;
  const { client } = await mount(async (url) => denied ? json({ error: { code: "forbidden" } }, 403) : json({ items: url.searchParams.get("search") ? [] : [row] }));
  await choose();
  fireEvent.change(await screen.findByLabelText("Barcode"), { target: { value: "000456" } });
  denied = true;
  await act(async () => { await client.invalidateQueries({ queryKey: listKey, exact: true }); });
  await retry("list"); denied = false;
  fireEvent.change(screen.getByLabelText("Search products"), { target: { value: "No match" } });
  await retry("list");
  expect(screen.queryByLabelText("Barcode")).not.toBeInTheDocument();
  fireEvent.click(await retry("list"));
  expect(await screen.findByLabelText("Barcode")).toHaveValue("000456");
  expect(screen.getByLabelText("Product")).toHaveValue(id);
});

it("does not expose an unvalidated selected-product fallback outside the current page", async () => {
  const { client } = await mount();
  await choose(); await screen.findByLabelText("Barcode");
  await act(async () => {
    client.setQueryData(listKey, { items: [] });
    client.setQueryData(detailKey, { ...row, organization_id: foreign, name: "Other tenant private name" });
  });
  await retry("detail");
  expect(screen.queryByRole("option", { name: /Other tenant private name/ })).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Barcode")).not.toBeInTheDocument();
  fireEvent.click(await retry("detail"));
  expect(await screen.findByLabelText("Barcode")).toBeEnabled();
  expect(screen.getByLabelText("Product")).toHaveValue(id);
});
