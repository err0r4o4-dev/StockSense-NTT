import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { formatQuantity } from "../i18n/core";
import { Inventory } from "./operations";

const organization = "00000000-0000-4000-8000-000000000001";
const saved = { actor: "saved-ledger-actor", created_at: "2026-10-20T15:00:00Z", id: "00000000-0000-4000-8000-000000000010", location_id: "00000000-0000-4000-8000-000000000003", location_name: "Backroom", organization_id: organization, product_id: "00000000-0000-4000-8000-000000000004", product_name: "Rice", quantity_milli: -1250, reason: "Saved count correction", reference_id: null, sku: "00001" };
const response = (items: unknown[]) => new Response(JSON.stringify({ items }));

it("keeps immutable movement references in read-only details without adding requests", async () => {
  const { fetcher } = mount(async () => response([saved]));
  const table = await screen.findByRole("table", { name: "Saved inventory movements" });
  expect(within(table).queryByText(saved.product_id)).not.toBeInTheDocument();
  const calls = fetcher.mock.calls.length;
  await userEvent.click(within(table).getByRole("button", { name: "View details" }));
  const dialog = screen.getByRole("dialog", { name: "Movement details" });
  expect(within(dialog).getByText(saved.product_id)).toBeVisible();
  expect(within(dialog).getByText(saved.actor)).toBeVisible();
  expect(within(dialog).getByText("-1,250")).toBeVisible();
  expect(fetcher.mock.calls).toHaveLength(calls);
});
function TenantSwitch() {
  const { setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId("00000000-0000-4000-8000-000000000002")}>Switch ledger tenant</button>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function mount(movements: (url: string, options?: RequestInit) => Promise<Response>) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 20_000 } } });
  const fetcher = vi.fn<typeof fetch>(async (input, options) => String(input).includes("/inventory/movements") ? movements(String(input), options) : response([]));
  vi.stubGlobal("fetch", fetcher);
  const view = render(<QueryClientProvider client={client}><OrganizationContext><TenantSwitch /><Inventory /></OrganizationContext></QueryClientProvider>);
  return { client, fetcher, view };
}

it("exposes exact signed quantity, saved reason and actor instead of depending on generic property order", async () => {
  const { fetcher } = mount(async () => response([saved]));
  const table = await screen.findByRole("table", { name: "Saved inventory movements" });
  expect(table).toHaveTextContent("-1.25 product units");
  expect(table).toHaveTextContent("Saved count correction");
  expect(table).toHaveTextContent("saved-ledger-actor");
  expect(table).toHaveTextContent("00001");
  expect(table).toHaveTextContent("Rice");
  expect(table).toHaveTextContent("Backroom");
  expect(table).toHaveTextContent("Oct 20, 2026");
  expect(within(table).getByRole("columnheader", { name: "Signed quantity" })).toBeVisible();
  await userEvent.click(screen.getByText("About stock movements"));
  expect(screen.getByText(/not a balance/i)).toBeVisible();
  const call = fetcher.mock.calls.find(([url]) => String(url).includes("/inventory/movements"));
  expect(call?.[0]).toBe("/api/v1/inventory/movements?limit=21&offset=0");
  expect(new Headers(call?.[1]?.headers).get("X-Organization-ID")).toBe(organization);
});

