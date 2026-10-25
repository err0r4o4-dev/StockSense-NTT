import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { Catalog } from "./catalog-page";
import { I18nProvider } from "../../i18n/provider";

const org = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";
const product = { id, organization_id: org, name: "Saved product", sku: "SKU-1", unit: "each", safety_stock_milli: 0, category_id: null, created_at: "2026-10-22T08:00:00Z" };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount(resource: "products" | "suppliers", denied = false) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const record = resource === "products" ? product : { id, organization_id: org, name: "Saved supplier", lead_time_days: 0, created_at: product.created_at };
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith(`/${resource}/${id}`)) return denied ? json({}, 403) : json(record);
    if (url.pathname.endsWith(`/${resource}`)) return json({ items: [record] });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "viewer" }] });
  render(<I18nProvider initialLocale="en"><QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Catalog view={resource} /></OrganizationContext></MemoryRouter></QueryClientProvider></I18nProvider>);
  return fetcher;
}

it("applies status immediately with the current search and cancels the pending debounce", async () => {
  const fetcher = mount("products");
  const directory = within(screen.getByRole("region", { name: "Products directory" }));
  await directory.findByText("Saved product");
  const before = fetcher.mock.calls.length;
  fireEvent.change(directory.getByLabelText("Search product SKU or name"), { target: { value: "  SKU_ %  " } });
  fireEvent.change(directory.getByLabelText("Catalog status"), { target: { value: "all" } });
  await waitFor(() => expect(fetcher.mock.calls.some(([input]) => {
    const url = new URL(String(input), "http://localhost");
    return url.searchParams.get("search") === "  SKU_ %  " && url.searchParams.get("status") === "all";
  })).toBe(true));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
  expect(fetcher.mock.calls).toHaveLength(before + 1);
  fireEvent.click(directory.getByRole("button", { name: "Clear filters" }));
  expect(directory.getByLabelText("Catalog status")).toHaveValue("active");
  expect(directory.getByLabelText("Search product SKU or name")).toHaveValue("");
});

it.each(["products", "suppliers"] as const)("opens %s details from the row without another lookup", async (resource) => {
  mount(resource);
  const record = resource === "products" ? "Saved product" : "Saved supplier";
  const button = await screen.findByRole("button", { name: `View details for ${record}` });
  expect(screen.queryByLabelText("Search products")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Find a catalog supplier")).not.toBeInTheDocument();
  fireEvent.click(button);
  expect(await screen.findByRole("heading", { name: resource === "products" ? "Product details" : "Supplier details", level: 2 })).toBeVisible();
  expect(screen.queryByLabelText("Search products")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Find a catalog supplier")).not.toBeInTheDocument();
});

it("does not expose product metadata after a denied detail read", async () => {
  mount("products", true);
  fireEvent.click(await screen.findByRole("button", { name: "View details for Saved product" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load");
  expect(screen.queryByText("Barcode identifiers")).not.toBeInTheDocument();
});
