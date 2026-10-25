import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { I18nProvider, useI18n } from "../../i18n/provider";
import { SupplierCatalog } from "./supplier-catalog";

const org = "00000000-0000-4000-8000-000000000001";
const otherOrg = "00000000-0000-4000-8000-000000000002";
const product = "20000000-0000-4000-8000-000000000001";
const suppliers = Array.from({ length: 45 }, (_, index) => ({ id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, organization_id: org, name: `Farm ${index + 1}`, lead_time_days: 2, created_at: "2026-10-22T08:00:00Z" }));
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
type Read = (url: URL, init?: RequestInit) => Promise<Response>;
function Controls() {
  const { setOrganizationId } = useOrganization();
  const { setLocale } = useI18n();
  return <><button onClick={() => setOrganizationId(otherOrg)}>Switch tenant</button><button onClick={() => setLocale("th")}>Thai</button></>;
}
function mount(read: Read, save: (init: RequestInit) => Promise<Response> = async () => json({}, 503), role = "organization_admin") {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role, currency: "THB" }, { id: otherOrg, role }] });
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/suppliers")) return read(url, init);
    const supplier = suppliers.find((row) => url.pathname.endsWith(`/suppliers/${row.id}`));
    if (supplier) return json({ ...supplier, created_at: "2026-10-22T08:00:00Z" });
    if (url.pathname.endsWith("/supplier-products")) return init?.method === "POST" ? save(init) : json({ items: [], next_offset: null });
    if (url.pathname.endsWith("/products")) return json({ items: [{ id: product, organization_id: org, created_at: "2026-10-22T08:00:00Z", name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null }] });
    if (url.pathname.endsWith(`/products/${product}`)) return json({ id: product, organization_id: org, created_at: "2026-10-22T08:00:00Z", name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null });
    if (url.pathname.endsWith("/organizations")) return json({ items: [{ id: org, role, currency: "THB" }, { id: otherOrg, role }] });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<I18nProvider initialLocale="en"><QueryClientProvider client={client}><OrganizationContext><Controls /><SupplierCatalog /></OrganizationContext></QueryClientProvider></I18nProvider>);
  return { client, fetcher };
}
const view = () => within(screen.getByRole("region", { name: "Supplier catalog terms" }));
it("automatically searches suppliers while preserving the selected supplier and unsaved terms", async () => {
  const { fetcher } = mount(async (url) => json({ items: url.searchParams.has("search") ? [suppliers[1]] : suppliers.slice(0, 2) }));
  await choose();
  await fillTerms();
  const input = screen.getByLabelText("Find a catalog supplier");
  fireEvent.change(input, { target: { value: "  ฟาร์ม_%  " } });
  await view().findByRole("option", { name: "Farm 1 (saved)" });
  expect(view().getByLabelText("Catalog supplier")).toHaveValue(suppliers[0].id);
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  expect(new URL(String(fetcher.mock.calls.find(([url]) => String(url).includes("search="))?.[0]), "http://localhost").searchParams.get("search")).toBe("ฟาร์ม_%");
});

