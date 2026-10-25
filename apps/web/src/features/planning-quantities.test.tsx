import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { Catalog } from "./products/catalog-page";

const organization = "00000000-0000-4000-8000-000000000001";
const reference = "00000000-0000-4000-8000-000000000002";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount(write?: () => Response) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "organization_admin" }] });
  const fetcher = vi.fn<typeof fetch>(async (_input, options) => options?.method === "POST"
    ? write?.() ?? new Response(JSON.stringify({ error: { code: "validation_error", message: "Fixture rejection; no saved result." } }), { status: 422 })
    : new Response(JSON.stringify({ items: [] })));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Catalog /></OrganizationContext></MemoryRouter></QueryClientProvider>);
  return fetcher;
}
const scope = (title: string) => {
  const action = title === "Create product" ? "Add product" : "Add supplier";
  if (!screen.queryByRole("dialog", { name: action })) fireEvent.click(screen.getByRole("button", { name: action }));
  return within(screen.getByRole("dialog", { name: action }));
};
const writes = (fetcher: ReturnType<typeof mount>) => fetcher.mock.calls.filter(([, options]) => options?.method === "POST");

it.each(["999999999999.99999", "1000000000.001", "9007199254740993", "1e3", "", "-1", "000000000000000000000000000000001"])("rejects raw safety stock %s before product creation", async (quantity) => {
  const fetcher = mount();
  const form = scope("Create product");
  for (const [label, value] of [["SKU", "APPLE"], ["Product name", "Apples"], ["Unit", "each"], ["Safety stock (product units)", quantity]]) fireEvent.change(form.getByLabelText(label), { target: { value } });
  fireEvent.submit(form.getByLabelText("SKU").closest("form")!);
  await form.findByRole("alert");
  expect(writes(fetcher)).toHaveLength(0);
});

it.each(["364.99999999999999999", "366", "1e2", "", "-1", "000000000000000000000000000000001"])("rejects raw supplier lead days %s before creation", async (quantity) => {
  const fetcher = mount();
  const form = scope("Create supplier");
  fireEvent.change(form.getByLabelText("Supplier name"), { target: { value: "Saved supplier" } });
  fireEvent.change(form.getByLabelText("Lead time (days)"), { target: { value: quantity } });
  fireEvent.submit(form.getByLabelText("Supplier name").closest("form")!);
  await form.findByRole("alert");
  expect(writes(fetcher)).toHaveLength(0);
});

it.each([["0", 0], ["1000000000", 1_000_000_000_000], ["1.25", 1250]])("submits product-unit safety stock %s as exact thousandths", async (quantity, expected) => {
  const fetcher = mount();
  const form = scope("Create product");
  for (const [label, value] of [["SKU", "APPLE"], ["Product name", "Apples"], ["Unit", "each"], ["Safety stock (product units)", quantity]]) fireEvent.change(form.getByLabelText(label), { target: { value } });
  fireEvent.submit(form.getByLabelText("SKU").closest("form")!);
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  expect(JSON.parse(String(writes(fetcher)[0][1]?.body))).toEqual({ sku: "APPLE", name: "Apples", unit: "each", safety_stock_milli: expected });
});

it.each(["0", "365", "0002"])("submits exact supplier lead days %s as an integer", async (quantity) => {
  const fetcher = mount();
  const form = scope("Create supplier");
  fireEvent.change(form.getByLabelText("Supplier name"), { target: { value: "Saved supplier" } });
  fireEvent.change(form.getByLabelText("Lead time (days)"), { target: { value: quantity } });
  fireEvent.submit(form.getByLabelText("Supplier name").closest("form")!);
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  expect(JSON.parse(String(writes(fetcher)[0][1]?.body))).toEqual({ name: "Saved supplier", lead_time_days: Number(quantity) });
});

it("keeps a reset catalog blank distinct from explicit zero", async () => {
  const fetcher = mount(() => new Response(JSON.stringify({ id: reference, organization_id: organization, name: "Saved supplier", lead_time_days: 0, created_at: "2026-10-20T15:00:00Z" })));
  const form = scope("Create supplier");
  fireEvent.change(form.getByLabelText("Supplier name"), { target: { value: "Saved supplier" } });
  fireEvent.change(form.getByLabelText("Lead time (days)"), { target: { value: "0" } });
  fireEvent.submit(form.getByLabelText("Supplier name").closest("form")!);
  await waitFor(() => expect(form.getByLabelText("Lead time (days)")).toHaveValue(""));
  scope("Create supplier");
  fireEvent.change(form.getByLabelText("Supplier name"), { target: { value: "Another supplier" } });
  fireEvent.submit(form.getByLabelText("Supplier name").closest("form")!);
  await form.findByRole("alert");
  expect(writes(fetcher)).toHaveLength(1);
});
