import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { Inventory } from "./operations";

const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const location = "00000000-0000-4000-8000-000000000003";
const product = "00000000-0000-4000-8000-000000000004";
const response = (items: unknown[]) => new Response(JSON.stringify({ items }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function SwitchTenant() {
  const { organizationId, setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId(organizationId === organization ? otherOrganization : organization)}>Switch adjustment tenant</button>;
}
const acceptedBalance = { organization_id: organization, location_id: location, product_id: product, on_hand_milli: 1250, reserved_milli: 0, updated_at: "2026-10-20T15:00:00Z" };
const accepted = () => new Response(JSON.stringify(acceptedBalance));
function mount(role: string | null, write: (options?: RequestInit) => Promise<Response> = async () => accepted()) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 20_000 } } });
  if (role) client.setQueryData(["organizations"], { items: [{ id: organization, role }, { id: otherOrganization, role }] });
  const fetcher = vi.fn<typeof fetch>(async (input, options) => {
    const url = String(input);
    if (options?.method === "POST") return write(options);
    if (url.endsWith("/organizations")) return response(role ? [{ id: organization, role }, { id: otherOrganization, role }] : []);
    if (url.endsWith("/locations")) return response([{ id: location, name: "Saved backroom" }]);
    if (url.endsWith("/products")) return response([{ id: product, name: "Saved rice" }]);
    return response([]);
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><SwitchTenant /><Inventory /></OrganizationContext></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Record inventory adjustment" }));
  return { client, fetcher };
}
const form = () => within(Array.from(document.querySelectorAll("dialog")).find((dialog) => dialog.querySelector("h2")?.textContent === "Record inventory adjustment")!);
async function fill(quantity = "1.25") {
  await form().findByRole("option", { name: "Saved backroom" });
  await form().findByRole("option", { name: "Saved rice" });
  await userEvent.selectOptions(form().getByLabelText("Location"), location);
  await userEvent.selectOptions(form().getByLabelText("Product"), product);
  await userEvent.type(form().getByLabelText("Signed quantity (product units)"), quantity);
  await userEvent.type(form().getByLabelText("Reason"), "Saved count correction");
}

it.each(["viewer", "purchasing_manager", "unknown", null])("does not offer stock mutation controls to %s", async (role) => {
  mount(role);
  await screen.findByText(/Current stock permission is required/);
  expect(form().queryByRole("button", { name: "Record inventory adjustment" })).not.toBeInTheDocument();
  expect(form().queryByLabelText("Signed quantity (product units)")).not.toBeInTheDocument();
});

it.each(["organization_admin", "branch_manager", "inventory_operator"])("submits exact signed stock for %s and invalidates only its tenant", async (role) => {
  const { client, fetcher } = mount(role);
  const invalidations = vi.spyOn(client, "invalidateQueries");
  await fill("-1.25");
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  await waitFor(() => expect(document.querySelector(".action-dialog-notice")).toHaveTextContent("Adjustment accepted by the server"));
  const call = fetcher.mock.calls.find(([, options]) => options?.method === "POST");
  expect(call?.[0]).toBe("/api/v1/inventory/adjustments");
  expect(JSON.parse(String(call?.[1]?.body))).toEqual({ location_id: location, product_id: product, quantity_milli: -1250, reason: "Saved count correction" });
  expect(new Headers(call?.[1]?.headers).get("X-Organization-ID")).toBe(organization);
  expect(invalidations.mock.calls).toEqual(expect.arrayContaining([[{ queryKey: ["inventory", organization] }], [{ queryKey: ["movements", organization] }]]));
  expect(invalidations.mock.calls.every(([options]) => options?.queryKey?.[1] === organization)).toBe(true);
});

it.each(["0", "0.0005", "1000000000001", "9007199254740992", "999999999999.99999", "-999999999999.99999", "0000000000000000000000000000012500"])("rejects invalid signed quantity %s before requesting a mutation", async (quantity) => {
  const { fetcher } = mount("inventory_operator");
  await fill(quantity);
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  expect(await form().findByRole("alert")).toHaveTextContent("Enter an exact amount within the supported range.");
  expect(fetcher.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
});

it("discards adjustment drafts across organization changes", async () => {
  mount("inventory_operator");
  await fill();
  await userEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  expect(form().getByLabelText("Signed quantity (product units)")).toHaveValue("");
  expect(form().getByLabelText("Reason")).toHaveValue("");
  expect(form().getByLabelText("Location")).toHaveValue("");
});

it("hides and discards forms while current membership refreshes or loses stock authority", async () => {
  const { client } = mount("inventory_operator");
  await fill();
  let finish: (response: Response) => void = () => {};
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; })));
  await act(async () => { void client.invalidateQueries({ queryKey: ["organizations"] }); });
  await waitFor(() => expect(form().queryByLabelText("Reason")).not.toBeInTheDocument());
  await act(async () => finish(response([{ id: organization, role: "viewer" }])));
  expect(form().queryByRole("button", { name: "Record inventory adjustment" })).not.toBeInTheDocument();
  await act(async () => client.setQueryData(["organizations"], { items: [{ id: organization, role: "inventory_operator" }] }));
  expect(form().getByLabelText("Reason")).toHaveValue("");
});

