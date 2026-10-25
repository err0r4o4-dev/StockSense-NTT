import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ProductMaintenance } from "./product-maintenance";

const organizationOne = "00000000-0000-4000-8000-000000000001";
const organizationTwo = "00000000-0000-4000-8000-000000000002";
const original = { id: "10000000-0000-4000-8000-000000000001", organization_id: organizationOne, created_at: "2026-10-22T08:00:00Z", sku: "OLD", name: "Apples", unit: "each", safety_stock_milli: 1000, category_id: null };

function mount(canWrite = true, conflict = false, pending?: Promise<Response>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: organizationOne, role: canWrite ? "organization_admin" : "viewer" }, { id: organizationTwo, role: canWrite ? "organization_admin" : "viewer" }] });
  const saved = vi.fn();
  const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PATCH" && pending) return pending;
    return new Response(JSON.stringify(init?.method === "PATCH" ? conflict ? { error: { code: "conflict", message: "Product details changed. Reload the latest product details before saving again." } } : { ...original, sku: "NEW", name: "Fresh apples", safety_stock_milli: 2500 } : { ...original, organization_id: new Headers(init?.headers).get("X-Organization-ID") }), { status: init?.method === "PATCH" && conflict ? 409 : 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetch);
  const component = (organizationId: string) => <QueryClientProvider client={client}><ProductMaintenance key={organizationId} organizationId={organizationId} productID={original.id} canWrite={canWrite} onSaved={saved} /></QueryClientProvider>;
  const view = render(component(organizationOne));
  return { fetch, saved, switchTenant: () => view.rerender(component(organizationTwo)) };
}

async function edit() {
  await userEvent.click(await screen.findByRole("button", { name: "Edit product details" }));
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("saves exact product values and original snapshot without changing the base unit", async () => {
  const { fetch, saved } = mount();
  await edit();
  expect(screen.getByText(/Base unit: each/)).toBeVisible();
  for (const [label, value] of [["Product SKU", "NEW"], ["Product display name", "Fresh apples"], ["Product safety stock (product units)", "2.5"]]) {
    await userEvent.clear(screen.getByLabelText(label));
    await userEvent.type(screen.getByLabelText(label), value);
  }
  await userEvent.click(screen.getByRole("button", { name: "Save product details" }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(expect.objectContaining({ sku: "NEW", safety_stock_milli: 2500 })));
  const request = fetch.mock.calls.find(([, init]) => init?.method === "PATCH");
  expect(JSON.parse(request![1]!.body as string)).toEqual({ sku: "NEW", name: "Fresh apples", safety_stock_milli: 2500, expected_sku: "OLD", expected_name: "Apples", expected_safety_stock_milli: 1000 });
  expect((request![1]!.headers as Headers).get("X-Organization-ID")).toBe(organizationOne);
});

it("retains conflicting edits until explicitly reloading current details", async () => {
  mount(true, true);
  await edit();
  await userEvent.type(screen.getByLabelText("Product display name"), " draft");
  await userEvent.click(screen.getByRole("button", { name: "Save product details" }));
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Product display name")).toHaveValue("Apples draft");
  await userEvent.click(screen.getByRole("button", { name: "Reload latest product details" }));
  await screen.findByRole("button", { name: "Edit product details" });
  expect(screen.queryByLabelText("Product display name")).not.toBeInTheDocument();
});

it.each(["", "1.0001", "1000000000.001"])("rejects invalid safety stock %s before sending an update", async (value) => {
  const { fetch } = mount();
  await edit();
  await userEvent.clear(screen.getByLabelText("Product safety stock (product units)"));
  if (value) await userEvent.type(screen.getByLabelText("Product safety stock (product units)"), value);
  await userEvent.click(screen.getByRole("button", { name: "Save product details" }));
  await waitFor(() => expect(screen.getByLabelText("Product safety stock (product units)")).toHaveAttribute("aria-invalid", "true"));
  expect(fetch.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
});

it("exposes read-only details without product mutation controls", async () => {
  mount(false);
  await screen.findByText("OLD · Apples");
  expect(screen.queryByRole("button", { name: "Edit product details" })).not.toBeInTheDocument();
});

it.each(["1e", "000000000000000000000000000000001"])("retains and rejects raw safety text %s", async (value) => {
  const { fetch } = mount();
  await edit();
  const input = screen.getByLabelText("Product safety stock (product units)");
  fireEvent.change(input, { target: { value } });
  await userEvent.click(screen.getByRole("button", { name: "Save product details" }));
  await waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
  expect(input).toHaveValue(value);
  expect(fetch.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
});

it.each([["0", 0], ["1000000000", 1_000_000_000_000], ["2.5", 2500]])("sends exact safety stock %s with its original snapshot", async (value, expected) => {
  const { fetch } = mount(true, true);
  await edit();
  const input = screen.getByLabelText("Product safety stock (product units)");
  fireEvent.change(input, { target: { value } });
  await userEvent.click(screen.getByRole("button", { name: "Save product details" }));
  await screen.findByRole("alert");
  expect(input).toHaveValue(value);
  const request = fetch.mock.calls.find(([, init]) => init?.method === "PATCH")!;
  expect(JSON.parse(String(request[1]?.body))).toEqual({ sku: original.sku, name: original.name, safety_stock_milli: expected, expected_sku: original.sku, expected_name: original.name, expected_safety_stock_milli: original.safety_stock_milli });
});

it("locks pending controls and isolates a late save from another tenant's draft", async () => {
  let finish!: (response: Response) => void;
  const { switchTenant, saved } = mount(true, false, new Promise<Response>((resolve) => { finish = resolve; }));
  await edit();
  await userEvent.click(screen.getByRole("button", { name: "Save product details" }));
  expect(screen.getByLabelText("Product SKU")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Discard product detail edits" })).toBeDisabled();
  switchTenant();
  await edit();
  await userEvent.type(screen.getByLabelText("Product display name"), " tenant two");
  await act(async () => finish(new Response(JSON.stringify(original), { status: 200, headers: { "Content-Type": "application/json" } })));
  expect(screen.getByLabelText("Product display name")).toHaveValue("Apples tenant two");
  expect(saved).not.toHaveBeenCalled();
});
