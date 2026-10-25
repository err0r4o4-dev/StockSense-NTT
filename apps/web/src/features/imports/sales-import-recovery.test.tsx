import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { SalesImport } from "./sales-import";

const organization = "00000000-0000-4000-8000-000000000001";
const branch = "00000000-0000-4000-8000-000000000002";
const product = "00000000-0000-4000-8000-000000000003";
const job = "00000000-0000-4000-8000-000000000004";
const otherBranch = "00000000-0000-4000-8000-000000000005";
const otherOrganization = "00000000-0000-4000-8000-000000000006";
const csv = `source_id,product_id,date,quantity_milli\n00001,${product},2026-01-01,0`;
const identity = (role = "inventory_operator", branches: string[] = [], subject = "import-owner") => ({ subject, memberships: [{ organization_id: organization, name: "Import organization", role, branch_ids: branches }] });
const success = () => new Response(JSON.stringify({ id: job, inserted: 1, duplicates: 0 }));
const rejected = (status: number, code = "conflict") => new Response(JSON.stringify({ error: { code, message: "Import was rejected." } }), { status });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function Workspace() {
  const [visible, setVisible] = useState(true);
  const { setOrganizationId } = useOrganization();
  return <><button onClick={() => setVisible((value) => !value)}>Toggle import workspace</button><button onClick={() => setOrganizationId(otherOrganization)}>Switch organization</button>{visible && <SalesImport />}</>;
}

function mount(post: () => Promise<Response> = async () => success()) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const organizations = { items: [{ id: organization, role: "inventory_operator" }, { id: otherOrganization, role: "inventory_operator" }] };
  client.setQueryData(["organizations"], organizations);
  client.setQueryData(["me"], identity());
  let freshIdentity: unknown = identity();
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") return post();
    if (String(url).endsWith("/me")) return new Response(JSON.stringify(freshIdentity));
    if (String(url).endsWith("/organizations")) return new Response(JSON.stringify(organizations));
    if (String(url).includes("/branches")) return new Response(JSON.stringify({ items: [{ id: branch, name: "Central" }] }));
    return new Response(JSON.stringify({ items: [] }));
  });
  vi.stubGlobal("fetch", fetch);
  render(<QueryClientProvider client={client}><OrganizationContext><Workspace /></OrganizationContext></QueryClientProvider>);
  const launcher = screen.queryByRole("button", { name: "Import sales data" });
  if (launcher) fireEvent.click(launcher);
  return { client, posts: () => fetch.mock.calls.filter(([, init]) => init?.method === "POST"), setIdentity: (value: unknown) => { freshIdentity = value; } };
}