it("retries ambiguous outcomes with the same frozen request and idempotency key", async () => {
  let attempt = 0;
  const { fetcher } = mount("inventory_operator", async () => ++attempt === 1 ? Promise.reject(new TypeError("connection lost")) : accepted());
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  expect(await form().findByRole("alert")).toHaveTextContent("outcome is unconfirmed");
  expect(form().getByLabelText("Reason")).toBeDisabled();
  await userEvent.click(form().getByRole("button", { name: "Retry same adjustment" }));
  await waitFor(() => expect(attempt).toBe(2));
  const calls = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(calls[0][1]?.body).toBe(calls[1][1]?.body);
  expect(new Headers(calls[0][1]?.headers).get("Idempotency-Key")).toBe(new Headers(calls[1][1]?.headers).get("Idempotency-Key"));
  await waitFor(() => expect(document.querySelector(".action-dialog-notice")).toHaveTextContent("Adjustment accepted by the server"));
});

it("fails closed on duplicate or malformed permission snapshots", async () => {
  const { client } = mount("inventory_operator");
  await fill();
  await act(async () => client.setQueryData(["organizations"], { items: [{ id: organization, role: "inventory_operator" }, { id: organization, role: "viewer" }] }));
  await waitFor(() => expect(form().queryByLabelText("Reason")).not.toBeInTheDocument());
  await act(async () => client.setQueryData(["organizations"], { items: null }));
  expect(form().queryByLabelText("Reason")).not.toBeInTheDocument();
});

