import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { Catalog } from "./catalog-page";
import { I18nProvider } from "../../i18n/provider";
import { LanguageSelect } from "../../i18n/language-select";
import { CatalogDirectory } from "./catalog-directory";

const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
type Resource = "products" | "suppliers";
const titles = { products: "Products", suppliers: "Suppliers" };
const row = (resource: Resource, index = 1, org = organization) => ({
  id: `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`, organization_id: org,
  name: `${titles[resource]} saved ${index}`, created_at: "2026-10-22T08:00:00Z",
  ...(resource === "products" ? { sku: `SKU-${index}`, unit: "each", safety_stock_milli: 0, category_id: null } : { lead_time_days: 0 }),
});
const rows = (resource: Resource, count = 21, org = organization) => Array.from({ length: count }, (_, index) => row(resource, index + 1, org));
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
function TenantSwitch() {
  const { setOrganizationId } = useOrganization();
  return <><button onClick={() => setOrganizationId(otherOrganization)}>Switch directory tenant</button><button onClick={() => setOrganizationId("")}>Clear directory tenant</button></>;
}
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });
function mount(reply: (resource: Resource, offset: number, options?: RequestInit, search?: string, category?: string, status?: string) => Promise<Response> = async (resource) => json({ items: rows(resource) }), selected = organization, fullCatalog = false,
  categories: (offset: number, options?: RequestInit) => Promise<Response> = async () => json({ items: [] })) {
  sessionStorage.setItem("stocksense.organizationId", selected);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "viewer" }, { id: otherOrganization, role: "viewer" }] });
  const fetcher = vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/product-categories")) return categories(Number(url.searchParams.get("offset") ?? 0), options);
    const resource = url.pathname.endsWith("/products") ? "products" : url.pathname.endsWith("/suppliers") ? "suppliers" : null;
    if (resource && (url.searchParams.get("limit") === "21" || !url.search)) return reply(resource, Number(url.searchParams.get("offset") ?? 0), options, url.searchParams.get("search") ?? "", url.searchParams.get("category_id") ?? "", url.searchParams.get("status") ?? "active");
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<I18nProvider initialLocale="en"><QueryClientProvider client={client}><MemoryRouter><OrganizationContext><LanguageSelect /><TenantSwitch />{fullCatalog ? <Catalog /> : <><CatalogDirectory resource="products" /><CatalogDirectory resource="suppliers" /></>}</OrganizationContext></MemoryRouter></QueryClientProvider></I18nProvider>);
  return { client, fetcher };
}
function directory(resource: Resource) { return within(screen.getByRole("region", { name: `${titles[resource]} directory` })); }

const categoryRow = (index = 1, org = organization) => ({ id: `20000000-0000-4000-8000-${String(index).padStart(12, "0")}`, organization_id: org, name: `Category ${index}` });
it.each(["products", "suppliers"] as const)("automatically searches %s after typing and resets paging without Apply", async (resource) => {
  const { fetcher } = mount(async (kind, offset, _options, search) => json({ items: search ? [row(kind, 99)] : offset ? [row(kind, 21)] : rows(kind) }));
  const view = directory(resource);
  await view.findByText(`${titles[resource]} 1–20`);
  fireEvent.click(within(view.getByRole("navigation", { name: /directory/ })).getByRole("button", { name: "Next page" }));
  await view.findByText(`${titles[resource]} 21–21`);
  const input = view.getByRole("searchbox");
  input.focus();
  fireEvent.change(input, { target: { value: "old" } });
  fireEvent.change(input, { target: { value: "ไทย_%" } });
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("search="))).toBe(false);
  await view.findByText(`${titles[resource]} saved 99`);
  const calls = fetcher.mock.calls.filter(([url]) => String(url).includes(`/${resource}?`) && String(url).includes("search="));
  expect(calls).toHaveLength(1);
  const params = new URL(String(calls[0][0]), "http://localhost").searchParams;
  expect(params.get("search")).toBe("ไทย_%");
  expect(params.get("offset")).toBe("0");
  expect(input).toHaveFocus();
  expect(view.queryByRole("button", { name: "Apply filters" })).not.toBeInTheDocument();
});

