import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { InventoryCounts } from "./inventory-counts";

const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const location = "00000000-0000-4000-8000-000000000003";
const product = "00000000-0000-4000-8000-000000000004";
const countId = "00000000-0000-4000-8000-000000000005";
const saved = {
  id: countId, organization_id: organization, location_id: location, location_name: "Saved backroom", actor: "saved-counter",
  reason: "Weekly count", status: "draft", source: null, snapshot_id: null, observed_at: null, applied_at: null, created_at: "2026-10-20T15:00:00Z",
  items: [{ organization_id: organization, stock_count_id: countId, product_id: product, sku: "0001", product_name: "Saved apples", counted_milli: 0, expected_on_hand_milli: 1000, expected_reserved_milli: 0, variance_milli: -1000, balance_updated_at: "2026-10-20T14:00:00Z" }],
};
const accepted = () => new Response(JSON.stringify(saved));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function SwitchTenant() {
  const { organizationId, setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId(organizationId === organization ? otherOrganization : organization)}>Switch count tenant</button>;
}
function mount(write: (options?: RequestInit) => Promise<Response>, includeCount = false) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "inventory_operator" }, { id: otherOrganization, role: "inventory_operator" }] });
  const fetcher = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    if (options?.method === "POST") return write(options);
    if (url.pathname.endsWith("/organizations")) return new Response(JSON.stringify({ items: [{ id: organization, role: "inventory_operator" }, { id: otherOrganization, role: "inventory_operator" }] }));
    const items = url.pathname.endsWith("/locations") ? [{ id: location, name: "Saved backroom" }] : url.pathname.endsWith("/products") ? [{ id: product, name: "Saved apples" }] : url.pathname.endsWith("/inventory/counts") && includeCount ? [saved] : [];
    return new Response(JSON.stringify({ items }));
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><SwitchTenant /><InventoryCounts /></OrganizationContext></QueryClientProvider>);
  return { client, fetcher };
}
const panel = () => within(screen.getByRole("region", { name: "Stock count reconciliation" }));
async function fill() {
  fireEvent.click(await panel().findByRole("button", { name: "Save count draft" }));
  await panel().findByRole("option", { name: "Saved backroom" });
  await panel().findByRole("option", { name: "Saved apples" });
  fireEvent.change(panel().getByLabelText("Count location"), { target: { value: location } });
  fireEvent.change(panel().getByLabelText("Counted product"), { target: { value: product } });
  fireEvent.change(panel().getByLabelText("Counted quantity (product units)"), { target: { value: "0" } });
  fireEvent.change(panel().getByLabelText("Reconciliation reason"), { target: { value: "Weekly count" } });
  fireEvent.click(panel().getByRole("button", { name: "Save count draft" }));
}
const writes = (fetcher: ReturnType<typeof mount>["fetcher"]) => fetcher.mock.calls.filter(([, options]) => options?.method === "POST");