it("rechecks current cached membership at submit instead of trusting a stale rendered form", async () => {
  const { client, fetcher } = mount("inventory_operator");
  await fill();
  const element = document.querySelector("dialog[open] form")!;
  await act(async () => {
    client.setQueryData(["organizations"], { items: [{ id: organization, role: "viewer" }] });
    fireEvent.submit(element);
  });
  await waitFor(() => expect(form().queryByLabelText("Reason")).not.toBeInTheDocument());
  expect(fetcher.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
});

it.each([new Response("{}"), new Response(JSON.stringify({ error: { code: "retry_required" } }), { status: 409 }), new Response("{}", { status: 500 })])("does not claim success for an unconfirmed result", async (outcome) => {
  mount("inventory_operator", async () => outcome);
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  expect(await form().findByRole("alert")).toHaveTextContent("outcome is unconfirmed");
  expect(form().getByRole("button", { name: "Retry same adjustment" })).toBeEnabled();
  expect(form().queryByText(/Adjustment accepted by the server/)).not.toBeInTheDocument();
});

it.each([422, 409])("keeps rejected input editable after a definite initial %s failure", async (status) => {
  mount("inventory_operator", async () => new Response(JSON.stringify({ error: { code: status === 422 ? "validation_error" : "conflict", message: "Private diagnostic" } }), { status }));
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  expect(await form().findByRole("alert")).toHaveTextContent("server rejected");
  expect(form().getByLabelText("Reason")).toBeEnabled();
  expect(form().getByRole("alert")).not.toHaveTextContent("Private diagnostic");
});

it("stops offering writes after a server permission denial", async () => {
  mount("inventory_operator", async () => new Response(JSON.stringify({ error: { code: "forbidden", message: "Private branch diagnostic" } }), { status: 403 }));
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  expect(await form().findByRole("alert")).toHaveTextContent("server denied");
  expect(form().queryByLabelText("Reason")).not.toBeInTheDocument();
  expect(form().getByRole("alert")).not.toHaveTextContent("Private branch diagnostic");
});

it("retains an unconfirmed logical request only for its origin tenant across navigation", async () => {
  let attempt = 0;
  const { client, fetcher } = mount("inventory_operator", async () => ++attempt === 1 ? Promise.reject(new TypeError("connection lost")) : accepted());
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  await form().findByRole("button", { name: "Retry same adjustment" });
  expect(client.getQueryCache().find({ queryKey: ["inventory-adjustment-attempt", organization], exact: true })?.options.gcTime).toBe(Infinity);
  await userEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  expect(form().queryByRole("button", { name: "Retry same adjustment" })).not.toBeInTheDocument();
  expect(form().getByLabelText("Reason")).toHaveValue("");
  await userEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  await userEvent.click(await screen.findByRole("button", { name: "Record inventory adjustment" }));
  expect(await form().findByRole("button", { name: "Retry same adjustment" })).toBeVisible();
  expect(form().getByLabelText("Reason")).toHaveValue("Saved count correction");
  await userEvent.click(form().getByRole("button", { name: "Retry same adjustment" }));
  await waitFor(() => expect(document.querySelector(".action-dialog-notice")).toHaveTextContent("Adjustment accepted by the server"));
  expect(form().getByLabelText("Reason")).toHaveValue("");
  expect(form().getByLabelText("Signed quantity (product units)")).toHaveValue("");
  const calls = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(calls).toHaveLength(2);
  expect(new Headers(calls[0][1]?.headers).get("Idempotency-Key")).toBe(new Headers(calls[1][1]?.headers).get("Idempotency-Key"));
  for (const [, options] of calls) expect(new Headers(options?.headers).get("X-Organization-ID")).toBe(organization);
});

it("does not expose a late successful adjustment under the newly selected tenant", async () => {
  let finish: (response: Response) => void = () => {};
  const { client, fetcher } = mount("inventory_operator", async () => new Promise((resolve) => { finish = resolve; }));
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  expect(await form().findByRole("status")).toHaveTextContent("Saving the adjustment");
  await userEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  const replacement = { key: "replacement-logical-adjustment", input: { location_id: location, product_id: product, quantity_milli: 2500, reason: "Newer pending adjustment" } };
  client.setQueryData(["inventory-adjustment-attempt", organization], replacement);
  await act(async () => finish(accepted()));
  expect(client.getQueryData(["inventory-adjustment-attempt", organization])).toEqual(replacement);
  expect(form().queryByText(/Adjustment accepted by the server/)).not.toBeInTheDocument();
  expect(form().getByLabelText("Reason")).toHaveValue("");
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
});

it("blocks an overlapping adjustment after pending tenant remount", async () => {
  let release!: (response: Response) => void;
  const { fetcher } = mount("inventory_operator", async () => new Promise<Response>((resolve) => { release = resolve; }));
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  fireEvent.click(await screen.findByRole("button", { name: "Record inventory adjustment" }));
  expect(form().queryByRole("button", { name: "Retry same adjustment" })).not.toBeInTheDocument();
  expect(form().getByRole("button", { name: "Record inventory adjustment" })).toBeDisabled();
  await act(async () => { release(new Response("{}", { status: 503 })); });
  await form().findByRole("button", { name: "Retry same adjustment" });
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
});

it.each([422, 409])("retains an ambiguous adjustment after a later %s denial", async (status) => {
  let calls = 0;
  const { fetcher } = mount("inventory_operator", async () => ++calls === 1 ? new Response("{}", { status: 503 }) : new Response(JSON.stringify({ error: { code: status === 422 ? "validation_error" : "conflict" } }), { status }));
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  fireEvent.click(await form().findByRole("button", { name: "Retry same adjustment" }));
  await waitFor(() => expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(2));
  await waitFor(() => expect(form().getByRole("button", { name: "Retry same adjustment" })).toBeEnabled());
  expect(form().getByLabelText("Reason")).toBeDisabled();
});

it.each([401, 403])("propagates late adjustment access denial %s after remount", async (status) => {
  let release!: (response: Response) => void;
  mount("inventory_operator", async () => new Promise<Response>((resolve) => { release = resolve; }));
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  await act(async () => { release(new Response(JSON.stringify({ error: { code: "forbidden" } }), { status })); });
  await form().findByText("The server denied this adjustment. Refresh your access and check the selected branch before trying again.");
  expect(form().queryByRole("button", { name: "Retry same adjustment" })).not.toBeInTheDocument();
});

it("retains a late accepted adjustment for explicit same-key reconciliation", async () => {
  let release!: (response: Response) => void;
  let calls = 0;
  const { client, fetcher } = mount("inventory_operator", async () => ++calls === 1 ? new Promise<Response>((resolve) => { release = resolve; }) : accepted());
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  await act(async () => { release(accepted()); });
  expect(client.getQueryData(["inventory-adjustment-attempt", organization])).toEqual(expect.objectContaining({ uncertain: true }));
  fireEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  fireEvent.click(await screen.findByRole("button", { name: "Record inventory adjustment" }));
  fireEvent.click(await form().findByRole("button", { name: "Retry same adjustment" }));
  await waitFor(() => expect(document.querySelector(".action-dialog-notice")).toHaveTextContent("Adjustment accepted by the server"));
  const requests = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(requests).toHaveLength(2);
  expect(new Headers(requests[0][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[1][1]?.headers).get("Idempotency-Key"));
});

it.each([422, 409])("unlocks matching remounted adjustment input after an initial definitive %s", async (status) => {
  let release!: (response: Response) => void;
  mount("inventory_operator", async () => new Promise<Response>((resolve) => { release = resolve; }));
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  await act(async () => { release(new Response(JSON.stringify({ error: { code: status === 422 ? "validation_error" : "conflict" } }), { status })); });
  await waitFor(() => expect(form().getByLabelText("Reason")).toBeEnabled());
  expect(form().queryByRole("button", { name: "Retry same adjustment" })).not.toBeInTheDocument();
});

it("requires access refresh and preserves the same adjustment key", async () => {
  let calls = 0;
  const { fetcher } = mount("inventory_operator", async () => ++calls === 1 ? new Response("{}", { status: 403 }) : accepted());
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  await form().findByText(/The server denied this adjustment/);
  fireEvent.click(form().getByRole("button", { name: "Refresh adjustment access" }));
  fireEvent.click(await form().findByRole("button", { name: "Retry same adjustment" }));
  await waitFor(() => expect(document.querySelector(".action-dialog-notice")).toHaveTextContent("Adjustment accepted by the server"));
  const requests = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(requests).toHaveLength(2);
  expect(requests[0][1]?.body).toBe(requests[1][1]?.body);
  expect(new Headers(requests[0][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[1][1]?.headers).get("Idempotency-Key"));
});

it("retains a recovered adjustment after a later validation rejection", async () => {
  let calls = 0;
  mount("inventory_operator", async () => ++calls === 1 ? new Response("{}", { status: 503 }) : new Response(JSON.stringify({ error: { code: "validation_error" } }), { status: 422 }));
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  await form().findByRole("button", { name: "Retry same adjustment" });
  fireEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch adjustment tenant" }));
  fireEvent.click(await screen.findByRole("button", { name: "Record inventory adjustment" }));
  fireEvent.click(await form().findByRole("button", { name: "Retry same adjustment" }));
  await waitFor(() => expect(calls).toBe(2));
  await form().findByRole("button", { name: "Retry same adjustment" });
  expect(form().getByLabelText("Reason")).toBeDisabled();
});

it("hides adjustment controls while membership refresh is paused", async () => {
  const { client } = mount("inventory_operator");
  await fill();
  act(() => client.getQueryCache().find({ queryKey: ["organizations"], exact: true })!.setState({ fetchStatus: "paused" }));
  await waitFor(() => expect(form().queryByLabelText("Reason")).not.toBeInTheDocument());
});

it.each([["1000000000", 1000000000000], ["-1000000000", -1000000000000]])("preserves the exact accepted quantity boundary %s", async (quantity, expected) => {
  const { fetcher } = mount("inventory_operator");
  await fill(quantity);
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  await waitFor(() => expect(document.querySelector(".action-dialog-notice")).toHaveTextContent("Adjustment accepted by the server"));
  expect(JSON.parse(String(fetcher.mock.calls.find(([, options]) => options?.method === "POST")?.[1]?.body)).quantity_milli).toBe(expected);
});

it.each([
  ["wrong organization", { ...acceptedBalance, organization_id: otherOrganization }],
  ["wrong product", { ...acceptedBalance, product_id: otherOrganization }],
  ["wrong location", { ...acceptedBalance, location_id: otherOrganization }],
  ["fractional quantity", { ...acceptedBalance, on_hand_milli: 0.5 }],
  ["invalid reservation", { ...acceptedBalance, reserved_milli: 1251 }],
  ["invalid timestamp", { ...acceptedBalance, updated_at: "invalid" }],
])("keeps an otherwise valid %s success response unconfirmed", async (_description, body) => {
  mount("inventory_operator", async () => new Response(JSON.stringify(body)));
  await fill();
  await userEvent.click(form().getByRole("button", { name: "Record inventory adjustment" }));
  expect(await form().findByRole("alert")).toHaveTextContent("outcome is unconfirmed");
  expect(form().getByLabelText("Reason")).toBeDisabled();
});


