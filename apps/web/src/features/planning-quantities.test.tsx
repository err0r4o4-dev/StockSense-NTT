import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { Catalog, OrganizationContext } from "../app";
import { Intelligence } from "./operations";

const organization = "00000000-0000-4000-8000-000000000001";
const reference = "00000000-0000-4000-8000-000000000002";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount(simulation = false, write?: () => Response) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "organization_admin" }] });
  const fetcher = vi.fn<typeof fetch>(async (_input, options) => options?.method === "POST"
    ? write?.() ?? new Response(JSON.stringify({ error: { code: "validation_error", message: "Fixture rejection; no saved result." } }), { status: 422 })
    : new Response(JSON.stringify({ items: simulation ? [{ id: reference, name: "Saved reference" }] : [] })));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext>{simulation ? <Intelligence /> : <Catalog />}</OrganizationContext></MemoryRouter></QueryClientProvider>);
  return fetcher;
}
const scope = (title: string) => within(screen.getByRole("heading", { name: title }).closest("form")!);
const writes = (fetcher: ReturnType<typeof mount>) => fetcher.mock.calls.filter(([, options]) => options?.method === "POST");

it.each(["999999999999.99999", "1000000000001", "9007199254740993", "1e3", "", "-1", "000000000000000000000000000000001"])("rejects raw safety stock %s before product creation", async (quantity) => {
  const fetcher = mount();
  const form = scope("Create product");
  for (const [label, value] of [["SKU", "APPLE"], ["Product name", "Apples"], ["Unit", "each"], ["Safety stock (thousandths)", quantity]]) fireEvent.change(form.getByLabelText(label), { target: { value } });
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

async function simulationInput() {
  const form = scope("Run simulation");
  await waitFor(() => expect(form.getByLabelText("Branch")).not.toBeDisabled());
  fireEvent.change(form.getByLabelText("Branch"), { target: { value: reference } });
  fireEvent.change(form.getByLabelText("Product"), { target: { value: reference } });
  for (const label of ["Hypothetical transfer (thousandths)", "Hypothetical purchase (thousandths)", "Arrival day"]) fireEvent.change(form.getByLabelText(label), { target: { value: "0" } });
  return form;
}
for (const label of ["Hypothetical transfer (thousandths)", "Hypothetical purchase (thousandths)", "Arrival day"]) {
  it.each(["0.0000000000000000000001", "88.99999999999999999", "1000000000001", "9007199254740993", "1e1", "", "-1", "000000000000000000000000000000001"])(`rejects raw ${label} %s before simulation`, async (quantity) => {
    const fetcher = mount(true);
    const form = await simulationInput();
    fireEvent.change(form.getByLabelText(label), { target: { value: quantity } });
    fireEvent.submit(form.getByLabelText("Arrival day").closest("form")!);
    await form.findByRole("alert");
    expect(writes(fetcher)).toHaveLength(0);
  });
}

it.each([["0", "1000000000000", "89"], ["0001250", "0", "0"]])("preserves exact simulation quantities %s/%s and day %s", async (transfer, purchase, arrival) => {
  const fetcher = mount(true);
  const form = await simulationInput();
  for (const [label, value] of [["Hypothetical transfer (thousandths)", transfer], ["Hypothetical purchase (thousandths)", purchase], ["Arrival day", arrival]]) fireEvent.change(form.getByLabelText(label), { target: { value } });
  fireEvent.submit(form.getByLabelText("Arrival day").closest("form")!);
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  expect(JSON.parse(String(writes(fetcher)[0][1]?.body))).toEqual({ branch_id: reference, product_id: reference, transfer_milli: Number(transfer), purchase_milli: Number(purchase), arrival_day: Number(arrival) });
});

it("preserves separate constrained arrival days and safety-stock override", async () => {
  const fetcher = mount(true);
  const form = await simulationInput();
  fireEvent.change(form.getByLabelText("Supplier context (optional)"), { target: { value: reference } });
  fireEvent.change(form.getByLabelText("Source context (optional)"), { target: { value: reference } });
  fireEvent.change(form.getByLabelText("Transfer arrival day (optional)"), { target: { value: "7" } });
  fireEvent.change(form.getByLabelText("Purchase arrival day (optional)"), { target: { value: "12" } });
  fireEvent.change(form.getByLabelText("Scenario safety stock (optional, thousandths)"), { target: { value: "0001250" } });
  fireEvent.submit(form.getByLabelText("Arrival day").closest("form")!);
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  expect(JSON.parse(String(writes(fetcher)[0][1]?.body))).toEqual({ branch_id: reference, product_id: reference, supplier_id: reference, source_location_id: reference, transfer_milli: 0, purchase_milli: 0, arrival_day: 0, transfer_arrival_day: 7, purchase_arrival_day: 12, safety_stock_milli: 1250 });
});

it.each([["Transfer arrival day (optional)", "89.1"], ["Purchase arrival day (optional)", "90"], ["Scenario safety stock (optional, thousandths)", "1000000000001"]])("rejects out-of-bound constrained simulation input %s", async (label, value) => {
  const fetcher = mount(true);
  const form = await simulationInput();
  fireEvent.change(form.getByLabelText(label), { target: { value } });
  fireEvent.submit(form.getByLabelText("Arrival day").closest("form")!);
  await form.findByRole("alert");
  expect(writes(fetcher)).toHaveLength(0);
});

it.each(["0", "1000000000000", "0001250"])("submits exact safety stock %s as an integer", async (quantity) => {
  const fetcher = mount();
  const form = scope("Create product");
  for (const [label, value] of [["SKU", "APPLE"], ["Product name", "Apples"], ["Unit", "each"], ["Safety stock (thousandths)", quantity]]) fireEvent.change(form.getByLabelText(label), { target: { value } });
  fireEvent.submit(form.getByLabelText("SKU").closest("form")!);
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  expect(JSON.parse(String(writes(fetcher)[0][1]?.body))).toEqual({ sku: "APPLE", name: "Apples", unit: "each", safety_stock_milli: Number(quantity) });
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
  const fetcher = mount(false, () => new Response(JSON.stringify({ id: reference, organization_id: organization, name: "Saved supplier", lead_time_days: 0, created_at: "2026-10-20T15:00:00Z" })));
  const form = scope("Create supplier");
  fireEvent.change(form.getByLabelText("Supplier name"), { target: { value: "Saved supplier" } });
  fireEvent.change(form.getByLabelText("Lead time (days)"), { target: { value: "0" } });
  fireEvent.submit(form.getByLabelText("Supplier name").closest("form")!);
  await waitFor(() => expect(form.getByLabelText("Lead time (days)")).toHaveValue(""));
  fireEvent.change(form.getByLabelText("Supplier name"), { target: { value: "Another supplier" } });
  fireEvent.submit(form.getByLabelText("Supplier name").closest("form")!);
  await form.findByRole("alert");
  expect(writes(fetcher)).toHaveLength(1);
});