it("uses a sentinel to page movements without inventing totals", async () => {
  mount(async (url) => response(url.includes("offset=20") ? [{ ...saved, id: "00000000-0000-4000-8000-000000000099", reason: "Older saved event", quantity_milli: 1500 }]
    : Array.from({ length: 21 }, (_, index) => ({ ...saved, id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`, reason: `Saved event ${index + 1}` }))));
  const table = await screen.findByRole("table", { name: "Saved inventory movements" });
  expect(within(table).getAllByRole("row")).toHaveLength(21);
  expect(table).not.toHaveTextContent("Saved event 21");
  await userEvent.click(within(screen.getByRole("navigation", { name: "Movement history pages" })).getByRole("button", { name: "Next page" }));
  expect(await screen.findByText("Older saved event")).toBeVisible();
  expect(within(screen.getByRole("navigation", { name: "Movement history pages" })).getByRole("button", { name: "Next page" })).toBeDisabled();
  await userEvent.click(within(screen.getByRole("navigation", { name: "Movement history pages" })).getByRole("button", { name: "Previous page" }));
  expect(await screen.findByText("Saved event 1", { exact: true })).toBeVisible();
});

it.each([
  ["unsafe integer", { ...saved, quantity_milli: 9007199254740992 }],
  ["unsafe negative integer", { ...saved, quantity_milli: -9007199254740992 }],
  ["fractional quantity", { ...saved, quantity_milli: 0.5 }],
  ["zero movement", { ...saved, quantity_milli: 0 }],
  ["foreign tenant", { ...saved, organization_id: "00000000-0000-4000-8000-000000000002" }],
  ["bad reference", { ...saved, reference_id: "bad" }],
  ["invalid timestamp", { ...saved, created_at: "yesterday" }],
] as const)("rejects the entire %s movement snapshot", async (_name, item) => {
  mount(async () => response([item]));
  expect(await within(screen.getByRole("region", { name: "Inventory movement history" })).findByRole("alert")).toHaveTextContent("Unable to load saved movements");
  expect(screen.queryByRole("table", { name: "Saved inventory movements" })).not.toBeInTheDocument();
});

it.each([-9007199254740991, 9007199254740991])("preserves the exact signed safe-integer boundary %s", async (quantity) => {
  mount(async () => response([{ ...saved, quantity_milli: quantity }]));
  expect(await screen.findByRole("cell", { name: `${quantity > 0 ? "+" : ""}${formatQuantity(quantity, "en")} product units` })).toBeVisible();
});

it("refetches the ledger after a successful existing inventory-adjustment response", async () => {
  const { client } = mount(async () => response([saved]));
  await screen.findByRole("table", { name: "Saved inventory movements" });
  await waitFor(() => expect(client.getQueryState(["organizations"])?.fetchStatus).toBe("idle"));
  await act(async () => client.setQueryData(["organizations"], { items: [{ id: organization, role: "inventory_operator" }] }));
  let committed = false;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, options) => {
    const url = String(input);
    if (url.endsWith("/inventory/adjustments") && options?.method === "POST") {
      expect(JSON.parse(String(options.body))).toEqual({ location_id: saved.location_id, product_id: saved.product_id, quantity_milli: 1250, reason: "Fixture adjustment" });
      committed = true;
      return new Response(JSON.stringify({ organization_id: organization, location_id: saved.location_id, product_id: saved.product_id, on_hand_milli: 1250, reserved_milli: 0, updated_at: saved.created_at }));
    }
    if (url.includes("/inventory/movements")) return response([{ ...saved, reason: committed ? "Refetched committed movement" : saved.reason }]);
    if (url.startsWith("/api/v1/inventory?")) return response([{ organization_id: organization, location_id: saved.location_id, product_id: saved.product_id, branch_id: "00000000-0000-4000-8000-000000000005", sku: "00001", product_name: committed ? "Refetched committed balance" : "Prior balance", location_name: "Backroom", kind: "backroom", on_hand_milli: 1250, reserved_milli: 0, available_milli: 1250, updated_at: saved.created_at }]);
    if (url.endsWith("/locations")) return response([{ id: saved.location_id, name: "Saved location" }]);
    if (url.endsWith("/products")) return response([{ id: saved.product_id, name: "Saved product" }]);
    return response([]);
  }));
  await userEvent.click(await screen.findByRole("button", { name: "Record inventory adjustment" }));
  const clientFields = within(screen.getByRole("dialog", { name: "Record inventory adjustment" }));
  await act(() => client.invalidateQueries({ queryKey: ["locations"] }));
  await act(() => client.invalidateQueries({ queryKey: ["products"] }));
  const selectLocation = clientFields.getByLabelText("Location");
  const selectProduct = clientFields.getByLabelText("Product");
  await within(selectLocation).findByRole("option", { name: "Saved location" });
  await within(selectProduct).findByRole("option", { name: "Saved product" });
  await userEvent.selectOptions(selectLocation, saved.location_id);
  await userEvent.selectOptions(selectProduct, saved.product_id);
  await userEvent.type(clientFields.getByLabelText("Signed quantity (product units)"), "1.25");
  await userEvent.type(clientFields.getByLabelText("Reason"), "Fixture adjustment");
  await userEvent.click(clientFields.getByRole("button", { name: "Record inventory adjustment" }));
  expect(await screen.findByText("Refetched committed movement")).toBeVisible();
  expect(await screen.findByRole("cell", { name: /Refetched committed balance/ })).toBeVisible();
  expect(committed).toBe(true);
});

it("rejects duplicate movement IDs and over-cap pages", async () => {
  const { client } = mount(async () => response([saved, saved]));
  expect(await within(screen.getByRole("region", { name: "Inventory movement history" })).findByRole("alert")).toHaveTextContent("Unable to load saved movements");
  vi.stubGlobal("fetch", vi.fn(async () => response(Array.from({ length: 22 }, (_, index) => ({ ...saved, id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}` })))));
  await act(() => client.invalidateQueries({ queryKey: ["movements", organization] }));
  expect(await within(screen.getByRole("region", { name: "Inventory movement history" })).findByRole("alert")).toHaveTextContent("Unable to load saved movements");
  expect(screen.queryByRole("table", { name: "Saved inventory movements" })).not.toBeInTheDocument();
});

