import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { SupplierCatalog } from "./supplier-catalog";
import { supplierTermAttemptKey } from "./supplier-term-recovery";

const org = "00000000-0000-4000-8000-000000000001";
const supplier = "10000000-0000-4000-8000-000000000001";
const product = "20000000-0000-4000-8000-000000000001";
const base = { organization_id: org, created_at: "2026-10-22T08:00:00Z", archived_at: null, lifecycle_version: 1 };
const records = { supplier: { ...base, id: supplier, name: "Farm", lead_time_days: 2 }, product: { ...base, id: product, name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null } };
const term = { id: product, organization_id: org, supplier_id: supplier, product_id: product, product_name: "Apple", sku: "APPLE", unit_cost_minor: 125, moq_milli: 2000, pack_milli: 1000 };
const saved = { ...term, unit_cost_minor: 175 };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
type Noun = keyof typeof records;
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); sessionStorage.clear(); });

async function mount(write: () => Promise<Response>, productRead?: () => Promise<Response>) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin", currency: "THB" }] });
  if (!productRead) client.setQueryData(["product", org, product], records.product);
  const current: Record<Noun, object> = { ...records };
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/supplier-products")) return init?.method === "POST" ? write() : json({ items: [term], next_offset: null });
    if (url.pathname.endsWith("/suppliers")) return json({ items: [records.supplier] });
    if (url.pathname.endsWith("/products")) return json({ items: [records.product] });
    if (url.pathname.endsWith(`/suppliers/${supplier}`)) return json(current.supplier);
    if (url.pathname.endsWith(`/products/${product}`)) return productRead ? productRead() : json(current.product);
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  const tree = () => <QueryClientProvider client={client}><OrganizationContext><SupplierCatalog /></OrganizationContext></QueryClientProvider>;
  let view = render(tree());
  const select = async () => {
    await screen.findByRole("option", { name: "Farm" });
    fireEvent.change(screen.getByLabelText("Catalog supplier"), { target: { value: supplier } });
    await screen.findByRole("cell", { name: "APPLE" });
    if (!screen.queryByRole("dialog", { name: "Save product terms" })?.hasAttribute("open")) fireEvent.click(screen.getByRole("button", { name: "Add supplier terms" }));
    await screen.findByRole("option", { name: "Apple (APPLE)" });
  };
  await select();
  return {
    client, fetcher,
    posts: () => fetcher.mock.calls.filter(([, init]) => init?.method === "POST"),
    transition: (noun: Noun, archived: boolean) => {
      current[noun] = { ...records[noun], archived_at: archived ? "2026-10-22T09:00:00Z" : null, lifecycle_version: archived ? 2 : 3 };
      client.setQueryData([noun, org, noun === "supplier" ? supplier : product], current[noun]);
    },
    remount: async () => { view.unmount(); view = render(tree()); await select(); },
  };
}
function fill() {
  fireEvent.change(screen.getByLabelText("Catalog product"), { target: { value: product } });
  for (const [label, value] of [["Unit cost (THB per product unit)", "0001.75"], ["Minimum order (product units)", "2"], ["Pack multiple (product units)", "1"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
const submit = () => fireEvent.submit(screen.getByRole("form", { name: "Save supplier terms" }));

for (const noun of ["supplier", "product"] as const) {
  it(`blocks new terms after ${noun} archive despite an older active choice and preserves drafts through restore`, async () => {
    const fixture = await mount(async () => json(saved));
    fill();
    await act(async () => { fixture.transition(noun, true); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Save supplier terms" })).toBeDisabled());
    submit();
    expect(fixture.posts()).toHaveLength(0);
    expect(fixture.client.getQueryData(supplierTermAttemptKey(org, supplier))).toBeNull();
    await act(async () => { fixture.transition(noun, false); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Save supplier terms" })).toBeEnabled());
    expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  });

  it(`does not freeze a new terms attempt if ${noun} archive reaches live cache before render`, async () => {
    const fixture = await mount(async () => json(saved));
    fill();
    await act(async () => { fixture.transition(noun, true); submit(); });
    expect(fixture.posts()).toHaveLength(0);
    expect(fixture.client.getQueryData(supplierTermAttemptKey(org, supplier))).toBeNull();
  });

  it(`checks active ${noun} again before a queued new terms command sends HTTP`, async () => {
    const fixture = await mount(async () => json(saved));
    fill();
    const unsubscribe = fixture.client.getMutationCache().subscribe((event) => { if (event.type === "added") fixture.transition(noun, true); });
    try {
      await act(async () => { submit(); });
      await waitFor(() => expect(fixture.client.isMutating()).toBe(0));
      expect(fixture.posts()).toHaveLength(0);
    } finally { unsubscribe(); }
  });

  it.each([false, true])(`reconciles original terms body/key after ${noun} archive (remount %s)`, async (remount) => {
    let writes = 0;
    const fixture = await mount(async () => ++writes === 1 ? json({}, 503) : json(saved));
    fill(); submit();
    await screen.findByRole("button", { name: "Retry same supplier terms" });
    await act(async () => { fixture.transition(noun, true); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Save supplier terms" })).toBeDisabled());
    if (remount) await fixture.remount();
    fireEvent.click(await screen.findByRole("button", { name: "Retry same supplier terms" }));
    await waitFor(() => expect(fixture.client.getQueryData(supplierTermAttemptKey(org, supplier))).toBeNull());
    const requests = fixture.posts();
    expect(requests).toHaveLength(2);
    expect(requests[1][1]?.body).toBe(requests[0][1]?.body);
    expect(new Headers(requests[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[0][1]?.headers).get("Idempotency-Key"));
    expect(fixture.client.getQueryData([noun, org, noun === "supplier" ? supplier : product])).toMatchObject({ lifecycle_version: 2, archived_at: "2026-10-22T09:00:00Z" });
  });
}

it.each([{}, { ...records.product, organization_id: supplier }, { ...records.product, id: supplier }])("requires validated selected product detail before creating terms (%j)", async (invalid) => {
  const fixture = await mount(async () => json(saved), async () => json(invalid));
  fill();
  await screen.findByRole("button", { name: "Retry product details" });
  submit();
  expect(fixture.posts()).toHaveLength(0);
  expect(fixture.client.getQueryData(supplierTermAttemptKey(org, supplier))).toBeNull();
});

it("quarantines denied product details across cache replacement/remount until an explicit successful retry", async () => {
  let denied = true;
  const fixture = await mount(async () => json(saved), async () => denied ? json({}, 403) : json(records.product));
  fill();
  await screen.findByRole("button", { name: "Retry product details" });
  await act(async () => { fixture.client.setQueryData(["product", org, product], records.product); });
  await fixture.remount();
  fill(); submit();
  expect(fixture.posts()).toHaveLength(0);
  denied = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry product details" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Save supplier terms" })).toBeEnabled());
  submit();
  await screen.findByText("Supplier terms saved.");
  expect(fixture.posts()).toHaveLength(1);
});

it("requires current product detail for a saved pair absent from active product choices", async () => {
  const fixture = await mount(async () => json(saved));
  await act(async () => { fixture.transition("product", true); fixture.client.setQueryData(["products", org, "paginated"], { pages: [{ items: [] }], pageParams: [0] }); });
  fireEvent.click(screen.getByRole("button", { name: "Edit terms for Apple" }));
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("1.25");
  await waitFor(() => expect(screen.getByRole("button", { name: "Save supplier terms" })).toBeDisabled());
  submit();
  expect(fixture.posts()).toHaveLength(0);
});

it.each([false, true])("does not queue new terms while product detail is fetching or paused, or send automatically on recovery (offline %s)", async (offline) => {
  let held = false;
  let finish!: (value: Response) => void;
  const fixture = await mount(async () => json(saved), async () => held ? new Promise<Response>((resolve) => { finish = resolve; }) : json(records.product));
  fill();
  await waitFor(() => expect(screen.getByRole("button", { name: "Save supplier terms" })).toBeEnabled());
  held = true;
  if (offline) onlineManager.setOnline(false);
  let refresh!: Promise<void>;
  act(() => { refresh = fixture.client.invalidateQueries({ queryKey: ["product", org, product], exact: true }); });
  await waitFor(() => expect(fixture.client.getQueryState(["product", org, product])?.fetchStatus).toBe(offline ? "paused" : "fetching"));
  await act(async () => { submit(); });
  expect(fixture.client.getQueryData(supplierTermAttemptKey(org, supplier))).toBeNull();
  if (offline) act(() => { onlineManager.setOnline(true); });
  await waitFor(() => expect(finish).toBeDefined());
  await act(async () => { finish(json(records.product)); await refresh; });
  await waitFor(() => expect(screen.getByRole("button", { name: "Save supplier terms" })).toBeEnabled());
  expect(fixture.posts()).toHaveLength(0);
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  submit();
  await screen.findByText("Supplier terms saved.");
});
