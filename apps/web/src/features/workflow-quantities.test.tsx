import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { PurchaseOrders, Replenishments, Transfers } from "./workflows";

const organization = "00000000-0000-4000-8000-000000000001";
const reference = "00000000-0000-4000-8000-000000000002";
const destination = "00000000-0000-4000-8000-000000000003";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
const flows = [
  { label: "purchase", Component: PurchaseOrders, heading: "Create purchase order", path: "/purchase-orders" },
  { label: "transfer", Component: Transfers, heading: "Create transfer", path: "/transfers" },
  { label: "replenishment", Component: Replenishments, heading: "Create replenishment", path: "/replenishments" },
];
function mount(Component: typeof Transfers, write?: (options?: RequestInit) => Response) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "inventory_operator" }] });
  const fetcher = vi.fn<typeof fetch>(async (input, options) => options?.method === "POST"
    ? write?.(options) ?? new Response(JSON.stringify({ error: { code: "validation_error", message: "Fixture rejection; no backend persistence." } }), { status: 422 })
    : new Response(JSON.stringify({ items: String(input).endsWith("/organizations") ? [{ id: organization, role: "inventory_operator" }] : /\/(products|locations|suppliers)(?:\?|$)/.test(String(input)) ? [{ id: reference, name: "Saved reference" }, { id: destination, name: "Saved destination" }] : [], next_offset: null })));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Component /></OrganizationContext></MemoryRouter></QueryClientProvider>);
  return fetcher;
}
function scopedForm(heading: string) {
  if (!screen.queryByRole("dialog", { name: heading })) fireEvent.click(screen.getByRole("button", { name: heading }));
  return within(screen.getByRole("dialog", { name: heading }));
}
async function fillCreation(heading: string, quantity: string) {
  const scope = scopedForm(heading);
  await waitFor(() => expect(scope.getByLabelText("Product")).not.toBeDisabled());
  for (const select of scope.getAllByRole("combobox")) fireEvent.change(select, { target: { value: select.getAttribute("name") === "destination_location_id" ? destination : reference } });
  const date = scope.queryByLabelText("Expected date");
  if (date) fireEvent.change(date, { target: { value: "2026-10-25" } });
  fireEvent.change(scope.getByLabelText("Quantity (product units)"), { target: { value: quantity } });
  fireEvent.submit(scope.getByLabelText("Quantity (product units)").closest("form")!);
  return scope;
}
for (const flow of flows) {
  it(`creates a multi-product ${flow.label} atomically with exact decimal units`, async () => {
    const fetcher = mount(flow.Component);
    const scope = scopedForm(flow.heading);
    await waitFor(() => expect(scope.getByLabelText("Product")).not.toBeDisabled());
    for (const select of scope.getAllByRole("combobox")) fireEvent.change(select, { target: { value: select.getAttribute("name") === "destination_location_id" ? destination : reference } });
    const date = scope.queryByLabelText("Expected date");
    if (date) fireEvent.change(date, { target: { value: "2026-10-25" } });
    fireEvent.click(scope.getByRole("button", { name: "Add line item" }));
    fireEvent.change(scope.getByLabelText("Product 2"), { target: { value: destination } });
    fireEvent.change(scope.getByLabelText("Quantity (product units)"), { target: { value: "1.25" } });
    fireEvent.change(scope.getByLabelText("Quantity 2 (product units)"), { target: { value: "2.5" } });
    fireEvent.submit(scope.getByLabelText("Quantity (product units)").closest("form")!);
    await waitFor(() => expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1));
    const request = fetcher.mock.calls.find(([, options]) => options?.method === "POST")!;
    expect(JSON.parse(String(request[1]?.body)).items).toEqual([{ product_id: reference, quantity_milli: 1250 }, { product_id: destination, quantity_milli: 2500 }]);
  });
  it(`rejects duplicate ${flow.label} products and preserves values after removing a line`, async () => {
    const fetcher = mount(flow.Component);
    const scope = scopedForm(flow.heading);
    await waitFor(() => expect(scope.getByLabelText("Product")).not.toBeDisabled());
    for (const select of scope.getAllByRole("combobox")) fireEvent.change(select, { target: { value: select.getAttribute("name") === "destination_location_id" ? destination : reference } });
    const date = scope.queryByLabelText("Expected date");
    if (date) fireEvent.change(date, { target: { value: "2026-10-25" } });
    fireEvent.click(scope.getByRole("button", { name: "Add line item" }));
    fireEvent.change(scope.getByLabelText("Product 2"), { target: { value: reference } });
    fireEvent.change(scope.getByLabelText("Quantity (product units)"), { target: { value: "1.25" } });
    fireEvent.change(scope.getByLabelText("Quantity 2 (product units)"), { target: { value: "0.001" } });
    fireEvent.submit(scope.getByLabelText("Quantity (product units)").closest("form")!);
    expect(await scope.findByText("Choose each product only once.")).toBeVisible();
    expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
    fireEvent.click(scope.getByRole("button", { name: "Remove item 1" }));
    expect(scope.getByLabelText("Quantity (product units)")).toHaveValue("0.001");
    fireEvent.submit(scope.getByLabelText("Quantity (product units)").closest("form")!);
    await waitFor(() => expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1));
  });
  it.each(["999999999999.99999", "1000000000001", "9007199254740993", "1e3", "", "0", "000000000000000000000000000000001"])(`rejects raw ${flow.label} quantity %s without a write`, async (quantity) => {
    const fetcher = mount(flow.Component);
    const scope = await fillCreation(flow.heading, quantity);
    await scope.findByRole("alert");
    expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  });
  it.each([["0.001", 1], ["1000000000", 1000000000000], ["0001.250", 1250]])(`submits exact ${flow.label} quantity %s as an integer`, async (quantity, expected) => {
    const fetcher = mount(flow.Component);
    await fillCreation(flow.heading, quantity);
    await waitFor(() => expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1));
    const request = fetcher.mock.calls.find(([, options]) => options?.method === "POST")!;
    expect(request[0]).toBe(`/api/v1${flow.path}`);
    expect(JSON.parse(String(request[1]?.body)).items[0].quantity_milli).toBe(expected);
  });
}