async function review(text = csv) {
  await screen.findByRole("option", { name: "Central" });
  await userEvent.selectOptions(await screen.findByLabelText("Import branch"), branch);
  await userEvent.type(screen.getByLabelText("Import source label"), "Private January export");
  const file = new File([text], "sales.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(text).buffer });
  await userEvent.upload(screen.getByLabelText("Sales CSV file"), file);
  await userEvent.click(await screen.findByRole("button", { name: "Review sales rows" }));
}

async function send() {
  await userEvent.click(screen.getByRole("button", { name: "Import reviewed rows" }));
}

async function remount() {
  await userEvent.click(screen.getByRole("button", { name: "Toggle import workspace" }));
  await userEvent.click(screen.getByRole("button", { name: "Toggle import workspace" }));
  await userEvent.click(await screen.findByRole("button", { name: "Import sales data" }));
}

it("retries a lost import response with the original exact rows and idempotency key", async () => {
  let calls = 0;
  const fixture = mount(async () => { if (++calls === 1) throw new TypeError("Network interrupted"); return success(); });
  await review(`source_id,product_id,date,quantity\n00001,${product},2026-01-01,1.001`);
  await send();
  const retry = await screen.findByRole("button", { name: "Retry original import" });
  expect(screen.getByLabelText("Import source label")).toBeDisabled();
  expect(screen.getByLabelText("Sales CSV file")).toBeDisabled();
  expect(screen.getByLabelText("Quantity values in file")).toBeDisabled();
  await userEvent.click(retry);
  expect(await screen.findByRole("status")).toHaveTextContent("1 inserted, 0 duplicates");
  const requests = fixture.posts();
  expect(requests).toHaveLength(2);
  expect(requests[1][1]?.body).toBe(requests[0][1]?.body);
  const originalKey = (requests[0][1]?.headers as Headers).get("Idempotency-Key");
  expect(originalKey).toMatch(/^[0-9a-f-]{36}$/i);
  expect((requests[1][1]?.headers as Headers).get("Idempotency-Key")).toBe(originalKey);
  expect(JSON.parse(requests[1][1]?.body as string)).toEqual({ source: "Private January export", rows: [{ source_id: "00001", branch_id: branch, product_id: product, date: "2026-01-01", quantity_milli: 1001 }] });
});

it("recovers the original import after the feature remounts without retaining the CSV in browser storage", async () => {
  let calls = 0;
  const fixture = mount(async () => { if (++calls === 1) return rejected(503, "unavailable"); return success(); });
  await review();
  await send();
  await screen.findByRole("button", { name: "Retry original import" });
  await remount();
  expect(screen.getByText(/Private January export/)).toBeVisible();
  expect(screen.getByLabelText("Import source label")).toBeDisabled();
  expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain("Private January export");
  await userEvent.click(screen.getByRole("button", { name: "Retry original import" }));
  expect(await screen.findByRole("status")).toHaveTextContent("1 inserted");
  expect(fixture.posts()[1][1]?.body).toBe(fixture.posts()[0][1]?.body);
  expect((fixture.posts()[1][1]?.headers as Headers).get("Idempotency-Key")).toBe((fixture.posts()[0][1]?.headers as Headers).get("Idempotency-Key"));
});

it("keeps a remounted import locked until the outstanding request completes and reconciles its late success", async () => {
  let complete!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => { complete = resolve; });
  let calls = 0;
  const fixture = mount(async () => ++calls === 1 ? pending : success());
  await review();
  await send();
  await remount();
  expect(screen.getByLabelText("Import source label")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Retry original import" })).toBeDisabled();
  expect(fixture.posts()).toHaveLength(1);
  await act(async () => complete(success()));
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry original import" })).toBeEnabled());
  expect(screen.queryByText(/1 inserted/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Retry original import" }));
  expect(await screen.findByRole("status")).toHaveTextContent("1 inserted");
  expect((fixture.posts()[1][1]?.headers as Headers).get("Idempotency-Key")).toBe((fixture.posts()[0][1]?.headers as Headers).get("Idempotency-Key"));
});

it.each([
  { id: "not-a-saved-UUID", inserted: 1, duplicates: 0 },
  { id: job, inserted: 0, duplicates: 0 },
  { id: job, inserted: Number.MAX_SAFE_INTEGER + 1, duplicates: 0 },
])("retains an unconfirmed successful response for same-key reconciliation: %j", async (result) => {
  let calls = 0;
  const fixture = mount(async () => ++calls === 1 ? new Response(JSON.stringify(result)) : success());
  await review();
  await send();
  await userEvent.click(await screen.findByRole("button", { name: "Retry original import" }));
  expect(await screen.findByRole("status")).toHaveTextContent("1 inserted");
  expect((fixture.posts()[1][1]?.headers as Headers).get("Idempotency-Key")).toBe((fixture.posts()[0][1]?.headers as Headers).get("Idempotency-Key"));
});

it("retains an unconfirmed import after a syntactically invalid success response", async () => {
  let calls = 0;
  const fixture = mount(async () => ++calls === 1
    ? new Response("{", { status: 200, headers: { "Content-Type": "application/json" } })
    : success());
  await review();
  await send();
  await screen.findByRole("button", { name: "Retry original import" });
  expect(screen.queryByText(/1 inserted/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Retry original import" }));
  expect(await screen.findByRole("status")).toHaveTextContent("1 inserted");
  const requests = fixture.posts();
  expect(requests).toHaveLength(2);
  expect(requests[1][1]?.body).toBe(requests[0][1]?.body);
  expect((requests[1][1]?.headers as Headers).get("Idempotency-Key")).toBe((requests[0][1]?.headers as Headers).get("Idempotency-Key"));
});

it.each(["role", "branch", "subject", "paused", "malformed"])("blocks a queued import using current %s authority before HTTP", async (change) => {
  const fixture = mount();
  await review();
  const button = screen.getByRole("button", { name: "Import reviewed rows" });
  act(() => {
    if (change === "role") fixture.client.setQueryData(["me"], identity("viewer"));
    if (change === "branch") fixture.client.setQueryData(["me"], identity("inventory_operator", [otherBranch]));
    if (change === "subject") fixture.client.setQueryData(["me"], identity("inventory_operator", [], "other-account"));
    if (change === "paused") fixture.client.getQueryCache().find({ queryKey: ["me"] })!.setState({ fetchStatus: "paused" });
    if (change === "malformed") fixture.client.setQueryData(["me"], { subject: "import-owner", memberships: [{ ...identity().memberships[0], branch_ids: [branch, branch] }] });
    button.click();
  });
  await act(async () => {});
  expect(fixture.posts()).toHaveLength(0);
});

it("coalesces a burst of confirm clicks into one immutable import", async () => {
  let complete!: (response: Response) => void;
  const fixture = mount(() => new Promise<Response>((resolve) => { complete = resolve; }));
  await review();
  const button = screen.getByRole("button", { name: "Import reviewed rows" });
  act(() => { button.click(); button.click(); });
  await waitFor(() => expect(fixture.posts()).toHaveLength(1));
  await act(async () => complete(success()));
  expect(await screen.findByRole("status")).toHaveTextContent("1 inserted");
});

it("requires fresh explicit access recovery after a denial, including after remount and cache restoration", async () => {
  let calls = 0;
  const fixture = mount(async () => ++calls === 1 ? rejected(403, "forbidden") : success());
  await review();
  await send();
  await screen.findByRole("button", { name: "Refresh import permissions" });
  await remount();
  await act(async () => fixture.client.setQueryData(["me"], identity()));
  expect(screen.getByRole("button", { name: "Retry original import" })).toBeDisabled();
  fixture.setIdentity(identity("viewer"));
  await userEvent.click(screen.getByRole("button", { name: "Refresh import permissions" }));
  expect(screen.getByRole("button", { name: "Retry original import" })).toBeDisabled();
  fixture.setIdentity(identity());
  await userEvent.click(screen.getByRole("button", { name: "Refresh import permissions" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry original import" })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name: "Retry original import" }));
  expect(await screen.findByRole("status")).toHaveTextContent("1 inserted");
  expect(fixture.posts()).toHaveLength(2);
});

it("does not expose or retry a previous account's import in another subject or organization", async () => {
  const fixture = mount(async () => rejected(503, "unavailable"));
  await review();
  await send();
  await screen.findByRole("button", { name: "Retry original import" });
  await act(async () => fixture.client.setQueryData(["me"], identity("inventory_operator", [], "other-account")));
  await waitFor(() => expect(screen.queryByText(/Private January export/)).not.toBeInTheDocument());
  expect(screen.queryByRole("table", { name: "Reviewed sales rows" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Import sales data" }));
  expect(screen.getByRole("button", { name: "Retry original import" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Switch organization" }));
  expect(screen.queryByText(/Private January export/)).not.toBeInTheDocument();
  expect(fixture.posts()).toHaveLength(1);
});

it.each([409, 422])("permits correction after an initial definitive %s rejection", async (status) => {
  mount(async () => rejected(status, status === 409 ? "conflict" : "validation_error"));
  await review();
  await send();
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Import source label")).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Retry original import" })).not.toBeInTheDocument();
});

it("retains the original key when a conflict follows an uncertain response", async () => {
  let calls = 0;
  const fixture = mount(async () => ++calls === 1 ? rejected(503, "unavailable") : rejected(409));
  await review();
  await send();
  await userEvent.click(await screen.findByRole("button", { name: "Retry original import" }));
  await waitFor(() => expect(fixture.posts()).toHaveLength(2));
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry original import" })).toBeEnabled());
  expect(screen.getByLabelText("Import source label")).toBeDisabled();
  expect((fixture.posts()[1][1]?.headers as Headers).get("Idempotency-Key")).toBe((fixture.posts()[0][1]?.headers as Headers).get("Idempotency-Key"));
});

it("requires an explicit retry when permission changed before a late success, even after permission returns", async () => {
  let complete!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => { complete = resolve; });
  let calls = 0;
  const fixture = mount(async () => ++calls === 1 ? pending : success());
  await review();
  await send();
  await act(async () => fixture.client.setQueryData(["me"], identity("viewer")));
  await act(async () => complete(success()));
  expect(screen.queryByText(/1 inserted/)).not.toBeInTheDocument();
  await act(async () => fixture.client.setQueryData(["me"], identity()));
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry original import" })).toBeEnabled());
  expect(screen.queryByText(/1 inserted/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Retry original import" }));
  expect(await screen.findByRole("status")).toHaveTextContent("1 inserted");
  expect((fixture.posts()[1][1]?.headers as Headers).get("Idempotency-Key")).toBe((fixture.posts()[0][1]?.headers as Headers).get("Idempotency-Key"));
});
