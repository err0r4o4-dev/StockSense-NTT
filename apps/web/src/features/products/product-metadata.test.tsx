import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Component, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { ProductMetadata } from "./product-metadata";

const orgA = "00000000-0000-4000-8000-000000000001";
const orgB = "00000000-0000-4000-8000-000000000002";
const productA = "10000000-0000-4000-8000-000000000001";
const productB = "20000000-0000-4000-8000-000000000001";
const category = "30000000-0000-4000-8000-000000000001";

function response(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

function OrganizationSwitch() {
  const { setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId(orgB)}>Switch organization</button>;
}

class MetadataBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p>Metadata rendering crashed</p> : this.props.children; }
}

function renderMetadata(role = "organization_admin", switchable = false) {
  sessionStorage.setItem("stocksense.organizationId", orgA);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: orgA, name: "One", role }, { id: orgB, name: "Two", role }] });
  render(<QueryClientProvider client={client}><OrganizationContext>{switchable && <OrganizationSwitch />}<MetadataBoundary><ProductMetadata /></MetadataBoundary></OrganizationContext></QueryClientProvider>);
  return client;
}

async function selectApples() {
  await screen.findByRole("option", { name: /Apples/ });
  await userEvent.selectOptions(screen.getByLabelText("Product"), productA);
}

function openDialog(name: string, trigger: string) {
  if (!screen.queryByRole("dialog", { name })?.hasAttribute("open")) fireEvent.click(screen.getByRole("button", { name: trigger }));
  return within(screen.getByRole("dialog", { name }));
}