it("conceals cached movement provenance after 403 and safely retries", async () => {
  let status = 200;
  mount(async () => status === 200 ? response([saved]) : new Response(JSON.stringify({ error: { message: "Private diagnostic" } }), { status }));
  await screen.findByRole("table", { name: "Saved inventory movements" });
  status = 403;
  await userEvent.click(screen.getByRole("button", { name: "Refresh latest movements" }));
  const ledger = within(screen.getByRole("region", { name: "Inventory movement history" }));
  expect(await ledger.findByRole("alert")).toHaveTextContent("not permitted");
  expect(screen.queryByText("saved-ledger-actor")).not.toBeInTheDocument();
  expect(ledger.getByRole("alert")).not.toHaveTextContent("Private diagnostic");
  status = 200;
  await userEvent.click(screen.getByRole("button", { name: "Retry movements" }));
  expect(await screen.findByText("saved-ledger-actor")).toBeVisible();
});

it("cancels a pending ledger request when the inventory workspace unmounts", async () => {
  let signal: AbortSignal | null | undefined;
  const { view } = mount(async (_url, options) => { signal = options?.signal; return new Promise(() => undefined); });
  await waitFor(() => expect(signal).toBeInstanceOf(AbortSignal));
  view.unmount();
  expect(signal?.aborted).toBe(true);
});

it("discards a late old-tenant ledger response while loading the new tenant", async () => {
  let finish!: (value: Response) => void;
  let previousSignal: AbortSignal | null | undefined;
  let call = 0;
  mount(async (_url, options) => {
    call++;
    if (call === 1) { previousSignal = options?.signal; return new Promise((resolve) => { finish = resolve; }); }
    return response([{ ...saved, organization_id: "00000000-0000-4000-8000-000000000002", actor: "current-ledger-actor" }]);
  });
  await waitFor(() => expect(call).toBe(1));
  await userEvent.click(screen.getByRole("button", { name: "Switch ledger tenant" }));
  expect(await screen.findByText("current-ledger-actor")).toBeVisible();
  await act(async () => finish(response([saved])));
  expect(previousSignal?.aborted).toBe(true);
  expect(screen.queryByText("saved-ledger-actor")).not.toBeInTheDocument();
});

it("hides cached first-page provenance until a deferred latest refresh finishes", async () => {
  let finish!: (value: Response) => void;
  let call = 0;
  mount(async () => {
    call++;
    if (call === 1) return response(Array.from({ length: 21 }, (_, index) => ({ ...saved, id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}` })));
    if (call === 2) return response([{ ...saved, actor: "older-ledger-actor" }]);
    return new Promise((resolve) => { finish = resolve; });
  });
  await screen.findByRole("table", { name: "Saved inventory movements" });
  await userEvent.click(within(screen.getByRole("navigation", { name: "Movement history pages" })).getByRole("button", { name: "Next page" }));
  await screen.findByText("older-ledger-actor");
  await userEvent.click(screen.getByRole("button", { name: "Refresh latest movements" }));
  const ledger = within(screen.getByRole("region", { name: "Inventory movement history" }));
  expect(ledger.getByRole("status")).toHaveTextContent("Loading");
  expect(screen.queryByRole("table", { name: "Saved inventory movements" })).not.toBeInTheDocument();
  await act(async () => finish(response([{ ...saved, actor: "latest-ledger-actor" }])));
  expect(await screen.findByText("latest-ledger-actor")).toBeVisible();
  expect(within(screen.getByRole("navigation", { name: "Movement history pages" })).getByRole("button", { name: "Previous page" })).toBeDisabled();
});

it("renders empty movements without fabricating stock or events", async () => {
  mount(async () => response([]));
  expect(await screen.findByText(/no saved movements on this page/i)).toBeVisible();
  expect(screen.queryByRole("table", { name: "Saved inventory movements" })).not.toBeInTheDocument();
});