it("retries an ambiguous count creation with identical body and logical key", async () => {
  let calls = 0;
  const { client, fetcher } = mount(async () => ++calls === 1 ? new Response(JSON.stringify({ error: { message: "Private write diagnostic" } }), { status: 503 }) : accepted());
  const invalidations = vi.spyOn(client, "invalidateQueries");
  await fill();
  expect(await panel().findByRole("alert")).toHaveTextContent("count outcome is unconfirmed");
  expect(panel().getByLabelText("Counted quantity (product units)")).toBeDisabled();
  expect(panel().queryByText("Private write diagnostic")).not.toBeInTheDocument();
  fireEvent.click(panel().getByRole("button", { name: "Retry same count operation" }));
  await panel().findByText("Count operation accepted by the server. Saved history and inventory are refreshing.");
  const requests = writes(fetcher);
  expect(requests).toHaveLength(2);
  expect(requests[0][1]?.body).toBe(requests[1][1]?.body);
  expect(new Headers(requests[0][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[1][1]?.headers).get("Idempotency-Key"));
  expect(panel().getByLabelText("Counted quantity (product units)")).toHaveValue("");
  expect(invalidations.mock.calls.every(([options]) => options?.queryKey?.[1] === organization)).toBe(true);
});

it.each(["apply", "cancel"] as const)("freezes the %s target and forbids replacement actions while outcome is unknown", async (operation) => {
  let calls = 0;
  const { fetcher } = mount(async () => ++calls === 1 ? Promise.reject(new Error("Transport lost")) : new Response(JSON.stringify({ ...saved, status: operation === "apply" ? "applied" : "cancelled", applied_at: operation === "apply" ? "2026-10-20T16:00:00Z" : null })), true);
  fireEvent.click(await panel().findByRole("button", { name: operation === "apply" ? "Apply snapshot" : "Cancel draft" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: operation === "apply" ? "Apply snapshot" : "Cancel draft" })).getByRole("button", { name: operation === "apply" ? "Apply snapshot" : "Cancel draft" }));
  await panel().findByRole("button", { name: "Retry same count operation" });
  expect(panel().queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
  expect(panel().queryByRole("button", { name: "Cancel draft" })).not.toBeInTheDocument();
  fireEvent.click(panel().getByRole("button", { name: "Retry same count operation" }));
  await panel().findByText("Count operation accepted by the server. Saved history and inventory are refreshing.");
  const requests = writes(fetcher);
  expect(requests).toHaveLength(2);
  expect(requests[0][0]).toBe(`/api/v1/inventory/counts/${countId}/${operation}`);
  expect(requests[1][0]).toBe(requests[0][0]);
  expect(new Headers(requests[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[0][1]?.headers).get("Idempotency-Key"));
});

it.each(["foreign tenant", "wrong quantity", "malformed"])("does not accept a misleading successful response: %s", async (variant) => {
  mount(async () => new Response(JSON.stringify(variant === "foreign tenant" ? { ...saved, organization_id: otherOrganization } : variant === "wrong quantity" ? { ...saved, items: [{ ...saved.items[0], counted_milli: 500, variance_milli: -500 }] } : {})));
  await fill();
  await panel().findByRole("button", { name: "Retry same count operation" });
  expect(panel().queryByText("Count operation accepted by the server. Saved history and inventory are refreshing.")).not.toBeInTheDocument();
  expect(panel().getByLabelText("Counted quantity (product units)")).toHaveValue("0");
});

it("recovers an unconfirmed count attempt when returning to its tenant", async () => {
  const { client, fetcher } = mount(async () => new Response("{}", { status: 503 }));
  await fill();
  await panel().findByRole("button", { name: "Retry same count operation" });
  fireEvent.click(screen.getByRole("button", { name: "Switch count tenant" }));
  await waitFor(() => expect(panel().getByLabelText("Counted quantity (product units)")).toHaveValue(""));
  fireEvent.click(screen.getByRole("button", { name: "Switch count tenant" }));
  await panel().findByRole("button", { name: "Retry same count operation" });
  expect(panel().getByLabelText("Counted quantity (product units)")).toHaveValue("0");
  expect(client.getQueryCache().find({ queryKey: ["inventory-count-attempt", organization], exact: true })?.gcTime).toBe(Infinity);
  expect(writes(fetcher)).toHaveLength(1);
});

it("does not overlap a recovered pending operation or clear it after a replay conflict", async () => {
  let release!: (response: Response) => void;
  let calls = 0;
  const { client, fetcher } = mount(async () => ++calls === 1 ? new Promise<Response>((resolve) => { release = resolve; }) : new Response(JSON.stringify({ error: { code: "conflict", message: "Membership changed" } }), { status: 409 }));
  await fill();
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "Switch count tenant" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch count tenant" }));
  await waitFor(() => expect(panel().getByLabelText("Counted quantity (product units)")).toHaveValue("0"));
  expect(panel().queryByRole("button", { name: "Retry same count operation" })).not.toBeInTheDocument();
  expect(panel().getByText("Saving count operation. Do not submit a replacement until its outcome is known.")).toBeInTheDocument();
  await act(async () => { release(new Response("{}", { status: 503 })); });
  fireEvent.click(await panel().findByRole("button", { name: "Retry same count operation" }));
  await waitFor(() => expect(writes(fetcher)).toHaveLength(2));
  await panel().findByRole("button", { name: "Retry same count operation" });
  expect(client.getQueryData(["inventory-count-attempt", organization])).toBeDefined();
  expect(panel().getByLabelText("Counted quantity (product units)")).toBeDisabled();
});

it.each([422, 409])("permits correction after an initial definitive %s rejection", async (status) => {
  const { fetcher } = mount(async () => new Response(JSON.stringify({ error: { code: status === 422 ? "validation_error" : "conflict", message: "Private rejection diagnostic" } }), { status }));
  await fill();
  await panel().findByText("The server rejected this count operation. Check quantities, saved counts and references before trying again.");
  expect(panel().getByLabelText("Counted quantity (product units)")).toBeEnabled();
  expect(panel().queryByRole("button", { name: "Retry same count operation" })).not.toBeInTheDocument();
  expect(writes(fetcher)).toHaveLength(1);
});

it.each([422, 409])("retains an earlier unknown outcome even when a later retry receives %s", async (status) => {
  let calls = 0;
  const { fetcher } = mount(async () => ++calls === 1 ? new Response("{}", { status: 503 }) : new Response(JSON.stringify({ error: { code: status === 422 ? "validation_error" : "conflict", message: "Rejected after uncertain outcome" } }), { status }));
  await fill();
  fireEvent.click(await panel().findByRole("button", { name: "Retry same count operation" }));
  await waitFor(() => expect(writes(fetcher)).toHaveLength(2));
  await panel().findByRole("button", { name: "Retry same count operation" });
  expect(panel().getByLabelText("Counted quantity (product units)")).toBeDisabled();
});

it("does not retry automatically and blocks duplicate clicks while pending", async () => {
  let release!: (response: Response) => void;
  const { fetcher } = mount(async () => new Promise<Response>((resolve) => { release = resolve; }));
  await fill();
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  fireEvent.submit(panel().getByLabelText("Counted quantity (product units)").closest("form")!);
  await act(async () => { release(new Response("{}", { status: 503 })); });
  await panel().findByRole("button", { name: "Retry same count operation" });
  expect(writes(fetcher)).toHaveLength(1);
});

it("rechecks downgraded membership before retrying a retained operation", async () => {
  const { client, fetcher } = mount(async () => new Response("{}", { status: 503 }));
  await fill();
  const retry = await panel().findByRole("button", { name: "Retry same count operation" });
  act(() => {
    client.setQueryData(["organizations"], { items: [{ id: organization, role: "viewer" }] });
    fireEvent.click(retry);
  });
  await panel().findByText("Stock access must be verified again before changing counts.");
  expect(writes(fetcher)).toHaveLength(1);
});

it("isolates late accepted responses from another tenant form", async () => {
  let release!: (response: Response) => void;
  let calls = 0;
  const { client, fetcher } = mount(async () => ++calls === 1 ? new Promise<Response>((resolve) => { release = resolve; }) : accepted());
  await fill();
  await panel().findByText("Saving count operation. Do not submit a replacement until its outcome is known.");
  fireEvent.click(screen.getByRole("button", { name: "Switch count tenant" }));
  await waitFor(() => expect(panel().getByLabelText("Reconciliation reason")).toHaveValue(""));
  fireEvent.change(panel().getByLabelText("Reconciliation reason"), { target: { value: "Other tenant draft" } });
  await act(async () => { release(accepted()); });
  expect(panel().getByLabelText("Reconciliation reason")).toHaveValue("Other tenant draft");
  expect(panel().queryByText("Count operation accepted by the server. Saved history and inventory are refreshing.")).not.toBeInTheDocument();
  expect(client.getQueryData(["inventory-count-attempt", organization])).toEqual(expect.objectContaining({ uncertain: true }));
  fireEvent.click(screen.getByRole("button", { name: "Switch count tenant" }));
  fireEvent.click(await panel().findByRole("button", { name: "Retry same count operation" }));
  await panel().findByText("Count operation accepted by the server. Saved history and inventory are refreshing.");
  const requests = writes(fetcher);
  expect(requests).toHaveLength(2);
  expect(new Headers(requests[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[0][1]?.headers).get("Idempotency-Key"));
  expect(client.getQueryData(["inventory-count-attempt", organization])).toBeUndefined();
});

it.each([401, 403])("requires refreshed access and retains the original attempt after %s", async (status) => {
  let calls = 0;
  const { client, fetcher } = mount(async () => ++calls === 1 ? new Response(JSON.stringify({ error: { code: "forbidden", message: "Private access diagnostic" } }), { status }) : accepted());
  await fill();
  await panel().findByRole("button", { name: "Refresh count access" });
  expect(panel().queryByRole("button", { name: "Save count draft" })).not.toBeInTheDocument();
  expect(panel().queryByRole("button", { name: "Retry same count operation" })).not.toBeInTheDocument();
  expect(client.getQueryData(["inventory-count-attempt", organization])).toBeDefined();
  fireEvent.click(panel().getByRole("button", { name: "Refresh count access" }));
  fireEvent.click(await panel().findByRole("button", { name: "Retry same count operation" }));
  await panel().findByText("Count operation accepted by the server. Saved history and inventory are refreshing.");
  const requests = writes(fetcher);
  expect(requests).toHaveLength(2);
  expect(new Headers(requests[0][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[1][1]?.headers).get("Idempotency-Key"));
});

it.each([422, 409])("unlocks a remounted draft after an initial definitive %s", async (status) => {
  let release!: (response: Response) => void;
  const { fetcher } = mount(async () => new Promise<Response>((resolve) => { release = resolve; }));
  await fill();
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "Switch count tenant" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch count tenant" }));
  await act(async () => { release(new Response(JSON.stringify({ error: { code: status === 422 ? "validation_error" : "conflict" } }), { status })); });
  await waitFor(() => expect(panel().getByLabelText("Counted quantity (product units)")).not.toBeDisabled());
  expect(panel().queryByRole("button", { name: "Retry same count operation" })).not.toBeInTheDocument();
  expect(writes(fetcher)).toHaveLength(1);
});

it.each([401, 403])("requires access refresh after a late remounted %s", async (status) => {
  let release!: (response: Response) => void;
  const { fetcher } = mount(async () => new Promise<Response>((resolve) => { release = resolve; }));
  await fill();
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "Switch count tenant" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch count tenant" }));
  await act(async () => { release(new Response(JSON.stringify({ error: { code: "forbidden" } }), { status })); });
  await panel().findByRole("button", { name: "Refresh count access" });
  expect(panel().queryByRole("button", { name: "Retry same count operation" })).not.toBeInTheDocument();
  expect(writes(fetcher)).toHaveLength(1);
});

it("rejects a successful action response for a different count", async () => {
  mount(async () => new Response(JSON.stringify({ ...saved, id: location, status: "cancelled", items: [{ ...saved.items[0], stock_count_id: location }] })), true);
  fireEvent.click(await panel().findByRole("button", { name: "Cancel draft" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: "Cancel draft" })).getByRole("button", { name: "Cancel draft" }));
  await panel().findByRole("button", { name: "Retry same count operation" });
  expect(panel().queryByText("Count operation accepted by the server. Saved history and inventory are refreshing.")).not.toBeInTheDocument();
});
