import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { PurchaseOrders, Transfers } from "./workflows";

const organization = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const documentId = "10000000-0000-4000-8000-000000000001";
const productId = "20000000-0000-4000-8000-000000000001";
const rejection = (status: number, code = "conflict") => new Response(JSON.stringify({ error: { code, message: "Fixture rejection; no receiving persistence." } }), { status });
function TenantSwitch() {
  const { setOrganizationId } = useOrganization();
  return <><button onClick={() => setOrganizationId(other)}>Other receipt organization</button><button onClick={() => setOrganizationId(organization)}>Original receipt organization</button></>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

for (const flow of [{ Component: PurchaseOrders, noun: "purchase-orders", heading: "Receive order", idLabel: "Purchase order ID" }, { Component: Transfers, noun: "transfers", heading: "Receive transfer", idLabel: "Transfer ID" }]) {
  function mount(write: (options?: RequestInit) => Promise<Response>) {
    sessionStorage.setItem("stocksense.organizationId", organization);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
    let role = "inventory_operator";
    const fetcher = vi.fn<typeof fetch>(async (input, options) => {
      if (options?.method === "POST") return write(options);
      const path = new URL(String(input), "http://local").pathname;
      return new Response(JSON.stringify({ items: path.endsWith("/organizations") ? [{ id: organization, role }, { id: other, role }]
        : path.endsWith("/products") ? [{ id: productId, name: "Saved product" }] : [], next_offset: null }));
    });
    vi.stubGlobal("fetch", fetcher);
    render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><TenantSwitch /><flow.Component /></OrganizationContext></MemoryRouter></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: flow.heading }));
    return { client, fetcher, revoke: () => { role = "viewer"; } };
  }
  function form() { const dialog = Array.from(document.querySelectorAll("dialog")).find((element) => element.querySelector("h2")?.textContent === flow.heading)!; return within(dialog); }
  async function submit() {
    const scope = form();
    await waitFor(() => expect(scope.getByLabelText("Received product")).not.toBeDisabled());
    fireEvent.change(scope.getByLabelText(flow.idLabel), { target: { value: documentId } });
    fireEvent.change(scope.getByLabelText("Received product"), { target: { value: productId } });
    fireEvent.change(scope.getByLabelText("Accepted quantity (product units)"), { target: { value: "0001.250" } });
    await userEvent.click(scope.getByRole("button", { name: flow.heading }));
    return scope;
  }
  const posts = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => fetcher.mock.calls.filter(([, options]) => options?.method === "POST");

  it(`${flow.noun} keeps the identical immutable body and key after ambiguous failure and later conflict`, async () => {
    let count = 0;
    const { fetcher } = mount(async () => ++count === 1 ? rejection(503) : rejection(409));
    const scope = await submit();
    expect(await scope.findByRole("alert")).toHaveTextContent("outcome is unconfirmed");
    expect(scope.getByLabelText(flow.idLabel)).toBeDisabled();
    expect(scope.getByLabelText("Accepted quantity (product units)")).toHaveValue("0001.250");
    await userEvent.click(scope.getByRole("button", { name: "Retry same receipt" }));
    await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
    expect(await scope.findByRole("alert")).toHaveTextContent("outcome is unconfirmed");
    await userEvent.click(scope.getByRole("button", { name: "Retry same receipt" }));
    await waitFor(() => expect(posts(fetcher)).toHaveLength(3));
    const attempts = posts(fetcher);
    expect(new Set(attempts.map(([, options]) => new Headers(options?.headers).get("Idempotency-Key"))).size).toBe(1);
    expect(attempts[0][1]?.body).toBe(attempts[2][1]?.body);
    expect(attempts[0][0]).toBe(`/api/v1/${flow.noun}/${documentId}/receive`);
    expect(JSON.parse(String(attempts[0][1]?.body))).toEqual({ items: [{ product_id: productId, quantity_milli: 1250, rejected_milli: 0, rejection_reason: "" }] });
  });

  it.each([422, 409])(`${flow.noun} permits corrections after a definitive first %s rejection`, async (status) => {
    const { fetcher } = mount(async () => rejection(status, status === 422 ? "validation_error" : "conflict"));
    const scope = await submit();
    expect(await scope.findByRole("alert")).toHaveTextContent("server rejected this receipt");
    expect(scope.getByLabelText("Accepted quantity (product units)")).not.toBeDisabled();
    fireEvent.change(scope.getByLabelText("Accepted quantity (product units)"), { target: { value: "1.5" } });
    await userEvent.click(scope.getByRole("button", { name: flow.heading }));
    await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
    const attempts = posts(fetcher);
    expect(new Headers(attempts[0][1]?.headers).get("Idempotency-Key")).not.toBe(new Headers(attempts[1][1]?.headers).get("Idempotency-Key"));
  });

  it.each(["network", "malformed response", "retry_required"])(`${flow.noun} retains an unconfirmed %s result for explicit retry`, async (kind) => {
    const { fetcher } = mount(async () => { if (kind === "network") throw new TypeError("Fixture network loss"); return kind === "retry_required" ? rejection(409, "retry_required") : new Response("{}"); });
    const scope = await submit();
    expect(await scope.findByRole("alert")).toHaveTextContent("outcome is unconfirmed");
    expect(posts(fetcher)).toHaveLength(1);
    expect(scope.getByRole("button", { name: "Retry same receipt" })).toBeEnabled();
  });

  it(`${flow.noun} keeps receipt recovery scoped when switching away and back`, async () => {
    const { fetcher } = mount(async () => rejection(503));
    await submit();
    await form().findByRole("alert");
    const original = posts(fetcher)[0];
    await userEvent.click(screen.getByRole("button", { name: "Other receipt organization" }));
    expect(form().getByLabelText(flow.idLabel)).toHaveValue("");
    expect(form().queryByRole("button", { name: "Retry same receipt" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Original receipt organization" }));
    await userEvent.click(await screen.findByRole("button", { name: flow.heading }));
    const scope = form();
    await userEvent.click(await scope.findByRole("button", { name: "Retry same receipt" }));
    await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
    expect(posts(fetcher)[1][1]?.body).toBe(original[1]?.body);
    expect(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(original[1]?.headers).get("Idempotency-Key"));
  });

  it(`${flow.noun} conceals receipt write controls after permission revocation`, async () => {
    const { client, fetcher, revoke } = mount(async () => rejection(503));
    await submit();
    await form().findByRole("alert");
    revoke();
    await act(async () => { await client.invalidateQueries({ queryKey: ["organizations"] }); });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Retry same receipt" })).not.toBeInTheDocument());
    expect(posts(fetcher)).toHaveLength(1);
  });

  it.each([422, 409])(`${flow.noun} never releases an uncertain key after a later %s rejection`, async (status) => {
    let count = 0;
    const { fetcher } = mount(async () => ++count === 1 ? rejection(503) : rejection(status, status === 422 ? "validation_error" : "conflict"));
    const scope = await submit();
    await scope.findByRole("alert");
    await userEvent.click(scope.getByRole("button", { name: "Retry same receipt" }));
    await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
    expect(await scope.findByRole("alert")).toHaveTextContent("outcome is unconfirmed");
    expect(scope.getByLabelText(flow.idLabel)).toBeDisabled();
    expect(scope.queryByRole("button", { name: flow.heading })).not.toBeInTheDocument();
  });

  it(`${flow.noun} blocks duplicate pending submissions even after leaving and returning`, async () => {
    let finish!: (value: Response) => void;
    const { fetcher } = mount(() => new Promise<Response>((resolve) => { finish = resolve; }));
    const scope = await submit();
    await scope.findByRole("status");
    fireEvent.submit(scope.getByLabelText(flow.idLabel).closest("form")!);
    await userEvent.click(screen.getByRole("button", { name: "Other receipt organization" }));
    await userEvent.click(screen.getByRole("button", { name: "Original receipt organization" }));
    await userEvent.click(await screen.findByRole("button", { name: flow.heading }));
    expect(form().getByLabelText(flow.idLabel)).toBeDisabled();
    expect(form().getByRole("button", { name: "Processing…" })).toBeDisabled();
    expect(posts(fetcher)).toHaveLength(1);
    await act(async () => finish(rejection(503)));
    await form().findByRole("button", { name: "Retry same receipt" });
    expect(posts(fetcher)).toHaveLength(1);
  });

  it.each([
    { id: documentId, organization_id: other, status: "completed", created_at: "2026-10-20T15:00:00Z" },
    { id: productId, organization_id: organization, status: "completed", created_at: "2026-10-20T15:00:00Z" },
    { id: documentId, organization_id: organization, status: "released", created_at: "2026-10-20T15:00:00Z" },
  ])(`${flow.noun} does not accept a mismatched successful HTTP response as receiving confirmation`, async (result) => {
    mount(async () => new Response(JSON.stringify(result)));
    const scope = await submit();
    expect(await scope.findByRole("alert")).toHaveTextContent("outcome is unconfirmed");
    expect(scope.queryByText(/Receipt accepted by the server/)).not.toBeInTheDocument();
  });

  it(`${flow.noun} rechecks live membership cache before sending a recovered request`, async () => {
    const { client, fetcher } = mount(async () => rejection(503));
    await submit();
    await form().findByRole("alert");
    const retry = form().getByRole("button", { name: "Retry same receipt" });
    act(() => {
      client.setQueryData(["organizations"], { items: [{ id: organization, role: "viewer" }] });
      fireEvent.click(retry);
    });
    expect(posts(fetcher)).toHaveLength(1);
  });

  it(`${flow.noun} quarantines server-denied receiving until explicit access refresh`, async () => {
    let count = 0;
    const { fetcher } = mount(async () => ++count === 1 ? rejection(403, "forbidden") : rejection(409));
    await submit();
    expect(await screen.findByText(/The server denied receiving/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Retry same receipt" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Refresh receiving access" }));
    await userEvent.click(await screen.findByRole("button", { name: "Retry same receipt" }));
    await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
    expect(new Headers(posts(fetcher)[0][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key"));
    expect(await form().findByRole("alert")).toHaveTextContent("outcome is unconfirmed");
  });

  it(`${flow.noun} retains a late success fixture for reconciliation after leaving the original tenant`, async () => {
    let finish!: (value: Response) => void;
    const { fetcher } = mount(() => new Promise<Response>((resolve) => { finish = resolve; }));
    await submit();
    await form().findByRole("status");
    await userEvent.click(screen.getByRole("button", { name: "Other receipt organization" }));
    await act(async () => finish(new Response(JSON.stringify({ id: documentId, organization_id: organization, status: "completed", created_at: "2026-10-20T15:00:00Z" }))));
    expect(form().getByLabelText(flow.idLabel)).toHaveValue("");
    expect(form().queryByText(/Receipt accepted by the server/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Original receipt organization" }));
    await userEvent.click(await screen.findByRole("button", { name: flow.heading }));
    expect(await form().findByRole("alert")).toHaveTextContent("outcome is unconfirmed");
    expect(form().getByLabelText(flow.idLabel)).toHaveValue(documentId);
    expect(posts(fetcher)).toHaveLength(1);
  });

  it.each([401, 403])(`${flow.noun} scopes a late %s quarantine to the original tenant`, async (status) => {
    let finish!: (value: Response) => void;
    mount(() => new Promise<Response>((resolve) => { finish = resolve; }));
    await submit();
    await form().findByRole("status");
    await userEvent.click(screen.getByRole("button", { name: "Other receipt organization" }));
    await act(async () => finish(rejection(status, "forbidden")));
    await waitFor(() => expect(screen.getByRole("button", { name: flow.heading })).toBeVisible());
    expect(form().getByLabelText(flow.idLabel)).toHaveValue("");
    expect(screen.queryByText(/The server denied receiving/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Original receipt organization" }));
    await userEvent.click(await screen.findByRole("button", { name: flow.heading }));
    expect(await screen.findByText(/The server denied receiving/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Retry same receipt" })).not.toBeInTheDocument();
  });
}