it("commits category and status immediately with pending text and cancels it on clear", async () => {
  const { fetcher } = mount(async (resource, _offset, _options, _search, category, status) => json({ items: [{ ...row(resource), category_id: category || null, archived_at: status === "archived" ? "2026-10-22T09:00:00Z" : null }] }), organization, false, async () => json({ items: [categoryRow()] }));
  const view = directory("products");
  await view.findByRole("option", { name: "Category 1" });
  fireEvent.change(view.getByRole("searchbox"), { target: { value: "pending" } });
  fireEvent.change(view.getByLabelText("Filter products by category"), { target: { value: categoryRow().id } });
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) => {
    const params = new URL(String(url), "http://localhost").searchParams;
    return params.get("search") === "pending" && params.get("category_id") === categoryRow().id;
  })).toBe(true));
  fireEvent.change(view.getByLabelText("Catalog status"), { target: { value: "archived" } });
  await view.findByText("Archived");
  fireEvent.change(view.getByRole("searchbox"), { target: { value: "discarded" } });
  fireEvent.click(view.getByRole("button", { name: "Clear filters" }));
  await view.findByText("Products 1–1");
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("discarded"))).toBe(false);
  expect(view.getByLabelText("Catalog status")).toHaveValue("active");
});

it("uses the shared field and conditional clear action for directory filters", async () => {
  mount();
  const view = directory("products");
  await view.findByText("Products 1–20");
  const form = view.getByRole("searchbox").closest("form");
  expect(form).not.toBeNull();
  expect(form?.querySelector(".collection-search > .field")).not.toBeNull();
  expect(form?.querySelector(".collection-search > label")).toBeNull();
  expect(form?.querySelector(".collection-submit.form-actions")).toBeNull();
  expect(form?.querySelector(".collection-footer")).toBeNull();
  expect(view.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
});
it("requests archived status explicitly and renders the saved lifecycle state", async () => {
  const archivedAt = "2026-10-22T09:00:00Z";
  const { fetcher } = mount(async (resource, _offset, _options, _search, _category, status) => json({ items: [{ ...row(resource, 7), archived_at: status === "archived" ? archivedAt : null, lifecycle_version: 4 }] }));
  const view = directory("products");
  await view.findByText("Products 1–1");
  fireEvent.change(view.getByLabelText("Catalog status"), { target: { value: "archived" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText("Archived");
  const request = new URL(String(fetcher.mock.calls.at(-1)?.[0]), "http://localhost");
  expect(request.searchParams.get("status")).toBe("archived");
});

it("conceals responses that ignore the selected lifecycle status", async () => {
  mount(async (resource) => json({ items: [{ ...row(resource, 8), archived_at: "2026-10-22T09:00:00Z", lifecycle_version: 2 }] }));
  const view = directory("products");
  expect(await view.findByRole("alert")).toHaveTextContent("Unable to load this data");
  expect(view.queryByText("Products saved 8")).not.toBeInTheDocument();
});

it("validates lifecycle rows again at the shared directory cache boundary", async () => {
  const { client } = mount();
  const view = directory("products");
  await view.findByText("Products 1–20");
  await act(async () => { client.setQueryData(["products", organization, "directory", 0, "", "", "active"], { items: [{ ...row("products", 9), archived_at: "2026-10-22T09:00:00Z", lifecycle_version: 2 }] }); });
  expect(await view.findByRole("alert")).toHaveTextContent("Unable to load this data");
  expect(view.queryByText("Products saved 9")).not.toBeInTheDocument();
});

it("submits product SKU/name search with its exact pattern and selected category from page one", async () => {
  const { fetcher } = mount(async (resource, offset, _options, search, category) => json({ items: search ? [{ ...row(resource, 99), category_id: category || null }] : rows(resource).map((item) => ({ ...item, category_id: category || null, id: row(resource, Number(item.id.slice(-12)) + offset).id })) }), organization, false, async () => json({ items: [categoryRow()] }));
  const view = directory("products");
  await view.findByText("Products 1–20");
  await view.findByRole("option", { name: "Category 1" });
  fireEvent.change(view.getByLabelText("Filter products by category"), { target: { value: categoryRow().id } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText("Products 1–20");
  fireEvent.click(within(view.getByRole("navigation", { name: /directory/ })).getByRole("button", { name: "Next page" }));
  await view.findByText("Products 21–40");
  const before = fetcher.mock.calls.length;
  fireEvent.change(view.getByLabelText("Search product SKU or name"), { target: { value: "  ไทย %_ & SKU  " } });
  expect(fetcher.mock.calls).toHaveLength(before);
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText("Products saved 99");
  expect(view.getByText("Products 1–1")).toBeVisible();
  const url = new URL(String(fetcher.mock.calls.at(-1)?.[0]), "http://localhost");
  expect(url.searchParams.get("search")).toBe("  ไทย %_ & SKU  ");
  expect(url.searchParams.get("category_id")).toBe(categoryRow().id);
  expect(url.searchParams.get("offset")).toBe("0");
  fireEvent.click(view.getByRole("button", { name: "Refresh products directory" }));
  await view.findByText("Products saved 99");
  fireEvent.change(view.getByLabelText("Search product SKU or name"), { target: { value: "" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText("Products 1–20");
  expect(view.getByLabelText("Filter products by category")).toHaveValue(categoryRow().id);
  expect(view.getByLabelText("Search product SKU or name")).toHaveValue("");
});

it("applies supplier search and clearing on explicit submission", async () => {
  const { fetcher } = mount(async (resource, _offset, _options, search) => json({ items: search ? [row(resource, 99)] : rows(resource) }));
  const view = directory("suppliers");
  await view.findByText("Suppliers 1–20");
  const input = view.getByLabelText("Search supplier names");
  fireEvent.change(input, { target: { value: "Vendor" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText('Search results for “Vendor”');
  expect(String(fetcher.mock.calls.at(-1)?.[0])).toContain("search=Vendor");
  fireEvent.change(input, { target: { value: "" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await waitFor(() => expect(view.queryByText('Search results for “Vendor”')).not.toBeInTheDocument());
  expect(input).toHaveValue("");
  expect(view.getByRole("button", { name: "Refresh suppliers directory" })).toBeVisible();
  expect(view.queryByRole("button", { name: "Apply filters" })).not.toBeInTheDocument();
});

it("preserves product search across pages/category/locale and resets it for a different tenant", async () => {
  const { fetcher } = mount(async (resource, offset, options, _search, category) => json({ items: (offset ? [row(resource, 21, new Headers(options?.headers).get("X-Organization-ID")!)] : rows(resource, 21, new Headers(options?.headers).get("X-Organization-ID")!)).map((item) => ({ ...item, category_id: category || null })) }), organization, false, async () => json({ items: [categoryRow()] }));
  const view = directory("products");
  await view.findByText("Products 1–20");
  fireEvent.change(view.getByLabelText("Search product SKU or name"), { target: { value: "SKU_" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText('Search results for “SKU_”');
  await view.findByText("Products 1–20");
  fireEvent.click(within(view.getByRole("navigation", { name: /directory/ })).getByRole("button", { name: "Next page" }));
  await view.findByText("Products 21–21");
  expect(String(fetcher.mock.calls.at(-1)?.[0])).toContain("search=SKU_");
  fireEvent.change(view.getByLabelText("Filter products by category"), { target: { value: categoryRow().id } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText("Products 1–20");
  expect(String(fetcher.mock.calls.at(-1)?.[0])).toContain("search=SKU_");
  fireEvent.click(screen.getByRole("button", { name: "TH" }));
  expect(screen.getByLabelText("ค้นหา SKU หรือชื่อสินค้า")).toHaveValue("SKU_");
  fireEvent.click(screen.getByRole("button", { name: "Switch directory tenant" }));
  await waitFor(() => expect(screen.getByLabelText("ค้นหา SKU หรือชื่อสินค้า")).toHaveValue(""));
  await waitFor(() => expect(fetcher.mock.calls.some(([url, options]) => String(url).includes("/products?") && new Headers(options?.headers).get("X-Organization-ID") === otherOrganization && !String(url).includes("search=") && !String(url).includes("category_id="))).toBe(true));
});

it("cancels old product searches, hides denied results and uses product-specific empty recovery", async () => {
  let finish!: (value: Response) => void;
  let denied = true;
  const { fetcher } = mount(async (resource, _offset, _options, search) => {
    if (search === "old") return new Promise<Response>((resolve) => { finish = resolve; });
    if (search === "new") return denied ? json({}, 403) : json({ items: [] });
    return json({ items: rows(resource) });
  });
  const view = directory("products");
  await view.findByText("Products 1–20");
  fireEvent.change(view.getByLabelText("Search product SKU or name"), { target: { value: "old" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await waitFor(() => expect(finish).toBeDefined());
  fireEvent.change(view.getByLabelText("Search product SKU or name"), { target: { value: "new" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  expect(await view.findByRole("alert")).toHaveTextContent("Permission required");
  expect(view.queryByRole("table")).not.toBeInTheDocument();
  expect(fetcher.mock.calls.find(([url]) => String(url).includes("search=old"))?.[1]?.signal?.aborted).toBe(true);
  await act(async () => finish(json({ items: [row("products", 99)] })));
  expect(view.queryByText("Products saved 99")).not.toBeInTheDocument();
  denied = false;
  fireEvent.click(view.getByRole("button", { name: "Retry products directory" }));
  await view.findByText("No products match this server search.");
  expect(view.queryByText("No suppliers match this server search.")).not.toBeInTheDocument();
});

it("filters products on the server using a category beyond the first choice page and preserves the filter", async () => {
  const { fetcher } = mount(async (resource, offset, _options, _search, category) => json({ items: category ? [{ ...row(resource, offset ? 22 : 99), category_id: category }] : offset ? [row(resource, 21)] : rows(resource) }), organization, false,
    async (offset) => json({ items: offset ? [categoryRow(21)] : Array.from({ length: 21 }, (_, index) => categoryRow(index + 1)) }));
  const view = directory("products");
  await view.findByText("Products 1–20");
  fireEvent.click(within(view.getByRole("navigation", { name: /directory/ })).getByRole("button", { name: "Next page" }));
  await view.findByText("Products 21–21");
  expect(view.queryByRole("option", { name: "Category 21" })).not.toBeInTheDocument();
  fireEvent.click(within(view.getByRole("navigation", { name: "Category choices" })).getByRole("button", { name: "Next page" }));
  await view.findByRole("option", { name: "Category 21" });
  fireEvent.change(view.getByLabelText("Filter products by category"), { target: { value: categoryRow(21).id } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText("Products saved 99");
  expect(view.getByText("Products 1–1")).toBeVisible();
  expect(fetcher.mock.calls.some(([url]) => String(url).includes(`category_id=${categoryRow(21).id}`) && String(url).includes("offset=0"))).toBe(true);
  fireEvent.click(within(view.getByRole("navigation", { name: "Category choices" })).getByRole("button", { name: "Previous page" }));
  await view.findByRole("option", { name: "Category 1" });
  expect(view.getByLabelText("Filter products by category")).toHaveValue(categoryRow(21).id);
  fireEvent.click(view.getByRole("button", { name: "Refresh products directory" }));
  await view.findByText("Products saved 99");
  expect(view.getByLabelText("Filter products by category")).toHaveValue(categoryRow(21).id);
  fireEvent.change(view.getByLabelText("Filter products by category"), { target: { value: "" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText("Products 1–20");
});

it("filters uncategorized products, preserves locale state and resets filter on tenant change", async () => {
  const { fetcher } = mount(async (resource, _offset, options, _search, category) => json({ items: [{ ...row(resource, category ? 99 : 1, new Headers(options?.headers).get("X-Organization-ID")!), category_id: null }] }));
  const view = directory("products");
  await view.findByText("Products 1–1");
  fireEvent.change(view.getByLabelText("Filter products by category"), { target: { value: "none" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText("Products saved 99");
  fireEvent.click(screen.getByRole("button", { name: "TH" }));
  expect(screen.getByLabelText("กรองสินค้าตามหมวดหมู่")).toHaveValue("none");
  fireEvent.click(screen.getByRole("button", { name: "Switch directory tenant" }));
  await waitFor(() => expect(screen.getByLabelText("กรองสินค้าตามหมวดหมู่")).toHaveValue(""));
  await waitFor(() => expect(fetcher.mock.calls.some(([url, options]) => String(url).includes("/products?") && new Headers(options?.headers).get("X-Organization-ID") === otherOrganization && !String(url).includes("category_id="))).toBe(true));
});

it.each(["wrong-category", "missing-category", "lookahead"])("rejects a product response that ignores the filter (%s)", async (mode) => {
  mount(async (resource, _offset, _options, _search, category) => json({ items: !category ? rows(resource) : mode === "lookahead" ? [...rows(resource, 20).map((item) => ({ ...item, category_id: category })), row(resource, 21)] : [{ ...row(resource, 99), ...(mode === "wrong-category" ? { category_id: null } : { category_id: undefined }) }] }), organization, false, async () => json({ items: [categoryRow()] }));
  const view = directory("products");
  await view.findByRole("option", { name: "Category 1" });
  fireEvent.change(view.getByLabelText("Filter products by category"), { target: { value: categoryRow().id } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  expect(await view.findByRole("alert")).toHaveTextContent("Unable to load this data");
  expect(view.queryByRole("table")).not.toBeInTheDocument();
});

it("conceals failed category choices without broadening the selected product filter", async () => {
  let fail = false;
  mount(async (resource, _offset, _options, _search, category) => json({ items: [{ ...row(resource), category_id: category || null }] }), organization, false,
    async () => fail ? json({}, 403) : json({ items: [categoryRow()] }));
  const view = directory("products");
  await view.findByRole("option", { name: "Category 1" });
  fireEvent.change(view.getByLabelText("Filter products by category"), { target: { value: categoryRow().id } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText("Products 1–1");
  fail = true;
  fireEvent.click(view.getByRole("button", { name: "Refresh category choices" }));
  expect(await view.findByRole("alert")).toHaveTextContent("Permission required");
  expect(view.queryByRole("option", { name: "Category 1" })).not.toBeInTheDocument();
  expect(view.getByLabelText("Filter products by category")).toHaveValue(categoryRow().id);
  fail = false;
  fireEvent.click(view.getByRole("button", { name: "Retry category choices" }));
  await view.findByRole("option", { name: "Category 1" });
});

it.each(["foreign", "duplicate", "malformed", "oversized"])("rejects invalid category choice pages (%s)", async (mode) => {
  mount(undefined, organization, false, async () => json({ items: mode === "foreign" ? [categoryRow(1, otherOrganization)] : mode === "duplicate" ? [categoryRow(), categoryRow()] : mode === "oversized" ? Array.from({ length: 22 }, (_, index) => categoryRow(index + 1)) : [ { ...categoryRow(), name: null } ] }));
  const view = directory("products");
  expect(await view.findByRole("alert")).toHaveTextContent("Unable to load this data");
  expect(view.queryByRole("option", { name: "Category 1" })).not.toBeInTheDocument();
  expect(view.getByRole("option", { name: "All categories" })).toBeVisible();
});

it("cancels old product-filter requests and rejects non-null uncategorized results", async () => {
  let finish!: (value: Response) => void;
  const { fetcher } = mount(async (resource, _offset, _options, _search, category) => {
    if (category === categoryRow().id) return new Promise<Response>((resolve) => { finish = resolve; });
    return json({ items: [{ ...row(resource), category_id: category === "none" ? categoryRow().id : null }] });
  }, organization, false, async () => json({ items: [categoryRow()] }));
  const view = directory("products");
  await view.findByRole("option", { name: "Category 1" });
  fireEvent.change(view.getByLabelText("Filter products by category"), { target: { value: categoryRow().id } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await waitFor(() => expect(finish).toBeDefined());
  expect(view.queryByRole("table")).not.toBeInTheDocument();
  fireEvent.change(view.getByLabelText("Filter products by category"), { target: { value: "none" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  expect(await view.findByRole("alert")).toHaveTextContent("Unable to load this data");
  expect(fetcher.mock.calls.find(([url]) => String(url).includes(`category_id=${categoryRow().id}`))?.[1]?.signal?.aborted).toBe(true);
  await act(async () => finish(json({ items: [{ ...row("products", 99), category_id: categoryRow().id }] })));
  expect(view.queryByText("Products saved 99")).not.toBeInTheDocument();
});

it("hides cached category names while offline refresh is paused and recovers explicitly", async () => {
  const { client } = mount(undefined, organization, false, async () => json({ items: [categoryRow()] }));
  const view = directory("products");
  await view.findByRole("option", { name: "Category 1" });
  await act(async () => { onlineManager.setOnline(false); void client.invalidateQueries({ queryKey: ["product-categories", organization, "directory-filter"] }); });
  await waitFor(() => expect(view.queryByRole("option", { name: "Category 1" })).not.toBeInTheDocument());
  expect(view.getByText("Loading category choices…")).toBeVisible();
  await act(async () => { onlineManager.setOnline(true); await client.refetchQueries({ queryKey: ["product-categories", organization, "directory-filter"] }); });
  await view.findByRole("option", { name: "Category 1" });
});

it("submits a supplier server search from the first page without filtering a cached page", async () => {
  const { fetcher } = mount(async (resource, offset, _options, search) => json({ items: search ? [row(resource, 99)] : offset ? [row(resource, 21)] : rows(resource) }));
  const view = directory("suppliers");
  await view.findByText("Suppliers 1–20");
  fireEvent.click(within(view.getByRole("navigation", { name: /directory/ })).getByRole("button", { name: "Next page" }));
  await view.findByText("Suppliers 21–21");
  const before = fetcher.mock.calls.length;
  fireEvent.change(view.getByLabelText("Search supplier names"), { target: { value: "  ไทย %_ & Vendor  " } });
  expect(fetcher.mock.calls).toHaveLength(before);
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText("Suppliers saved 99");
  expect(view.getByText("Suppliers 1–1")).toBeVisible();
  const request = fetcher.mock.calls.at(-1);
  const url = new URL(String(request?.[0]), "http://localhost");
  expect(url.searchParams.get("search")).toBe("ไทย %_ & Vendor");
  expect(url.searchParams.get("offset")).toBe("0");
  expect(url.searchParams.get("limit")).toBe("21");
  expect(directory("products").getByText("Products 1–20")).toBeVisible();
});

it("keeps search across pages and refresh, and clears it explicitly", async () => {
  const { fetcher } = mount(async (resource, offset) => json({ items: offset ? [row(resource, 21)] : rows(resource) }));
  const view = directory("suppliers");
  await view.findByText("Suppliers 1–20");
  fireEvent.change(view.getByLabelText("Search supplier names"), { target: { value: "Vendor" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText('Search results for “Vendor”');
  await view.findByText("Suppliers 1–20");
  fireEvent.click(within(view.getByRole("navigation", { name: /directory/ })).getByRole("button", { name: "Next page" }));
  await view.findByText("Suppliers 21–21");
  expect(String(fetcher.mock.calls.at(-1)?.[0])).toContain("search=Vendor");
  fireEvent.click(view.getByRole("button", { name: "Refresh suppliers directory" }));
  await view.findByText("Suppliers 1–20");
  expect(String(fetcher.mock.calls.at(-1)?.[0])).toContain("search=Vendor");
  fireEvent.change(view.getByLabelText("Search supplier names"), { target: { value: "" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await waitFor(() => expect(view.queryByText('Search results for “Vendor”')).not.toBeInTheDocument());
  expect(view.getByLabelText("Search supplier names")).toHaveValue("");
  await view.findByText("Suppliers 1–20");
});

it("cancels an old supplier search and conceals its cached rows on denial", async () => {
  let finish!: (value: Response) => void;
  let denied = true;
  const { fetcher } = mount(async (resource, _offset, _options, search) => {
    if (search === "old") return new Promise<Response>((resolve) => { finish = resolve; });
    if (search === "new") return denied ? json({ error: { message: "Private diagnostic" } }, 403) : json({ items: [] });
    return json({ items: rows(resource) });
  });
  const view = directory("suppliers");
  await view.findByText("Suppliers 1–20");
  fireEvent.change(view.getByLabelText("Search supplier names"), { target: { value: "old" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await waitFor(() => expect(finish).toBeDefined());
  expect(view.queryByRole("table")).not.toBeInTheDocument();
  fireEvent.change(view.getByLabelText("Search supplier names"), { target: { value: "new" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  expect(await view.findByRole("alert")).toHaveTextContent("Permission required");
  const old = fetcher.mock.calls.find(([url]) => String(url).includes("search=old"));
  expect(old?.[1]?.signal?.aborted).toBe(true);
  await act(async () => finish(json({ items: [row("suppliers", 99)] })));
  expect(view.queryByText("Suppliers saved 99")).not.toBeInTheDocument();
  denied = false;
  fireEvent.click(view.getByRole("button", { name: "Retry suppliers directory" }));
  await view.findByText("No suppliers match this server search.");
  expect(view.queryByText("Private diagnostic")).not.toBeInTheDocument();
});

it("rejects overlong supplier searches before a network request", async () => {
  const { fetcher } = mount();
  const view = directory("suppliers");
  await view.findByText("Suppliers 1–20");
  const before = fetcher.mock.calls.length;
  fireEvent.change(view.getByLabelText("Search supplier names"), { target: { value: "ก".repeat(201) } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  expect(await view.findByRole("alert")).toHaveTextContent("Use at most 200 characters for supplier search.");
  expect(fetcher.mock.calls).toHaveLength(before);
});

it("preserves supplier search while switching locale and clears it on tenant change", async () => {
  const { fetcher } = mount(async (resource, _offset, options) => json({ items: [row(resource, 1, new Headers(options?.headers).get("X-Organization-ID")!)] }));
  const view = directory("suppliers");
  await view.findByText("Suppliers 1–1");
  fireEvent.change(view.getByLabelText("Search supplier names"), { target: { value: "ไทย" } });
  fireEvent.submit(view.getByRole("searchbox").closest("form")!);
  await view.findByText('Search results for “ไทย”');
  fireEvent.click(screen.getByRole("button", { name: "TH" }));
  const thai = within(screen.getByRole("region", { name: "รายการผู้จำหน่าย" }));
  expect(thai.getByLabelText("ค้นหาชื่อผู้จำหน่าย")).toHaveValue("ไทย");
  fireEvent.click(screen.getByRole("button", { name: "Switch directory tenant" }));
  await waitFor(() => expect(within(screen.getByRole("region", { name: "รายการผู้จำหน่าย" })).getByLabelText("ค้นหาชื่อผู้จำหน่าย")).toHaveValue(""));
  await waitFor(() => expect(fetcher.mock.calls.some(([url, options]) => String(url).includes("/suppliers?") && new Headers(options?.headers).get("X-Organization-ID") === otherOrganization && !String(url).includes("search="))).toBe(true));
});

it("wires both paginated directories into the catalog without replacing creation or metadata flows", async () => {
  mount(undefined, organization, true);
  await screen.findByRole("heading", { name: "Products directory" });
  await directory("products").findByText("Products 1–20");
  await directory("suppliers").findByText("Suppliers 1–20");
  expect(screen.getByRole("heading", { name: "Product metadata" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Add product" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Add supplier" })).toBeVisible();
});

it.each<Resource>(["products", "suppliers"])("requests a bounded tenant-owned %s directory with lookahead and read-only controls", async (resource) => {
  const { fetcher } = mount();
  const view = directory(resource);
  await view.findByText(`${titles[resource]} saved 20`);
  expect(view.queryByText(`${titles[resource]} saved 21`)).not.toBeInTheDocument();
  expect(view.getAllByRole("row")).toHaveLength(21);
  expect(within(view.getByRole("navigation", { name: /directory/ })).getByRole("button", { name: "Previous page" })).toBeDisabled();
  expect(within(view.getByRole("navigation", { name: /directory/ })).getByRole("button", { name: "Next page" })).toBeEnabled();
  expect(view.getByText(`${titles[resource]} 1–20`)).toBeVisible();
  const request = fetcher.mock.calls.find(([url]) => String(url) === `/api/v1/${resource}?limit=21&offset=0`);
  expect(request).toBeDefined();
  expect(new Headers(request?.[1]?.headers).get("X-Organization-ID")).toBe(organization);
  expect(request?.[1]?.signal).toBeInstanceOf(AbortSignal);
  expect(fetcher.mock.calls.every(([, options]) => options?.method === "GET")).toBe(true);
});

it("pages product and supplier directories independently and refreshes the latest first page", async () => {
  const { fetcher } = mount(async (resource, offset) => json({ items: offset ? [row(resource, 21)] : rows(resource) }));
  await directory("products").findByText("Products 1–20");
  await directory("suppliers").findByText("Suppliers 1–20");
  fireEvent.click(directory("products").getByRole("button", { name: "Next page" }));
  await directory("products").findByText("Products 21–21");
  expect(directory("products").getByRole("button", { name: "Next page" })).toBeDisabled();
  expect(directory("suppliers").getByText("Suppliers 1–20")).toBeVisible();
  fireEvent.click(directory("products").getByRole("button", { name: "Previous page" }));
  await directory("products").findByText("Products 1–20");
  fireEvent.click(directory("products").getByRole("button", { name: "Next page" }));
  await directory("products").findByText("Products 21–21");
  fireEvent.click(directory("products").getByRole("button", { name: "Refresh products directory" }));
  await directory("products").findByText("Products 1–20");
  expect(fetcher.mock.calls.filter(([url]) => String(url) === "/api/v1/products?limit=21&offset=0")).toHaveLength(2);
});

it.each<Resource>(["products", "suppliers"])("does not invent another %s page when exactly 20 terminal rows are returned", async (resource) => {
  mount(async (noun) => json({ items: rows(noun, 20) }));
  await directory(resource).findByText(`${titles[resource]} 1–20`);
  expect(directory(resource).getByRole("button", { name: "Next page" })).toBeDisabled();
});

it("retains previous-page recovery when a later offset becomes empty", async () => {
  mount(async (resource, offset) => json({ items: offset ? [] : rows(resource) }));
  await directory("products").findByText("Products 1–20");
  fireEvent.click(directory("products").getByRole("button", { name: "Next page" }));
  await directory("products").findByText("No products on this page.");
  expect(directory("products").getByRole("button", { name: "Previous page" })).toBeEnabled();
  expect(directory("products").getByRole("button", { name: "Next page" })).toBeDisabled();
});

it.each<Resource>(["products", "suppliers"])("conceals %s rows while fetching and after denial, then recovers through explicit retry", async (resource) => {
  let respond = async (noun: Resource) => json({ items: [row(noun)] });
  mount(async (noun) => respond(noun));
  const view = directory(resource);
  await view.findByText(`${titles[resource]} saved 1`);
  let finish!: (value: Response) => void;
  respond = () => new Promise<Response>((resolve) => { finish = resolve; });
  fireEvent.click(view.getByRole("button", { name: `Refresh ${resource} directory` }));
  expect(await view.findByRole("status")).toHaveTextContent(`Loading ${resource} directory`);
  expect(view.queryByRole("table")).not.toBeInTheDocument();
  await act(async () => finish(json({ error: { message: "Private diagnostic" } }, 403)));
  expect(await view.findByRole("alert")).toHaveTextContent("Permission required");
  expect(view.queryByText("Private diagnostic")).not.toBeInTheDocument();
  expect(view.queryByRole("table")).not.toBeInTheDocument();
  respond = async () => json({ items: [] });
  fireEvent.click(view.getByRole("button", { name: `Retry ${resource} directory` }));
  await view.findByText(`No ${resource} on this page.`);
});

it("conceals cached directory rows while an offline refetch is paused", async () => {
  const { client } = mount();
  await directory("products").findByText("Products 1–20");
  await act(async () => { onlineManager.setOnline(false); void client.invalidateQueries({ queryKey: ["products", organization, "directory"] }); });
  await waitFor(() => expect(directory("products").queryByRole("table")).not.toBeInTheDocument());
  expect(directory("products").getByRole("status")).toHaveTextContent("Loading products directory");
});

it("aborts old tenant reads, resets both offsets and ignores late old responses", async () => {
  let finish!: (value: Response) => void;
  const { fetcher } = mount(async (resource, offset, options) => {
    const org = new Headers(options?.headers).get("X-Organization-ID")!;
    if (org === organization && offset) return new Promise<Response>((resolve) => { finish = resolve; });
    return json({ items: org === organization ? rows(resource) : [row(resource, 99, org)] });
  });
  await directory("products").findByText("Products 1–20");
  fireEvent.click(directory("products").getByRole("button", { name: "Next page" }));
  await waitFor(() => expect(finish).toBeDefined());
  const old = fetcher.mock.calls.find(([url]) => String(url) === "/api/v1/products?limit=21&offset=20");
  fireEvent.click(screen.getByRole("button", { name: "Switch directory tenant" }));
  await directory("products").findByText("Products saved 99");
  await directory("suppliers").findByText("Suppliers saved 99");
  expect(old?.[1]?.signal?.aborted).toBe(true);
  await act(async () => finish(json({ items: [row("products", 21)] })));
  expect(directory("products").queryByText("Products saved 21")).not.toBeInTheDocument();
  expect(directory("products").getByText("Products 1–1")).toBeVisible();
});

it("does not request directories before an organization is selected", () => {
  const { fetcher } = mount(undefined, "");
  expect(fetcher).not.toHaveBeenCalled();
  expect(directory("products").getByText("Select an organization to browse the catalog directory.")).toBeVisible();
});

it.each<Resource>(["products", "suppliers"])("rejects malformed or foreign %s snapshots as a whole", async (resource) => {
  mount(async (noun) => json({ items: [row(noun), row(noun, 2, otherOrganization)] }));
  expect(await directory(resource).findByRole("alert")).toHaveTextContent("Unable to load this data");
  expect(directory(resource).queryByRole("table")).not.toBeInTheDocument();
});

it.each(["missing items", "oversized", "duplicate IDs", "invalid ID", "invalid quantity", "invalid name"])("rejects %s in a product directory response", async (scenario) => {
  const fixture = row("products");
  const body = scenario === "missing items" ? {} : { items: scenario === "oversized" ? rows("products", 22) : scenario === "duplicate IDs" ? [fixture, fixture] : [{ ...fixture, ...(scenario === "invalid ID" ? { id: "not-an-id" } : scenario === "invalid quantity" ? { safety_stock_milli: 0.5 } : { name: null }) }] };
  mount(async () => json(body), organization, scenario === "missing items");
  expect(await directory("products").findByRole("alert")).toHaveTextContent("Unable to load this data");
  expect(directory("products").queryByRole("table")).not.toBeInTheDocument();
});

it("keeps paging usable and preserves its position when switching Thai/English", async () => {
  mount(async (resource, offset) => json({ items: offset ? [row(resource, 21)] : rows(resource) }));
  await directory("products").findByText("Products 1–20");
  fireEvent.click(directory("products").getByRole("button", { name: "Next page" }));
  await directory("products").findByText("Products 21–21");
  fireEvent.click(screen.getByRole("button", { name: "TH" }));
  const view = within(screen.getByRole("region", { name: "รายการสินค้า" }));
  expect(view.getByText("สินค้า 21–21")).toBeVisible();
  expect(view.getByRole("button", { name: "ย้อนกลับ" })).toBeEnabled();
});
