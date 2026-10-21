import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

function renderMetadata(role = "organization_admin", switchable = false) {
  sessionStorage.setItem("stocksense.organizationId", orgA);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: orgA, name: "One", role }, { id: orgB, name: "Two", role }] });
  render(<QueryClientProvider client={client}><OrganizationContext>{switchable && <OrganizationSwitch />}<ProductMetadata /></OrganizationContext></QueryClientProvider>);
  return client;
}

async function selectApples() {
  await screen.findByRole("option", { name: /Apples/ });
  await userEvent.selectOptions(screen.getByLabelText("Product"), productA);
}

function installApi({ failProducts = false, barcodeItems = [{ id: "barcode-1", product_id: productA, barcode: "001234" }], pendingBarcode, pendingCategory }: { failProducts?: boolean; barcodeItems?: Array<{ id: string; product_id: string; barcode: string }>; pendingBarcode?: Promise<Response>; pendingCategory?: Promise<Response> } = {}) {
  const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith(`/products/${productA}`)) return response({ id: productA, sku: "A-1", name: "Apples", unit: "each", safety_stock_milli: 0, category_id: category });
    if (url.endsWith(`/products/${productB}`)) return response({ id: productB, sku: "B-1", name: "Beans", unit: "can", safety_stock_milli: 0, category_id: null });
    if (url.includes("/products?") || url.endsWith("/products")) return failProducts ? response({ error: { message: "Catalog offline" } }, 500) : response({ items: [{ id: productA, sku: "A-1", name: "Apples", unit: "each", category_id: category }, { id: productB, sku: "B-1", name: "Beans", unit: "can", category_id: null }] });
    if (url.includes("/product-categories") && init?.method === "POST" && pendingCategory) return pendingCategory;
    if (url.includes("/product-categories")) return response({ items: [{ id: category, name: "Pantry" }] });
    if (url.includes("/product-barcodes") && init?.method === "POST" && pendingBarcode) return pendingBarcode;
    if (url.includes("/product-barcodes")) {
      const query = new URL(url, "http://localhost").searchParams;
      const offset = Number(query.get("offset") ?? 0);
      const limit = Number(query.get("limit") ?? 100);
      return response({ items: barcodeItems.filter((item) => item.product_id === query.get("product_id")).slice(offset, offset + limit) });
    }
    if (url.includes("/product-units") && init?.method === "POST") return response({ id: "unit-fixture", ...JSON.parse(String(init.body)) });
    if (url.includes("/product-units")) return response({ items: url.includes(productA) ? [{ id: "unit-1", product_id: productA, name: "carton", conversion_milli: 12000 }] : [] });
    if (url.includes("/metadata")) return response({ id: productA, category_id: null });
    if (init?.method === "POST") return response({ id: "created" });
    return response({ items: [] });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("ProductMetadata", () => {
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
    await userEvent.selectOptions(screen.getByLabelText("Category"), "");
    await userEvent.click(screen.getByRole("button", { name: "Save category" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/products/${productA}/metadata`), expect.objectContaining({ method: "PATCH", body: JSON.stringify({ category_id: null }) })));
  });

  it("keeps barcode leading zeros as a string", async () => {
    const fetch = installApi();
    renderMetadata();
    await selectApples();
    await screen.findByText("001234");
    await userEvent.type(screen.getByLabelText("Barcode"), "000123");
    await userEvent.click(screen.getByRole("button", { name: "Add barcode" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/product-barcodes"), expect.objectContaining({ body: JSON.stringify({ product_id: productA, barcode: "000123" }) })));
  });

  it("validates a descriptive unit as an integer within the API range", async () => {
    installApi();
    renderMetadata();
    await selectApples();
    await userEvent.type(screen.getByLabelText("Unit name"), "case");
    await userEvent.type(screen.getByLabelText("Conversion (thousandths)"), "1.5");
    await userEvent.click(screen.getByRole("button", { name: "Add unit" }));
    expect(await screen.findByText("Enter an integer from 1 to 1000000000000.")).toBeVisible();
  });

  it.each(["999999999999.99999", "1e3", " ", "0", "1000000000001", "9007199254740993", "000000000000000000000000000000001"])("rejects raw unit conversion %s before sending", async (value) => {
    const fetch = installApi();
    renderMetadata();
    await selectApples();
    await userEvent.type(screen.getByLabelText("Unit name"), "case");
    fireEvent.change(screen.getByLabelText("Conversion (thousandths)"), { target: { value } });
    await userEvent.click(screen.getByRole("button", { name: "Add unit" }));
    expect(await screen.findByText("Enter an integer from 1 to 1000000000000.")).toBeVisible();
    expect(screen.getByLabelText("Conversion (thousandths)")).toHaveValue(value);
    expect(fetch.mock.calls.filter(([input, init]) => String(input).includes("/product-units") && init?.method === "POST")).toHaveLength(0);
  });

  it.each(["1", "1000000000000", "00012000"])("serializes exact unit conversion %s and resets to blank", async (value) => {
    const fetch = installApi();
    renderMetadata();
    await selectApples();
    await userEvent.type(screen.getByLabelText("Unit name"), "case");
    fireEvent.change(screen.getByLabelText("Conversion (thousandths)"), { target: { value } });
    await userEvent.click(screen.getByRole("button", { name: "Add unit" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/product-units"), expect.objectContaining({ body: JSON.stringify({ product_id: productA, name: "case", conversion_milli: Number(value) }) })));
    await waitFor(() => expect(screen.getByLabelText("Conversion (thousandths)")).toHaveValue(""));
    await userEvent.type(screen.getByLabelText("Unit name"), "another");
    await userEvent.click(screen.getByRole("button", { name: "Add unit" }));
    expect(await screen.findByText("Enter an integer from 1 to 1000000000000.")).toBeVisible();
    expect(fetch.mock.calls.filter(([input, init]) => String(input).includes("/product-units") && init?.method === "POST")).toHaveLength(1);
  });

  it("resets product-scoped forms and history when the selected product changes", async () => {
    installApi();
    renderMetadata();
    await selectApples();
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
    expect(screen.getByRole("button", { name: "Save category" })).toBeDisabled();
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
    await userEvent.type(screen.getByLabelText("Barcode"), "000123");
    await userEvent.click(screen.getByRole("button", { name: "Add barcode" }));
    await userEvent.selectOptions(screen.getByLabelText("Product"), productB);
    rejectBarcode(new Error("Late duplicate barcode"));
    await waitFor(() => expect(screen.getByLabelText("Barcode")).toHaveValue(""));
    expect(screen.queryByText(/Late duplicate barcode/)).not.toBeInTheDocument();
  });

  it("keeps the 21st barcode behind an honest next-page control", async () => {
    const barcodeItems = Array.from({ length: 21 }, (_, index) => ({ id: `barcode-${index}`, product_id: productA, barcode: String(index).padStart(4, "0") }));
    const fetch = installApi({ barcodeItems });
    renderMetadata();
    await selectApples();
    await screen.findByText("0019");
    expect(screen.queryByText("0020")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "More barcodes" }));
    expect(await screen.findByText("0020")).toBeVisible();
    expect(screen.queryByText("0019")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More barcodes" })).not.toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => String(url).includes("offset=20"))).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Previous barcodes" }));
    expect(await screen.findByText("0019")).toBeVisible();
  });

  it("locks category drafts and actions while a category is being saved", async () => {
    let finish: (value: Response) => void = () => undefined;
    const pendingCategory = new Promise<Response>((resolve) => { finish = resolve; });
    const fetcher = installApi({ pendingCategory });
    renderMetadata();
    await screen.findByText("Pantry");
    await userEvent.type(screen.getByLabelText("New category"), "Frozen");
    await userEvent.click(screen.getByRole("button", { name: "Add category" }));
    expect(screen.getByLabelText("New category")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add category" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Rename category" })).toBeDisabled();
    expect(fetcher.mock.calls.filter(([, request]) => request?.method === "POST")).toHaveLength(1);
    finish(new Response(JSON.stringify({ id: "saved-category", name: "Frozen" }), { status: 200 }));
    expect(await screen.findByText("Saved. The server returned the persisted metadata.")).toBeVisible();
    expect(screen.getByLabelText("New category")).toBeEnabled();
  });

  it("invalidates shared product references after saving metadata", async () => {
    installApi();
    const client = renderMetadata();
    client.setQueryData(["products", orgA], { items: [{ id: productA, category_id: category }] });
    await selectApples();
    await userEvent.selectOptions(screen.getByLabelText("Category"), "");
    await userEvent.click(screen.getByRole("button", { name: "Save category" }));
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
    const latestCategory = "40000000-0000-4000-8000-000000000001";
    client.setQueryData(["products", orgA, "metadata", "", 0], { items: [{ id: productA, name: "Apples", category_id: latestCategory }] });
    expect(await screen.findByRole("alert")).toHaveTextContent("The saved category changed.");
    expect(screen.getByRole("button", { name: "Save category" })).toBeDisabled();
    expect(fetcher.mock.calls.some(([, request]) => request?.method === "PATCH")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Discard draft and reload category" }));
    expect(screen.getByLabelText("Category")).toHaveValue(latestCategory);
    await userEvent.click(screen.getByRole("button", { name: "Save category" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(expect.stringContaining(`/products/${productA}/metadata`), expect.objectContaining({ body: JSON.stringify({ category_id: latestCategory }) })));
  });

  it("announces a successful barcode mutation", async () => {
    installApi();
    renderMetadata();
    await selectApples();
    await userEvent.type(screen.getByLabelText("Barcode"), "000123");
    await userEvent.click(screen.getByRole("button", { name: "Add barcode" }));
    expect(await screen.findByText("Saved. The server returned the persisted metadata.")).toBeVisible();
  });
});