function installApi({ failProducts = false, barcodeItems = [{ id: "40000000-0000-4000-8000-000000000001", product_id: productA, barcode: "001234" }], pendingBarcode, pendingCategory }: { failProducts?: boolean; barcodeItems?: Array<{ id: string; product_id: string; barcode: string }>; pendingBarcode?: Promise<Response>; pendingCategory?: Promise<Response> } = {}) {
  const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith(`/products/${productA}`)) return response({ id: productA, organization_id: new Headers(init?.headers).get("X-Organization-ID"), created_at: "2026-10-22T08:00:00Z", sku: "A-1", name: "Apples", unit: "each", safety_stock_milli: 0, category_id: category });
    if (url.endsWith(`/products/${productB}`)) return response({ id: productB, organization_id: new Headers(init?.headers).get("X-Organization-ID"), created_at: "2026-10-22T08:00:00Z", sku: "B-1", name: "Beans", unit: "can", safety_stock_milli: 0, category_id: null });
    if (url.includes("/products?") || url.endsWith("/products")) return failProducts ? response({ error: { message: "Catalog offline" } }, 500) : response({ items: [{ id: productA, organization_id: new Headers(init?.headers).get("X-Organization-ID"), created_at: "2026-10-22T08:00:00Z", sku: "A-1", name: "Apples", unit: "each", safety_stock_milli: 0, category_id: category }, { id: productB, organization_id: new Headers(init?.headers).get("X-Organization-ID"), created_at: "2026-10-22T08:00:00Z", sku: "B-1", name: "Beans", unit: "can", safety_stock_milli: 0, category_id: null }] });
    if (url.includes("/product-categories") && init?.method === "POST" && pendingCategory) return pendingCategory;
    if (url.includes("/product-categories") && (init?.method === "POST" || init?.method === "PATCH")) return response({ id: category, organization_id: new Headers(init.headers).get("X-Organization-ID"), created_at: "2026-10-22T08:00:00Z", updated_at: "2026-10-22T08:00:00Z", ...JSON.parse(String(init.body)) });
    if (url.includes("/product-categories")) return response({ items: [{ id: category, organization_id: new Headers(init?.headers).get("X-Organization-ID"), name: "Pantry", created_at: "2026-10-22T08:00:00Z", updated_at: "2026-10-22T08:00:00Z" }] });
    if (url.includes("/product-barcodes") && init?.method === "POST" && pendingBarcode) return pendingBarcode;
    if (url.includes("/product-barcodes") && init?.method === "POST") return response({ id: "40000000-0000-4000-8000-000000000001", organization_id: new Headers(init.headers).get("X-Organization-ID"), created_at: "2026-10-22T08:00:00Z", ...JSON.parse(String(init.body)) });
    if (url.includes("/product-barcodes")) {
      const query = new URL(url, "http://localhost").searchParams;
      const offset = Number(query.get("offset") ?? 0);
      const limit = Number(query.get("limit") ?? 100);
      return response({ items: barcodeItems.filter((item) => item.product_id === query.get("product_id")).slice(offset, offset + limit).map((item) => ({ ...item, organization_id: new Headers(init?.headers).get("X-Organization-ID"), created_at: "2026-10-22T08:00:00Z" })) });
    }
    if (url.includes("/product-units") && init?.method === "POST") return response({ id: "50000000-0000-4000-8000-000000000001", organization_id: new Headers(init.headers).get("X-Organization-ID"), created_at: "2026-10-22T08:00:00Z", ...JSON.parse(String(init.body)) });
    if (url.includes("/product-units")) return response({ items: url.includes(productA) ? [{ id: "50000000-0000-4000-8000-000000000001", organization_id: new Headers(init?.headers).get("X-Organization-ID"), product_id: productA, name: "carton", conversion_milli: 12500, created_at: "2026-10-22T08:00:00Z" }] : [] });
    if (url.includes("/metadata")) return response({ id: productA, organization_id: new Headers(init?.headers).get("X-Organization-ID"), created_at: "2026-10-22T08:00:00Z", sku: "A-1", name: "Apples", unit: "each", safety_stock_milli: 0, ...JSON.parse(String(init?.body)) });
    if (init?.method === "POST") return response({ id: "created" });
    return response({ items: [] });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("ProductMetadata", () => {
  it.each([
    ["products", { items: null }], ["product-categories", { items: null }],
    ["product-barcodes", { items: null }], ["product-units", { items: null }],
    ["products", {}], ["product-categories", { items: "invalid" }],
    ["products", { items: [{ id: productA, name: { private: "bad name" } }] }],
    ["product-barcodes", { items: [null] }],
    ["product-units", { items: [{ id: "unit-1", name: "carton", conversion_milli: 1.5 }] }],
    ["products", { items: Array.from({ length: 22 }, (_, index) => ({ id: String(index), name: "Oversized" })) }],
  ])('contains malformed %s lists (%j) and recovers with explicit retry', async (resource, invalidBody) => {
    const original = installApi();
    let invalid = true;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === `/api/v1/${resource}` && init?.method === "GET" && invalid) return response({ ...invalidBody, diagnostic: "Private response diagnostic" });
      return original(input, init);
    }));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    renderMetadata("viewer");
    if (resource === "product-barcodes" || resource === "product-units") await selectApples();
    const noun = { products: "products", "product-categories": "categories", "product-barcodes": "barcodes", "product-units": "units" }[resource];
    await screen.findByRole("button", { name: `Retry ${noun}` });
    expect(screen.queryByText("Metadata rendering crashed")).not.toBeInTheDocument();
    expect(screen.queryByText("Private response diagnostic")).not.toBeInTheDocument();
    expect(consoleError).not.toHaveBeenCalled();
    invalid = false;
    fireEvent.click(screen.getByRole("button", { name: `Retry ${noun}` }));
    await waitFor(() => expect(screen.queryByRole("button", { name: `Retry ${noun}` })).not.toBeInTheDocument());
    if (resource === "products") expect(screen.getByRole("option", { name: /Apples/ })).toBeInTheDocument();
    if (resource === "product-categories") expect(screen.getByText("Pantry")).toBeVisible();
    if (resource === "product-barcodes") expect(screen.getByText("001234")).toBeVisible();
    if (resource === "product-units") expect(screen.getByText(/carton: 12.5 each/)).toBeVisible();
  });
  it("uses the documented server search parameter", async () => {
    const fetch = installApi();
    renderMetadata();
    await screen.findByRole("option", { name: /Apples/ });
    await userEvent.type(screen.getByLabelText("Search products"), "Beans");
    await waitFor(() => expect(fetch.mock.calls.some(([input]) => new URL(String(input), "http://localhost").searchParams.get("search") === "Beans")).toBe(true));
  });
  it("clears a product category with explicit null", async () => {
    const fetch = installApi();
    renderMetadata();
    await selectApples();
    await userEvent.click(screen.getByRole("button", { name: "Assign category" }));
    await userEvent.selectOptions(screen.getByLabelText("Category"), "");
    await userEvent.click(screen.getByRole("button", { name: "Save category" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/products/${productA}/metadata`), expect.objectContaining({ method: "PATCH", body: JSON.stringify({ category_id: null }) })));
  });

  it("keeps barcode leading zeros as a string", async () => {
    const fetch = installApi();
    renderMetadata();
    await selectApples();
    await userEvent.click(screen.getByRole("button", { name: "Add barcode" }));
    await screen.findByText("001234");
    await userEvent.type(screen.getByLabelText("Barcode"), "000123");
    await userEvent.click(screen.getByRole("button", { name: "Add barcode" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/product-barcodes"), expect.objectContaining({ body: JSON.stringify({ product_id: productA, barcode: "000123" }) })));
  });

  it("accepts decimal descriptive unit quantities and serializes exact thousandths", async () => {
    const fetch = installApi();
    renderMetadata();
    await selectApples();
    await userEvent.click(screen.getByRole("button", { name: "Add unit" }));
    await userEvent.type(screen.getByLabelText("Unit name"), "case");
    await userEvent.type(screen.getByLabelText("Conversion (product units)"), "12.5");
    await userEvent.click(screen.getByRole("button", { name: "Add unit" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/product-units"), expect.objectContaining({ body: JSON.stringify({ product_id: productA, name: "case", conversion_milli: 12500 }) })));
  });

  it.each(["999999999999.99999", "1e3", " ", "0", "1000000000001", "9007199254740993", "000000000000000000000000000000001"])("rejects raw unit conversion %s before sending", async (value) => {
    const fetch = installApi();
    renderMetadata();
    await selectApples();
    await userEvent.click(screen.getByRole("button", { name: "Add unit" }));
    await userEvent.type(screen.getByLabelText("Unit name"), "case");
    fireEvent.change(screen.getByLabelText("Conversion (product units)"), { target: { value } });
    await userEvent.click(screen.getByRole("button", { name: "Add unit" }));
    expect(await screen.findByText("Enter an exact amount within the supported range.")).toBeVisible();
    expect(screen.getByLabelText("Conversion (product units)")).toHaveValue(value);
    expect(fetch.mock.calls.filter(([input, init]) => String(input).includes("/product-units") && init?.method === "POST")).toHaveLength(0);
  });

  it.each([["0.001", 1], ["1000000000", 1_000_000_000_000], ["12.5", 12500]])("serializes unit conversion %s as exact API thousandths and resets to blank", async (value, expected) => {
    const fetch = installApi();
    renderMetadata();
    await selectApples();
    const dialog = openDialog("Add unit", "Add unit");
    await userEvent.type(screen.getByLabelText("Unit name"), "case");
    fireEvent.change(screen.getByLabelText("Conversion (product units)"), { target: { value } });
    await userEvent.click(dialog.getByRole("button", { name: "Add unit" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/product-units"), expect.objectContaining({ body: JSON.stringify({ product_id: productA, name: "case", conversion_milli: expected }) })));
    await waitFor(() => expect(screen.getByLabelText("Conversion (product units)")).toHaveValue(""));
    const reopened = openDialog("Add unit", "Add unit");
    await userEvent.type(screen.getByLabelText("Unit name"), "another");
    await userEvent.click(reopened.getByRole("button", { name: "Add unit" }));
    expect(await screen.findByText("Enter an exact amount within the supported range.")).toBeVisible();
    expect(fetch.mock.calls.filter(([input, init]) => String(input).includes("/product-units") && init?.method === "POST")).toHaveLength(1);
  });

  it("resets product-scoped forms and history when the selected product changes", async () => {
    installApi();
    renderMetadata();
    await selectApples();
    await userEvent.click(screen.getByRole("button", { name: "Add barcode" }));
    await screen.findByText("001234");
    await userEvent.type(screen.getByLabelText("Barcode"), "009");
    await userEvent.selectOptions(screen.getByLabelText("Product"), productB);
    await waitFor(() => expect(screen.queryByText("001234")).not.toBeInTheDocument());
    expect(screen.getByLabelText("Barcode")).toHaveValue("");
  });

  it("shows a retryable server error", async () => {
    installApi({ failProducts: true });
    renderMetadata();
    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load products.");
    expect(screen.getByRole("button", { name: "Retry products" })).toBeEnabled();
  });

  it("keeps catalog mutations read-only for viewers", async () => {
    installApi();
    renderMetadata("viewer");
    await selectApples();
    await userEvent.click(screen.getByRole("button", { name: "Assign category" }));
    expect(screen.getByRole("button", { name: "Save category" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Add barcode" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add unit" })).toBeDisabled();
  });

  it("reacts when the cached organization role resolves to organization_admin", async () => {
    installApi();
    const client = renderMetadata("viewer");
    await selectApples();
    expect(screen.getByRole("button", { name: "Add barcode" })).toBeDisabled();
    client.setQueryData(["organizations"], { items: [{ id: orgA, name: "One", role: "organization_admin" }, { id: orgB, name: "Two", role: "viewer" }] });
    await waitFor(() => expect(screen.getByRole("button", { name: "Add barcode" })).toBeEnabled());
  });

  it("resets tenant-scoped UI when the organization changes", async () => {
    installApi();
    renderMetadata("organization_admin", true);
    await selectApples();
    await screen.findByText("001234");
    await userEvent.click(screen.getByRole("button", { name: "Switch organization" }));
    await waitFor(() => expect(screen.getByLabelText("Product")).toHaveValue(""));
  });

  it("clears category drafts, rename state, and mutation success when the tenant switches", async () => {
    installApi();
    renderMetadata("organization_admin", true);
    await screen.findByText("Pantry");
    await userEvent.type(screen.getByLabelText("New category"), "Frozen");
    await userEvent.click(screen.getByRole("button", { name: "Rename category" }));
    await userEvent.click(screen.getByRole("button", { name: "Save category name" }));
    expect(await screen.findByText("Saved. The server returned the persisted metadata.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Switch organization" }));
    await waitFor(() => expect(screen.getByLabelText("New category")).toHaveValue(""));
    expect(screen.queryByLabelText("Rename category")).not.toBeInTheDocument();
    expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
  });

  it("does not surface a late barcode mutation after switching products", async () => {
    let rejectBarcode: (reason?: unknown) => void = () => undefined;
    const pendingBarcode = new Promise<Response>((_, reject) => { rejectBarcode = reject; });
    installApi({ pendingBarcode });
    renderMetadata();
    await selectApples();
    const dialog = openDialog("Add barcode", "Add barcode");
    await userEvent.type(screen.getByLabelText("Barcode"), "000123");
    await userEvent.click(dialog.getByRole("button", { name: "Add barcode" }));
    await userEvent.selectOptions(screen.getByLabelText("Product"), productB);
    rejectBarcode(new Error("Late duplicate barcode"));
    await waitFor(() => expect(screen.getByLabelText("Barcode")).toHaveValue(""));
    expect(screen.queryByText(/Late duplicate barcode/)).not.toBeInTheDocument();
  });

  it("keeps the 21st barcode behind an honest next-page control", async () => {
    const barcodeItems = Array.from({ length: 21 }, (_, index) => ({ id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, product_id: productA, barcode: String(index).padStart(4, "0") }));
    const fetch = installApi({ barcodeItems });
    renderMetadata();
    await selectApples();
    await screen.findByText("0019");
    expect(screen.queryByText("0020")).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("navigation", { name: "barcodes" })).getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("0020")).toBeVisible();
    expect(screen.queryByText("0019")).not.toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "barcodes" })).getByRole("button", { name: "Next page" })).toBeDisabled();
    expect(fetch.mock.calls.some(([url]) => String(url).includes("offset=20"))).toBe(true);
    await userEvent.click(within(screen.getByRole("navigation", { name: "barcodes" })).getByRole("button", { name: "Previous page" }));
    expect(await screen.findByText("0019")).toBeVisible();
  });

  it("preserves the original barcode attempt when returning to the first metadata page", async () => {
    const barcodeItems = Array.from({ length: 21 }, (_, index) => ({ id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, product_id: productA, barcode: String(index).padStart(4, "0") }));
    const original = installApi({ barcodeItems });
    const writes: RequestInit[] = [];
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/product-barcodes") && init?.method === "POST") {
        writes.push(init);
        if (writes.length === 1) return response({ error: { message: "Uncertain response" } }, 503);
      }
      return original(input, init);
    }));
    renderMetadata();
    await selectApples();
    const dialog = openDialog("Add barcode", "Add barcode");
    fireEvent.change(await screen.findByLabelText("Barcode"), { target: { value: "000456" } });
    fireEvent.change(screen.getByLabelText("Unit name"), { target: { value: "unsaved carton" } });
    fireEvent.click(dialog.getByRole("button", { name: "Add barcode" }));
    await screen.findByRole("button", { name: "Retry same barcode creation" });
    fireEvent.click(within(screen.getByRole("navigation", { name: "barcodes" })).getByRole("button", { name: "Next page" }));
    await screen.findByText("0020");
    fireEvent.click(screen.getByRole("button", { name: "First page barcodes" }));
    await screen.findByText("0019");
    expect(screen.getByLabelText("Product")).toHaveValue(productA);
    expect(screen.getByLabelText("Barcode")).toHaveValue("000456");
    expect(screen.getByLabelText("Unit name")).toHaveValue("unsaved carton");
    fireEvent.click(screen.getByRole("button", { name: "Retry same barcode creation" }));
    await waitFor(() => expect(screen.getByLabelText("Barcode")).toHaveValue(""));
    expect(writes).toHaveLength(2);
    expect(writes.map((write) => JSON.parse(String(write.body)))).toEqual([
      { product_id: productA, barcode: "000456" }, { product_id: productA, barcode: "000456" },
    ]);
    const originalKey = new Headers(writes[0].headers).get("Idempotency-Key");
    expect(originalKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Headers(writes[1].headers).get("Idempotency-Key")).toBe(originalKey);
  });

  it("locks category drafts and actions while a category is being saved", async () => {
    let finish: (value: Response) => void = () => undefined;
    const pendingCategory = new Promise<Response>((resolve) => { finish = resolve; });
    const fetcher = installApi({ pendingCategory });
    renderMetadata();
    await screen.findByText("Pantry");
    const dialog = openDialog("Add category", "Add category");
    await userEvent.type(screen.getByLabelText("New category"), "Frozen");
    await userEvent.click(dialog.getByRole("button", { name: "Add category" }));
    expect(screen.getByLabelText("New category")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add category" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Rename category" })).toBeDisabled();
    expect(fetcher.mock.calls.filter(([, request]) => request?.method === "POST")).toHaveLength(1);
    finish(new Response(JSON.stringify({ id: category, organization_id: orgA, name: "Frozen", created_at: "2026-10-22T08:00:00Z", updated_at: "2026-10-22T08:00:00Z" }), { status: 200 }));
    expect(await screen.findByText("Saved. The server returned the persisted metadata.")).toBeVisible();
    expect(screen.getByLabelText("New category")).toBeEnabled();
  });

  it("invalidates shared product references after saving metadata", async () => {
    installApi();
    const client = renderMetadata();
    client.setQueryData(["products", orgA], { items: [{ id: productA, category_id: category }] });
    await selectApples();
    await userEvent.selectOptions(screen.getByLabelText("Category"), "");
    const dialog = openDialog("Category assignment", "Assign category");
    await userEvent.click(dialog.getByRole("button", { name: "Save category" }));
    await waitFor(() => expect(client.getQueryState(["products", orgA])?.isInvalidated).toBe(true));
  });

  it("refreshes its product choices when the catalog invalidates shared products", async () => {
    const fetcher = installApi();
    const client = renderMetadata();
    await screen.findByRole("option", { name: /Apples/ });
    const productReads = () => fetcher.mock.calls.filter(([url]) => String(url).includes("/products?")).length;
    expect(productReads()).toBe(1);
    await client.invalidateQueries({ queryKey: ["products", orgA] });
    await waitFor(() => expect(productReads()).toBe(2));
  });

  it.each([false, true])("requires reviewing a refetched category before saving an old draft (dirty=%s)", async (dirty) => {
    const fetcher = installApi();
    const client = renderMetadata();
    await selectApples();
    if (dirty) await userEvent.selectOptions(screen.getByLabelText("Category"), "");
    const dialog = openDialog("Category assignment", "Assign category");
    const latestCategory = "40000000-0000-4000-8000-000000000001";
    client.setQueryData(["products", orgA, "metadata", "", 0], { items: [{ id: productA, organization_id: orgA, created_at: "2026-10-22T08:00:00Z", sku: "A-1", name: "Apples", unit: "each", safety_stock_milli: 0, category_id: latestCategory }] });
    expect(await screen.findByRole("alert")).toHaveTextContent("The saved category changed.");
    expect(dialog.getByRole("button", { name: "Save category" })).toBeDisabled();
    expect(fetcher.mock.calls.some(([, request]) => request?.method === "PATCH")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Discard draft and reload category" }));
    expect(screen.getByLabelText("Category")).toHaveValue(latestCategory);
    await userEvent.click(dialog.getByRole("button", { name: "Save category" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(expect.stringContaining(`/products/${productA}/metadata`), expect.objectContaining({ body: JSON.stringify({ category_id: latestCategory }) })));
  });

  it("announces a successful barcode mutation", async () => {
    installApi();
    renderMetadata();
    await selectApples();
    await userEvent.type(screen.getByLabelText("Barcode"), "000123");
    const dialog = openDialog("Add barcode", "Add barcode");
    await userEvent.click(dialog.getByRole("button", { name: "Add barcode" }));
    expect(await screen.findAllByText("Saved. The server returned the persisted metadata.")).not.toHaveLength(0);
  });
});
