import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { PurchaseOrders } from "./workflows";

const organization = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const orderId = "10000000-0000-4000-8000-000000000001";
const released = { id: orderId, organization_id: organization, status: "released", created_at: "2026-10-20T15:00:00Z" };
const failure = (status: number, code = "conflict") => new Response(JSON.stringify({ error: { code, message: "Fixture only; no supplier release persisted." } }), { status });
function TenantSwitch() {
  const { setOrganizationId } = useOrganization();
  return <><button onClick={() => setOrganizationId(other)}>Other release organization</button><button onClick={() => setOrganizationId(organization)}>Original release organization</button></>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount({ write = async () => failure(503), role = "purchasing_manager" }: { write?: (options?: RequestInit) => Promise<Response>; role?: string } = {}) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const fetcher = vi.fn<typeof fetch>(async (input, options) => {
    if (options?.method === "POST") return write(options);
    return new Response(JSON.stringify({ items: String(input).endsWith("/organizations") ? [{ id: organization, role }, { id: other, role }] : [], next_offset: null }));
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><TenantSwitch /><PurchaseOrders /></OrganizationContext></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Release order" }));
  return { client, fetcher };
}
const posts = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
async function release() {
  await screen.findByRole("button", { name: "Release order" });
  const dialog = Array.from(document.querySelectorAll<HTMLDialogElement>("dialog[open]")).find((element) => element.querySelector("h2")?.textContent === "Release order")!;
  const form = dialog.querySelector("form") as HTMLFormElement;
  await userEvent.type(within(form).getByLabelText("Purchase order ID"), orderId);
  await userEvent.click(within(dialog).getByRole("button", { name: "Release order" }));
  return form;
}

it("locks immutable release identity and retries the original key and empty body", async () => {
  const { fetcher } = mount();
  const form = await release();
  await screen.findByRole("button", { name: "Retry same release" });
  expect(within(form).getByLabelText("Purchase order ID")).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Retry same release" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  const [first, retry] = posts(fetcher);
  expect(first[0]).toBe(`/api/v1/purchase-orders/${orderId}/release`);
  expect(first[1]?.body).toBe("{}");
  expect(retry[0]).toBe(first[0]);
  expect(retry[1]?.body).toBe(first[1]?.body);
  expect(new Headers(retry[1]?.headers).get("Idempotency-Key")).toBe(new Headers(first[1]?.headers).get("Idempotency-Key"));
  expect(new Headers(first[1]?.headers).get("X-Organization-ID")).toBe(organization);
});

it.each(["viewer", "branch_manager", "inventory_operator", "unknown"])("conceals release controls without current purchase authority: %s", async (role) => {
  const { fetcher } = mount({ role });
  await screen.findByText(/Current purchase permission is required to release/);
  expect(screen.queryByRole("button", { name: "Release order" })).not.toBeInTheDocument();
  expect(posts(fetcher)).toHaveLength(0);
});

it.each([409, 422])("retains uncertain release after a later %s rejection", async (status) => {
  let count = 0;
  const { fetcher } = mount({ write: async () => ++count === 1 ? failure(503) : failure(status, status === 422 ? "validation_error" : "conflict") });
  await release();
  await userEvent.click(await screen.findByRole("button", { name: "Retry same release" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  expect(await screen.findByText(/release outcome is unconfirmed/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Retry same release" })).toBeVisible();
});

it.each([409, 422])("permits correction after a definitive first %s rejection", async (status) => {
  const { fetcher } = mount({ write: async () => failure(status, status === 422 ? "validation_error" : "conflict") });
  const form = await release();
  await waitFor(() => expect(within(form).getByLabelText("Purchase order ID")).not.toBeDisabled());
  expect(await within(form).findByText(/server rejected this release/)).toBeVisible();
  await userEvent.click(within(form.closest("dialog")!).getByRole("button", { name: "Release order" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  expect(new Headers(posts(fetcher)[0][1]?.headers).get("Idempotency-Key")).not.toBe(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key"));
});

it.each([
  ["foreign tenant", { ...released, organization_id: other }],
  ["different order", { ...released, id: other }],
  ["wrong state", { ...released, status: "approved" }],
  ["missing timestamp", { ...released, created_at: undefined }],
  ["invalid timestamp", { ...released, created_at: "not-a-date" }],
  ["empty body", {}],
])("does not acknowledge a %s release response", async (_label, result) => {
  mount({ write: async () => new Response(JSON.stringify(result)) });
  await release();
  expect(await screen.findByText(/release outcome is unconfirmed/)).toBeVisible();
  expect(screen.queryByText(/Release confirmed by the server/)).not.toBeInTheDocument();
});

it("clears only a validated release response and resets identity", async () => {
  mount({ role: "organization_admin", write: async () => new Response(JSON.stringify(released)) });
  await release();
  expect(await screen.findByRole("status")).toHaveTextContent("Release confirmed by the server");
  const form = Array.from(document.querySelectorAll("dialog")).find((element) => element.querySelector("h2")?.textContent === "Release order")!.querySelector("form")!;
  expect(within(form).getByLabelText("Purchase order ID")).toHaveValue("");
});

it("recovers only the origin organization attempt on return", async () => {
  const { fetcher } = mount();
  await release();
  await screen.findByRole("button", { name: "Retry same release" });
  await userEvent.click(screen.getByRole("button", { name: "Other release organization" }));
  await screen.findByRole("button", { name: "Release order" });
  expect(screen.queryByRole("button", { name: "Retry same release" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Original release organization" }));
  await userEvent.click(await screen.findByRole("button", { name: "Release order" }));
  await userEvent.click(await screen.findByRole("button", { name: "Retry same release" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  expect(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts(fetcher)[0][1]?.headers).get("Idempotency-Key"));
});

it("rechecks live purchase authority before a stale control can send", async () => {
  const { client, fetcher } = mount();
  const dialog = Array.from(document.querySelectorAll("dialog[open]")).find((element) => element.querySelector("h2")?.textContent === "Release order")!;
  const form = dialog.querySelector("form");
  await screen.findByRole("button", { name: "Release order" });
  const current = form ?? dialog.querySelector("form")!;
  await userEvent.type(within(current).getByLabelText("Purchase order ID"), orderId);
  act(() => {
    client.setQueryData(["organizations"], { items: [{ id: organization, role: "viewer" }] });
    fireEvent.submit(current);
  });
  await screen.findByText(/Current purchase permission is required to release/);
  expect(posts(fetcher)).toHaveLength(0);
});
