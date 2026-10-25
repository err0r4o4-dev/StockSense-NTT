import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { Transfers } from "./workflows";

const organization = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const saved = { id: "10000000-0000-4000-8000-000000000001", organization_id: organization, source_location_id: "20000000-0000-4000-8000-000000000001", destination_location_id: "20000000-0000-4000-8000-000000000002", source_name: "Saved warehouse", destination_name: "Saved shop", status: "approved", created_at: "2026-10-20T15:00:00Z" };
const response = (items: unknown[], next_offset: number | null = null) => new Response(JSON.stringify({ items, next_offset }));
const failure = (status: number, code = "conflict") => new Response(JSON.stringify({ error: { code, message: "Fixture only; no dispatch persistence." } }), { status });
function TenantSwitch() {
  const { setOrganizationId } = useOrganization();
  return <><button onClick={() => setOrganizationId(other)}>Other dispatch organization</button><button onClick={() => setOrganizationId(organization)}>Original dispatch organization</button></>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount({ read = async () => response([saved]), write = async () => failure(503), role = "inventory_operator" }: { read?: (url: string, options?: RequestInit) => Promise<Response>; write?: (options?: RequestInit) => Promise<Response>; role?: string } = {}) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const fetcher = vi.fn<typeof fetch>(async (input, options) => {
    const url = String(input);
    if (options?.method === "POST") return write(options);
    if (url.includes("/transfers")) return read(url, options);
    return response(url.endsWith("/organizations") ? [{ id: organization, role }, { id: other, role }] : []);
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><TenantSwitch /><Transfers /></OrganizationContext></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Dispatch transfer" }));
  return { client, fetcher };
}
const posts = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
async function select() {
  const choice = await screen.findByLabelText("Approved transfer");
  await waitFor(() => expect(choice).not.toBeDisabled());
  await userEvent.selectOptions(choice, saved.id);
  await userEvent.click(screen.getByRole("button", { name: "Dispatch transfer" }));
}

it("loads validated approved pages and exposes complete saved transfer identity", async () => {
  const { fetcher } = mount();
  const choice = await screen.findByLabelText("Approved transfer");
  expect(await within(choice).findByRole("option", { name: new RegExp(saved.id) })).toHaveTextContent("Saved warehouse");
  const request = fetcher.mock.calls.find(([url]) => String(url).includes("status=approved"));
  expect(request?.[0]).toBe("/api/v1/transfers?status=approved&limit=20&offset=0");
  expect(new Headers(request?.[1]?.headers).get("X-Organization-ID")).toBe(organization);
});

it("pages approved transfers and resets selection on navigation", async () => {
  mount({ read: async (url) => url.includes("offset=20") ? response([{ ...saved, id: "10000000-0000-4000-8000-000000000099" }]) : response(Array.from({ length: 20 }, (_, index) => ({ ...saved, id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}` })), 20) });
  const choice = await screen.findByLabelText("Approved transfer");
  await within(choice).findByRole("option", { name: new RegExp(saved.id) });
  await userEvent.selectOptions(choice, saved.id);
  await userEvent.click(within(screen.getByRole("navigation", { name: "Approved transfer pages" })).getByRole("button", { name: "Next page" }));
  await within(screen.getByLabelText("Approved transfer")).findByRole("option", { name: /000000000099/ });
  expect(screen.getByLabelText("Approved transfer")).toHaveValue("");
  expect(within(screen.getByRole("navigation", { name: "Approved transfer pages" })).getByRole("button", { name: "Next page" })).toBeDisabled();
});

it.each([
  ["foreign tenant", { items: [{ ...saved, organization_id: other }], next_offset: null }],
  ["unapproved state", { items: [{ ...saved, status: "pending_approval" }], next_offset: null }],
  ["same location", { items: [{ ...saved, destination_location_id: saved.source_location_id }], next_offset: null }],
  ["duplicate IDs", { items: [saved, saved], next_offset: null }],
  ["missing pagination", { items: [saved] }],
  ["invalid next page", { items: [saved], next_offset: 20 }],
])("fails closed for %s dispatch choices", async (_label, body) => {
  const { fetcher } = mount({ read: async () => new Response(JSON.stringify(body)) });
  expect(await screen.findByText(/Unable to load approved transfers/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Dispatch transfer" })).not.toBeInTheDocument();
  expect(posts(fetcher)).toHaveLength(0);
});

it.each(["viewer", "purchasing_officer", "unknown"])("does not expose dispatch mutation controls to %s", async (role) => {
  mount({ role });
  await screen.findByText(/Current stock permission is required to dispatch/);
  expect(screen.queryByRole("button", { name: "Dispatch transfer" })).not.toBeInTheDocument();
});

it("retries an immutable dispatch key even if the original transfer disappears from approved choices", async () => {
  let readItems = [saved];
  const { client, fetcher } = mount({ read: async () => response(readItems) });
  await select();
  expect(await screen.findByText(/dispatch outcome is unconfirmed/)).toBeVisible();
  readItems = [];
  await act(async () => { await client.invalidateQueries({ queryKey: ["dispatch-transfers", organization] }); });
  await userEvent.click(screen.getByRole("button", { name: "Retry same dispatch" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  const attempts = posts(fetcher);
  expect(attempts[0][1]?.body).toBe("{}");
  expect(attempts[1][1]?.body).toBe(attempts[0][1]?.body);
  expect(new Headers(attempts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(attempts[0][1]?.headers).get("Idempotency-Key"));
});

it.each([422, 409])("retains an ambiguous dispatch key after a later %s", async (status) => {
  let count = 0;
  const { fetcher } = mount({ write: async () => ++count === 1 ? failure(503) : failure(status, status === 422 ? "validation_error" : "conflict") });
  await select();
  await screen.findByRole("button", { name: "Retry same dispatch" });
  await userEvent.click(screen.getByRole("button", { name: "Retry same dispatch" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  expect(await screen.findByText(/dispatch outcome is unconfirmed/)).toBeVisible();
  expect(screen.getByLabelText("Approved transfer")).toBeDisabled();
});

it("recovers only the original tenant dispatch attempt", async () => {
  const { fetcher } = mount({ read: async (_url, options) => response(new Headers(options?.headers).get("X-Organization-ID") === organization ? [saved] : []) });
  await select();
  await screen.findByRole("button", { name: "Retry same dispatch" });
  await userEvent.click(screen.getByRole("button", { name: "Other dispatch organization" }));
  expect(screen.queryByRole("button", { name: "Retry same dispatch" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Original dispatch organization" }));
  await userEvent.click(await screen.findByRole("button", { name: "Dispatch transfer" }));
  await userEvent.click(await screen.findByRole("button", { name: "Retry same dispatch" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  expect(new Headers(posts(fetcher)[0][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key"));
});

it("rechecks live role data before dispatch submission", async () => {
  const { client, fetcher } = mount();
  const choice = await screen.findByLabelText("Approved transfer");
  await within(choice).findByRole("option", { name: new RegExp(saved.id) });
  fireEvent.change(choice, { target: { value: saved.id } });
  act(() => {
    client.setQueryData(["organizations"], { items: [{ id: organization, role: "viewer" }] });
    fireEvent.submit(choice.closest("form")!);
  });
  await waitFor(() => expect(within(Array.from(document.querySelectorAll("dialog")).find((dialog) => dialog.querySelector("h2")?.textContent === "Dispatch transfer")!).queryByRole("button", { name: "Dispatch transfer" })).not.toBeInTheDocument());
  expect(posts(fetcher)).toHaveLength(0);
});

it.each([422, 409])("allows correction only after an initial definitive %s dispatch rejection", async (status) => {
  const { fetcher } = mount({ write: async () => failure(status, status === 422 ? "validation_error" : "conflict") });
  await select();
  await screen.findByText(/server rejected dispatch/);
  expect(screen.getByLabelText("Approved transfer")).not.toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Dispatch transfer" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  expect(new Headers(posts(fetcher)[0][1]?.headers).get("Idempotency-Key")).not.toBe(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key"));
});

it.each(["network", "malformed", "retry_required", "foreign tenant", "wrong transfer", "wrong status"])("retains %s dispatch outcomes for same-operation reconciliation", async (kind) => {
  mount({ write: async () => {
    if (kind === "network") throw new TypeError("Fixture network loss");
    if (kind === "retry_required") return failure(409, "retry_required");
    return new Response(JSON.stringify(kind === "malformed" ? {} : { ...saved, status: kind === "wrong status" ? "approved" : "in_transit", id: kind === "wrong transfer" ? other : saved.id, organization_id: kind === "foreign tenant" ? other : organization }));
  } });
  await select();
  expect(await screen.findByText(/dispatch outcome is unconfirmed/)).toBeVisible();
  expect(screen.getByLabelText("Approved transfer")).toBeDisabled();
  expect(screen.queryByText(/Dispatch accepted by the server/)).not.toBeInTheDocument();
});

it("confirms a matching in-transit fixture and refreshes approved choices without claiming real persistence", async () => {
  let accepted = false;
  const { client, fetcher } = mount({ read: async () => response(accepted ? [] : [saved]), write: async () => { accepted = true; return new Response(JSON.stringify({ ...saved, status: "in_transit" })); } });
  client.setQueryData(["inventory", organization], { items: [] });
  await select();
  await waitFor(() => expect(document.querySelector(".action-dialog-notice")).toHaveTextContent("Dispatch accepted by the server"));
  expect(screen.getByText("No approved transfers on this page.")).not.toBeVisible();
  expect(screen.getByLabelText("Approved transfer")).toHaveValue("");
  expect(client.getQueryData(["dispatch-attempt", organization])).toBeUndefined();
  expect(client.getQueryState(["inventory", organization])?.isInvalidated).toBe(true);
  expect(posts(fetcher)).toHaveLength(1);
});

it("guards a pending dispatch across duplicate submit and tenant remount", async () => {
  let finish!: (value: Response) => void;
  const { fetcher } = mount({ read: async (_url, options) => response(new Headers(options?.headers).get("X-Organization-ID") === organization ? [saved] : []), write: () => new Promise((resolve) => { finish = resolve; }) });
  await select();
  const choice = screen.getByLabelText("Approved transfer");
  fireEvent.submit(choice.closest("form")!);
  await userEvent.click(screen.getByRole("button", { name: "Other dispatch organization" }));
  await userEvent.click(screen.getByRole("button", { name: "Original dispatch organization" }));
  await userEvent.click(await screen.findByRole("button", { name: "Dispatch transfer" }));
  expect(screen.getByLabelText("Approved transfer")).toBeDisabled();
  expect(posts(fetcher)).toHaveLength(1);
  await act(async () => finish(failure(503)));
  await screen.findByRole("button", { name: "Retry same dispatch" });
  expect(posts(fetcher)).toHaveLength(1);
});

it("quarantines dispatch after403 and reconciles only after explicit access refresh", async () => {
  let count = 0;
  const { fetcher } = mount({ write: async () => ++count === 1 ? failure(403, "forbidden") : failure(409) });
  await select();
  expect(await screen.findByText(/The server denied dispatch/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Retry same dispatch" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Refresh dispatch access" }));
  await userEvent.click(await screen.findByRole("button", { name: "Retry same dispatch" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  expect(new Headers(posts(fetcher)[0][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key"));
});

it("hides cached choices while refetching and after a read denial", async () => {
  let finish!: (value: Response) => void;
  let count = 0;
  mount({ read: async (url) => !url.includes("status=approved") || ++count === 1 ? response([saved]) : new Promise((resolve) => { finish = resolve; }) });
  await within(await screen.findByLabelText("Approved transfer")).findByRole("option", { name: new RegExp(saved.id) });
  await userEvent.click(screen.getByRole("button", { name: "Refresh approved transfers" }));
  await screen.findByText("Loading approved transfers…");
  expect(screen.queryByLabelText("Approved transfer")).not.toBeInTheDocument();
  await act(async () => finish(failure(403, "forbidden")));
  expect(await screen.findByText(/Approved transfers are not permitted/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Dispatch transfer" })).not.toBeInTheDocument();
});

it.each([422, 409])("does not unlock recovered uncertainty after later %s", async (status) => {
  let count = 0;
  const { fetcher } = mount({ read: async (_url, options) => response(new Headers(options?.headers).get("X-Organization-ID") === organization ? [saved] : []), write: async () => ++count === 1 ? failure(503) : failure(status, status === 422 ? "validation_error" : "conflict") });
  await select();
  await screen.findByRole("button", { name: "Retry same dispatch" });
  await userEvent.click(screen.getByRole("button", { name: "Other dispatch organization" }));
  await userEvent.click(screen.getByRole("button", { name: "Original dispatch organization" }));
  await userEvent.click(await screen.findByRole("button", { name: "Dispatch transfer" }));
  await userEvent.click(await screen.findByRole("button", { name: "Retry same dispatch" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  expect(screen.getByLabelText("Approved transfer")).toBeDisabled();
  expect(await screen.findByText(/dispatch outcome is unconfirmed/)).toBeVisible();
});

it("retains late successful HTTP dispatch for original-tenant reconciliation", async () => {
  let finish!: (value: Response) => void;
  mount({ read: async (_url, options) => response(new Headers(options?.headers).get("X-Organization-ID") === organization ? [saved] : []), write: () => new Promise((resolve) => { finish = resolve; }) });
  await select();
  await userEvent.click(screen.getByRole("button", { name: "Other dispatch organization" }));
  await act(async () => finish(new Response(JSON.stringify({ ...saved, status: "in_transit" }))));
  expect(screen.queryByText(/Dispatch accepted by the server/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Original dispatch organization" }));
  await userEvent.click(await screen.findByRole("button", { name: "Dispatch transfer" }));
  expect(await screen.findByText(/dispatch outcome is unconfirmed/)).toBeVisible();
  expect(screen.getByLabelText("Approved transfer")).toHaveValue(saved.id);
});

it.each([401, 403])("scopes late dispatch %s quarantine to the original tenant", async (status) => {
  let finish!: (value: Response) => void;
  mount({ read: async (_url, options) => response(new Headers(options?.headers).get("X-Organization-ID") === organization ? [saved] : []), write: () => new Promise((resolve) => { finish = resolve; }) });
  await select();
  await userEvent.click(screen.getByRole("button", { name: "Other dispatch organization" }));
  await act(async () => finish(failure(status, "forbidden")));
  expect(screen.queryByText(/The server denied dispatch/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Original dispatch organization" }));
  await userEvent.click(await screen.findByRole("button", { name: "Dispatch transfer" }));
  expect(await screen.findByText(/The server denied dispatch/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Retry same dispatch" })).not.toBeInTheDocument();
});

it("aborts old approved-page reads when the tenant changes", async () => {
  let signal: AbortSignal | null | undefined;
  const { fetcher } = mount({ read: async (url, options) => {
    if (!url.includes("status=approved")) return response([]);
    if (new Headers(options?.headers).get("X-Organization-ID") === other) return response([]);
    signal = options?.signal;
    return new Promise<Response>(() => {});
  } });
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) => String(url).includes("status=approved"))).toBe(true));
  await userEvent.click(screen.getByRole("button", { name: "Other dispatch organization" }));
  await screen.findByText("No approved transfers on this page.");
  expect(signal?.aborted).toBe(true);
});