for (const Component of [PurchaseOrders, Transfers]) {
  it(`resets textual receipt defaults and validates re-entry for ${Component.name}`, async () => {
    const fetcher = mount(Component, () => new Response(JSON.stringify({ id: reference, organization_id: organization, status: "partially_received", created_at: "2026-10-20T15:00:00Z", version: 1 })));
    const scope = scopedForm(Component === Transfers ? "Receive transfer" : "Receive order");
    await waitFor(() => expect(scope.getByLabelText("Received product")).not.toBeDisabled());
    const fillReferences = () => {
      fireEvent.change(scope.getByLabelText(Component === Transfers ? "Transfer ID" : "Purchase order ID"), { target: { value: reference } });
      fireEvent.change(scope.getByLabelText("Received product"), { target: { value: reference } });
    };
    fillReferences();
    fireEvent.change(scope.getByLabelText("Accepted quantity (product units)"), { target: { value: "0001.250" } });
    fireEvent.submit(scope.getByLabelText("Accepted quantity (product units)").closest("form")!);
    await waitFor(() => expect(scope.getByLabelText(Component === Transfers ? "Transfer ID" : "Purchase order ID")).toHaveValue(""));
    expect(scope.getByLabelText("Accepted quantity (product units)")).toHaveValue("0");
    expect(scope.getByLabelText("Damaged / rejected quantity (product units)")).toHaveValue("0");
    scopedForm(Component === Transfers ? "Receive transfer" : "Receive order");
    fillReferences();
    fireEvent.change(scope.getByLabelText("Accepted quantity (product units)"), { target: { value: "999999999999.99999" } });
    expect(scope.getByLabelText("Accepted quantity (product units)")).toHaveValue("999999999999.99999");
    fireEvent.submit(scope.getByLabelText("Accepted quantity (product units)").closest("form")!);
    await scope.findByRole("alert");
    expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  });

  it.each([["0", "0", "", "greater than zero"], ["0", "1", "", "reason is required"]])(`preserves receipt total/reason guards for ${Component.name}`, async (accepted, rejected, reason, error) => {
    const fetcher = mount(Component);
    const scope = scopedForm(Component === Transfers ? "Receive transfer" : "Receive order");
    await waitFor(() => expect(scope.getByLabelText("Received product")).not.toBeDisabled());
    fireEvent.change(scope.getByLabelText(Component === Transfers ? "Transfer ID" : "Purchase order ID"), { target: { value: reference } });
    fireEvent.change(scope.getByLabelText("Received product"), { target: { value: reference } });
    fireEvent.change(scope.getByLabelText("Accepted quantity (product units)"), { target: { value: accepted } });
    fireEvent.change(scope.getByLabelText("Damaged / rejected quantity (product units)"), { target: { value: rejected } });
    fireEvent.change(scope.getByLabelText("Damage / rejection reason"), { target: { value: reason } });
    fireEvent.submit(scope.getByLabelText("Accepted quantity (product units)").closest("form")!);
    expect(await scope.findByRole("alert")).toHaveTextContent(error);
    expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  });

  it.each(["999999999999.99999", "1000000000001", "1e3", "", "-1"])(`rejects raw received quantity %s for ${Component.name}`, async (quantity) => {
    const fetcher = mount(Component);
    const scope = scopedForm(Component === Transfers ? "Receive transfer" : "Receive order");
    await waitFor(() => expect(scope.getByLabelText("Received product")).not.toBeDisabled());
    fireEvent.change(scope.getByLabelText(Component === Transfers ? "Transfer ID" : "Purchase order ID"), { target: { value: reference } });
    fireEvent.change(scope.getByLabelText("Received product"), { target: { value: reference } });
    fireEvent.change(scope.getByLabelText("Accepted quantity (product units)"), { target: { value: quantity } });
    fireEvent.submit(scope.getByLabelText("Accepted quantity (product units)").closest("form")!);
    await scope.findByRole("alert");
    expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  });
  it.each(["999999999999.99999", "1000000000001", "1e3", "", "-1", "000000000000000000000000000000001"])(`rejects raw damaged quantity %s for ${Component.name}`, async (quantity) => {
    const fetcher = mount(Component);
    const scope = scopedForm(Component === Transfers ? "Receive transfer" : "Receive order");
    await waitFor(() => expect(scope.getByLabelText("Received product")).not.toBeDisabled());
    fireEvent.change(scope.getByLabelText(Component === Transfers ? "Transfer ID" : "Purchase order ID"), { target: { value: reference } });
    fireEvent.change(scope.getByLabelText("Received product"), { target: { value: reference } });
    fireEvent.change(scope.getByLabelText("Accepted quantity (product units)"), { target: { value: "1" } });
    fireEvent.change(scope.getByLabelText("Damaged / rejected quantity (product units)"), { target: { value: quantity } });
    fireEvent.change(scope.getByLabelText("Damage / rejection reason"), { target: { value: "Damaged packaging" } });
    fireEvent.submit(scope.getByLabelText("Accepted quantity (product units)").closest("form")!);
    await scope.findByRole("alert");
    expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  });
  it.each([["0", "1000000000", 0, 1000000000000], ["1000000000", "0", 1000000000000, 0], ["0001.250", "0000.500", 1250, 500]])(`preserves exact accepted/rejected quantities for ${Component.name}: %s/%s`, async (accepted, rejected, acceptedMilli, rejectedMilli) => {
    const fetcher = mount(Component);
    const scope = scopedForm(Component === Transfers ? "Receive transfer" : "Receive order");
    await waitFor(() => expect(scope.getByLabelText("Received product")).not.toBeDisabled());
    fireEvent.change(scope.getByLabelText(Component === Transfers ? "Transfer ID" : "Purchase order ID"), { target: { value: reference } });
    fireEvent.change(scope.getByLabelText("Received product"), { target: { value: reference } });
    fireEvent.change(scope.getByLabelText("Accepted quantity (product units)"), { target: { value: accepted } });
    fireEvent.change(scope.getByLabelText("Damaged / rejected quantity (product units)"), { target: { value: rejected } });
    fireEvent.change(scope.getByLabelText("Damage / rejection reason"), { target: { value: "Damaged packaging" } });
    fireEvent.submit(scope.getByLabelText("Accepted quantity (product units)").closest("form")!);
    await waitFor(() => expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1));
    const request = fetcher.mock.calls.find(([, options]) => options?.method === "POST")!;
    expect(JSON.parse(String(request[1]?.body)).items[0]).toEqual({ product_id: reference, quantity_milli: acceptedMilli, rejected_milli: rejectedMilli, rejection_reason: "Damaged packaging" });
    expect(new Headers(request[1]?.headers).get("X-Organization-ID")).toBe(organization);
  });
}