function search(value: string) {
  fireEvent.change(screen.getByLabelText("Find a catalog supplier"), { target: { value } });
  fireEvent.submit(screen.getByLabelText("Find a catalog supplier").closest("form")!);
}
async function choose(index = 0) {
  await view().findByRole("option", { name: suppliers[index].name });
  fireEvent.change(view().getByLabelText("Catalog supplier"), { target: { value: suppliers[index].id } });
  await view().findByText("No saved terms for this supplier");
}
async function fillTerms() {
  if (!screen.queryByRole("dialog", { name: "Save product terms" })?.hasAttribute("open")) fireEvent.click(view().getByRole("button", { name: "Add supplier terms" }));
  await screen.findByRole("option", { name: "Apple (APPLE)" });
  fireEvent.change(screen.getByLabelText("Catalog product"), { target: { value: product } });
  for (const [label, value] of [["Unit cost (THB per product unit)", "0001.75"], ["Minimum order (product units)", "2"], ["Pack multiple (product units)", "1"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

it("submits literal server search, starts its pages at zero and preserves selected supplier and both drafts", async () => {
  const requests: string[] = [];
  mount(async (url) => {
    requests.push(url.pathname + url.search);
    const offset = Number(url.searchParams.get("offset"));
    return json({ items: (url.searchParams.has("search") ? suppliers.slice(0, 25) : suppliers).slice(offset, offset + 21) });
  });
  await view().findByRole("option", { name: "Farm 1" });
  fireEvent.click(await view().findByRole("button", { name: "Load more suppliers" }));
  await choose(24);
  await fillTerms();
  fireEvent.click(screen.getByText("Edit supplier details"));
  fireEvent.change(await screen.findByLabelText("Supplier display name"), { target: { value: "Unsaved name" } });
  const term = "ฟาร์ม %_\\&+";
  fireEvent.change(screen.getByLabelText("Find a catalog supplier"), { target: { value: `  ${term}  ` } });
  expect(requests).toHaveLength(2);
  fireEvent.submit(screen.getByLabelText("Find a catalog supplier").closest("form")!);
  await view().findByRole("option", { name: "Farm 25 (saved)" });
  expect(requests[2]).toBe("/api/v1/suppliers?limit=21&offset=0&search=%E0%B8%9F%E0%B8%B2%E0%B8%A3%E0%B9%8C%E0%B8%A1%20%25_%5C%26%2B");
  expect(view().getByLabelText("Catalog supplier")).toHaveValue(suppliers[24].id);
  expect(view().getByLabelText("Supplier display name")).toHaveValue("Unsaved name");
  expect(view().getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  fireEvent.click(await view().findByRole("button", { name: "Load more suppliers" }));
  await view().findByRole("option", { name: "Farm 25" });
  expect(requests[3]).toContain("offset=20&search=");
  expect(view().queryByRole("option", { name: "Farm 25 (saved)" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  await waitFor(() => expect(requests).toHaveLength(5));
  expect(requests[4]).toBe("/api/v1/suppliers?limit=21&offset=0");
  await view().findByRole("option", { name: "Farm 25 (saved)" });
  expect(view().getByLabelText("Catalog supplier")).toHaveValue(suppliers[24].id);
  expect(view().getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
});

it("keeps a selected supplier through empty search results and permits explicitly clearing selection", async () => {
  mount(async (url) => json({ items: url.searchParams.has("search") ? [] : suppliers.slice(0, 1) }));
  await choose();
  search("Missing");
  await view().findByRole("option", { name: "Farm 1 (saved)" });
  await waitFor(() => expect(view().getByLabelText("Catalog supplier")).toBeEnabled());
  expect(view().getByLabelText("Catalog supplier")).toHaveValue(suppliers[0].id);
  fireEvent.change(view().getByLabelText("Catalog supplier"), { target: { value: "" } });
  expect(view().queryByRole("region", { name: "Saved supplier terms" })).not.toBeInTheDocument();
});

it("validates Unicode search length before requesting and supports read-only catalog browsing", async () => {
  const requests: string[] = [];
  mount(async (url) => { requests.push(url.search); return json({ items: suppliers.slice(0, 1) }); }, undefined, "viewer");
  await choose();
  search("🙂".repeat(201));
  expect(await screen.findByRole("alert")).toHaveTextContent("Use at most 200 characters for supplier search.");
  expect(requests).toHaveLength(1);
  search("🙂".repeat(200));
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(new URLSearchParams(requests[1]).get("search")).toHaveLength(400);
  expect(view().queryByRole("form", { name: "Save supplier terms" })).not.toBeInTheDocument();
});

it.each([401, 403])("search cannot reveal cached or saved choice names after denial until explicit successful refresh (%s)", async (status) => {
  let denied = false;
  const { client } = mount(async (url) => denied ? json({ error: { message: "Private diagnostic" } }, status) : json({ items: url.searchParams.has("search") ? [] : suppliers.slice(0, 1) }));
  await choose();
  denied = true;
  await act(async () => { await client.invalidateQueries({ queryKey: ["suppliers", org, "paginated"] }); });
  await view().findByRole("button", { name: "Retry loading suppliers" });
  search("Other");
  expect(view().getByLabelText("Catalog supplier")).toBeDisabled();
  expect(view().queryByRole("option", { name: /Farm 1/ })).not.toBeInTheDocument();
  denied = false;
  search("Another");
  expect(view().getByLabelText("Catalog supplier")).toBeDisabled();
  expect(view().queryByRole("option", { name: /Farm 1/ })).not.toBeInTheDocument();
  fireEvent.click(view().getByRole("button", { name: "Retry loading suppliers" }));
  await view().findByRole("option", { name: "Farm 1 (saved)" });
  expect(view().getByLabelText("Catalog supplier")).toHaveValue(suppliers[0].id);
});

it("cancels superseded searches, ignores late results and resets search/selection for a new tenant", async () => {
  let signal: AbortSignal | null | undefined;
  let finish!: (response: Response) => void;
  const requests: { search: string | null; org: string | null }[] = [];
  mount(async (url, init) => {
    const tenant = new Headers(init?.headers).get("X-Organization-ID");
    requests.push({ search: url.searchParams.get("search"), org: tenant });
    if (url.searchParams.get("search") === "Slow") { signal = init?.signal; return new Promise<Response>((resolve) => { finish = resolve; }); }
    return json({ items: tenant === otherOrg ? [{ ...suppliers[0], id: otherOrg, organization_id: otherOrg, name: "Other tenant" }] : suppliers.slice(0, 1) });
  });
  await choose();
  search("Slow");
  await waitFor(() => expect(finish).toBeDefined());
  search("Fast");
  await waitFor(() => expect(signal?.aborted).toBe(true));
  await act(async () => { finish(json({ items: [{ ...suppliers[1], name: "Late private result" }] })); });
  expect(view().queryByRole("option", { name: "Late private result" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Switch tenant" }));
  await view().findByRole("option", { name: "Other tenant" });
  expect(screen.getByLabelText("Find a catalog supplier")).toHaveValue("");
  expect(view().getByLabelText("Catalog supplier")).toHaveValue("");
  expect(view().queryByRole("option", { name: /Farm 1/ })).not.toBeInTheDocument();
  expect(requests.at(-1)).toEqual({ search: null, org: otherOrg });
});

it("search and clear preserve an uncertain replacement and its original body/key for retry", async () => {
  let saves = 0;
  const { fetcher } = mount(async (url) => json({ items: url.searchParams.has("search") ? [] : suppliers.slice(0, 1) }), async (init) => ++saves === 1 ? json({}, 503) : json({ ...JSON.parse(String(init.body)), id: product, organization_id: org }));
  await choose();
  await fillTerms();
  await waitFor(() => expect(view().getByRole("button", { name: "Save supplier terms" })).toBeEnabled());
  fireEvent.click(view().getByRole("button", { name: "Save supplier terms" }));
  await view().findByRole("button", { name: "Retry same supplier terms" });
  search("Missing");
  await view().findByRole("option", { name: "Farm 1 (saved)" });
  expect(view().getByLabelText("Unit cost (THB per product unit)")).toBeDisabled();
  expect(view().getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  await view().findByRole("option", { name: "Farm 1" });
  fireEvent.click(view().getByRole("button", { name: "Retry same supplier terms" }));
  await view().findByText("Supplier terms saved.");
  const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
  expect(posts).toHaveLength(2);
  expect(posts[1][1]?.body).toBe(posts[0][1]?.body);
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});

it("switches locale without losing the applied search or issuing a different request", async () => {
  const requests: string[] = [];
  mount(async (url) => { requests.push(url.search); return json({ items: suppliers.slice(0, 1) }); });
  await choose();
  search("Farm");
  await waitFor(() => expect(requests).toHaveLength(2));
  fireEvent.click(screen.getByRole("button", { name: "Thai" }));
  expect(screen.getByLabelText("ค้นหาผู้จำหน่ายในแค็ตตาล็อก")).toHaveValue("Farm");
  expect(screen.queryByRole("button", { name: "ค้นหาและกรอง" })).not.toBeInTheDocument();
  expect(requests).toHaveLength(2);
});

it("uses the shared field and conditional clear action for supplier search", async () => {
  mount(async () => json({ items: suppliers.slice(0, 1) }));
  const form = screen.getByLabelText("Find a catalog supplier").closest("form");
  expect(form).not.toBeNull();
  expect(form?.querySelector(".field input[type=search]")).not.toBeNull();
  expect(form?.querySelector(".field > label")).not.toBeNull();
  expect(form?.querySelector(".form-actions")).toBeNull();
  expect(form?.querySelector(".collection-footer")).toBeNull();
  expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
});
