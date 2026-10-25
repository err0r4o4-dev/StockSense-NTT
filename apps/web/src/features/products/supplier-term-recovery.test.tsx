import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { SupplierCatalog } from "./supplier-catalog";

const org = "00000000-0000-4000-8000-000000000001";
const supplier = "10000000-0000-4000-8000-000000000001";
const product = "20000000-0000-4000-8000-000000000001";
const term = { id: product, organization_id: org, supplier_id: supplier, product_id: product, product_name: "Apple", sku: "APPLE", unit_cost_minor: 125, moq_milli: 2000, pack_milli: 1000 };
const saved = { ...term, unit_cost_minor: 175 };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
function Workspace() {
  const [show, setShow] = useState(true);
  return <><button onClick={() => setShow((value) => !value)}>Toggle supplier workspace</button>{show && <SupplierCatalog />}</>;
}
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); sessionStorage.clear(); });
async function mount(save: (options: RequestInit) => Promise<Response>, read: () => Promise<Response> = async () => json({ items: [term], next_offset: null })) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin", currency: "THB" }] });
  let memberships: unknown = { items: [{ id: org, role: "organization_admin", currency: "THB" }] };
  let membershipStatus = 200;
  const fetcher = vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/supplier-products")) return options?.method === "POST" ? save(options) : read();
    if (url.pathname.endsWith("/suppliers")) return json({ items: [{ id: supplier, organization_id: org, name: "Farm", lead_time_days: 2, created_at: "2026-10-22T08:00:00Z" }] });
    if (url.pathname.endsWith("/suppliers/" + supplier)) return json({ id: supplier, organization_id: org, name: "Farm", lead_time_days: 2, created_at: "2026-10-22T08:00:00Z" });
    if (url.pathname.endsWith("/products")) return json({ items: [{ id: product, organization_id: org, created_at: "2026-10-22T08:00:00Z", name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null }] });
    if (url.pathname.endsWith(`/products/${product}`)) return json({ id: product, organization_id: org, created_at: "2026-10-22T08:00:00Z", name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null });
    if (url.pathname.endsWith("/organizations")) return json(memberships, membershipStatus);
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><Workspace /></OrganizationContext></QueryClientProvider>);
  await open();
  return { client, fetcher, setMembershipResponse: (value: unknown, status = 200) => { memberships = value; membershipStatus = status; } };
}
async function open() {
  const panel = within(screen.getByRole("region", { name: "Supplier catalog terms" }));
  await panel.findByRole("option", { name: "Farm" });
  fireEvent.change(panel.getByLabelText("Catalog supplier"), { target: { value: supplier } });
  await panel.findByRole("cell", { name: "APPLE" });
  return panel;
}
async function fill() {
  const panel = within(screen.getByRole("region", { name: "Supplier catalog terms" }));
  if (!screen.queryByRole("dialog", { name: "Save product terms" })?.hasAttribute("open")) fireEvent.click(panel.getByRole("button", { name: "Add supplier terms" }));
  await panel.findByRole("option", { name: "Apple (APPLE)" });
  fireEvent.change(panel.getByLabelText("Catalog product"), { target: { value: product } });
  for (const [label, value] of [["Unit cost (THB per product unit)", "0001.75"], ["Minimum order (product units)", "2"], ["Pack multiple (product units)", "1"]]) fireEvent.change(panel.getByLabelText(label), { target: { value } });
  await waitFor(() => expect(panel.getByRole("button", { name: "Save supplier terms" })).toBeEnabled());
  fireEvent.click(panel.getByRole("button", { name: "Save supplier terms" }));
  return panel;
}

const termsReadKey = ["supplier-products", org, supplier, 0];
it.each([
  { ...term, organization_id: "00000000-0000-4000-8000-000000000002" },
  { ...term, unit_cost_minor: 150 },
])("does not open a stale rendered edit snapshot after the current terms cache changes (%j)", async (current) => {
  const { client } = await mount(async () => json(saved));
  const edit = screen.getByRole("button", { name: "Edit terms for Apple" });
  act(() => {
    client.setQueryData(termsReadKey, { items: [current], next_offset: null });
    fireEvent.click(edit);
  });
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Edit Apple terms" })).not.toBeInTheDocument());
});

it("blocks a batched submit against malformed current terms without losing the numeric draft", async () => {
  const { client, fetcher } = await mount(async () => json(saved));
  fireEvent.click(screen.getByRole("button", { name: "Add supplier terms" }));
  await screen.findByRole("option", { name: "Apple (APPLE)" });
  fireEvent.change(screen.getByLabelText("Catalog product"), { target: { value: product } });
  for (const [label, value] of [["Unit cost (THB per product unit)", "0001.75"], ["Minimum order (product units)", "2"], ["Pack multiple (product units)", "1"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const form = screen.getByRole("form", { name: "Save supplier terms" });
  await act(async () => {
    client.setQueryData(termsReadKey, { items: null, next_offset: null });
    fireEvent.submit(form);
  });
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  fireEvent.click(await screen.findByRole("button", { name: "Retry saved supplier terms" }));
  await screen.findByRole("cell", { name: "APPLE" });
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  fireEvent.submit(screen.getByRole("form", { name: "Save supplier terms" }));
  await screen.findByText("Supplier terms saved.");
});

it.each([false, true])("blocks submission while a saved terms refresh is actually pending or paused (%s)", async (offline) => {
  let held = false;
  let finish!: (response: Response) => void;
  const { client, fetcher } = await mount(async () => json(saved), async () => held ? new Promise<Response>((resolve) => { finish = resolve; }) : json({ items: [term], next_offset: null }));
  fireEvent.click(screen.getByRole("button", { name: "Add supplier terms" }));
  await screen.findByRole("option", { name: "Apple (APPLE)" });
  fireEvent.change(screen.getByLabelText("Catalog product"), { target: { value: product } });
  for (const [label, value] of [["Unit cost (THB per product unit)", "0001.75"], ["Minimum order (product units)", "2"], ["Pack multiple (product units)", "1"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const form = screen.getByRole("form", { name: "Save supplier terms" });
  held = true;
  if (offline) onlineManager.setOnline(false);
  let refresh!: Promise<void>;
  act(() => { refresh = client.invalidateQueries({ queryKey: termsReadKey, exact: true }); });
  await waitFor(() => expect(client.getQueryState(termsReadKey)?.fetchStatus).toBe(offline ? "paused" : "fetching"));
  await act(async () => { fireEvent.submit(form); });
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  if (offline) act(() => { onlineManager.setOnline(true); });
  await waitFor(() => expect(finish).toBeDefined());
  await act(async () => { finish(json({ items: [term], next_offset: null })); await refresh; });
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
});

it("conceals an existing edited snapshot during denied reads and restores its original draft after explicit recovery", async () => {
  let denied = false;
  const { client } = await mount(async () => json(saved), async () => denied ? json({}, 403) : json({ items: [term], next_offset: null }));
  fireEvent.click(screen.getByRole("button", { name: "Edit terms for Apple" }));
  fireEvent.change(screen.getByLabelText("Unit cost (THB per product unit)"), { target: { value: "0001.75" } });
  denied = true;
  await act(async () => { await client.invalidateQueries({ queryKey: termsReadKey, exact: true }); });
  const readRetry = await screen.findByRole("button", { name: "Retry saved supplier terms" });
  expect(screen.queryByRole("heading", { name: "Edit Apple terms" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).not.toBeVisible();
  expect(screen.queryByRole("option", { name: "Apple (APPLE)" })).not.toBeInTheDocument();
  expect(readRetry).toBeEnabled();
  denied = false;
  fireEvent.click(readRetry);
  await screen.findByRole("heading", { name: "Edit Apple terms" });
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
});

it("retains an original terms attempt when saved reads become invalid before the late success", async () => {
  let broken = false;
  let finish!: (response: Response) => void;
  let count = 0;
  const { client, fetcher } = await mount(async () => ++count === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(saved), async () => json({ items: broken ? null : [term], next_offset: null }));
  await fill();
  await waitFor(() => expect(finish).toBeDefined());
  broken = true;
  await act(async () => {
    client.setQueryData(termsReadKey, { items: null, next_offset: null });
    finish(json(saved));
  });
  await screen.findByRole("button", { name: "Retry saved supplier terms" });
  expect(screen.queryByText("Supplier terms saved.")).not.toBeInTheDocument();
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry saved supplier terms" }));
  await screen.findByRole("cell", { name: "APPLE" });
  expect(screen.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  fireEvent.click(await screen.findByRole("button", { name: "Retry same supplier terms" }));
  await screen.findByText("Supplier terms saved.");
  const posts = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(posts).toHaveLength(2);
  expect(posts[1][1]?.body).toBe(posts[0][1]?.body);
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});

it.each([401, 403])("keeps terms read denial through favorable cache replacement, remount and failed explicit retry (%s)", async (status) => {
  let readStatus = 200;
  const { client } = await mount(async () => json(saved), async () => readStatus === 200 ? json({ items: [term], next_offset: null }) : json({}, readStatus));
  readStatus = status;
  await act(async () => { await client.invalidateQueries({ queryKey: termsReadKey, exact: true }); });
  await screen.findByRole("button", { name: "Retry saved supplier terms" });
  await act(async () => { client.setQueryData(termsReadKey, { items: [term], next_offset: null }); });
  fireEvent.click(screen.getByRole("button", { name: "Toggle supplier workspace" }));
  fireEvent.click(screen.getByRole("button", { name: "Toggle supplier workspace" }));
  await screen.findByRole("option", { name: "Farm" });
  fireEvent.change(screen.getByLabelText("Catalog supplier"), { target: { value: supplier } });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Edit terms for Apple" })).not.toBeInTheDocument());
  expect(screen.queryByRole("cell", { name: "APPLE" })).not.toBeInTheDocument();
  readStatus = 503;
  fireEvent.click(await screen.findByRole("button", { name: "Retry saved supplier terms" }));
  await waitFor(() => expect(client.getQueryState(termsReadKey)?.status).toBe("error"));
  await act(async () => { client.setQueryData(termsReadKey, { items: [term], next_offset: null }); });
  expect(screen.queryByRole("cell", { name: "APPLE" })).not.toBeInTheDocument();
  readStatus = 200;
  fireEvent.click(await screen.findByRole("button", { name: "Retry saved supplier terms" }));
  await screen.findByRole("cell", { name: "APPLE" });
  expect(screen.getByRole("button", { name: "Edit terms for Apple" })).toBeEnabled();
});

it("locks an uncertain terms replacement and retries the original body/key without permitting another edit", async () => {
  let count = 0;
  const { fetcher } = await mount(async () => ++count === 1 ? json({}, 503) : json(saved));
  const panel = await fill();
  const retry = await panel.findByRole("button", { name: "Retry same supplier terms" });
  expect(panel.getByLabelText("Unit cost (THB per product unit)")).toBeDisabled();
  expect(panel.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  expect(panel.getByRole("button", { name: "Edit terms for Apple" })).toBeDisabled();
  expect(panel.getByRole("button", { name: "Previous terms page" })).toBeDisabled();
  fireEvent.click(retry);
  await panel.findByText("Supplier terms saved.");
  const posts = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(posts).toHaveLength(2);
  expect(posts[1][1]?.body).toBe(posts[0][1]?.body);
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});

it("keeps the same terms attempt through a workspace remount and subsequent definitive error", async () => {
  let count = 0;
  const { fetcher } = await mount(async () => ++count === 1 ? json({}, 503) : count === 2 ? json({ error: { code: "validation_error" } }, 422) : json(saved));
  await fill();
  await screen.findByRole("button", { name: "Retry same supplier terms" });
  fireEvent.click(screen.getByRole("button", { name: "Toggle supplier workspace" }));
  fireEvent.click(screen.getByRole("button", { name: "Toggle supplier workspace" }));
  const panel = await open();
  expect(panel.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  fireEvent.click(panel.getByRole("button", { name: "Retry same supplier terms" }));
  await waitFor(() => expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(2));
  await waitFor(() => expect(panel.getByRole("button", { name: "Retry same supplier terms" })).toBeEnabled());
  expect(panel.getByLabelText("Unit cost (THB per product unit)")).toBeDisabled();
  fireEvent.click(panel.getByRole("button", { name: "Retry same supplier terms" }));
  await panel.findByText("Supplier terms saved.");
  expect(new Set(fetcher.mock.calls.filter(([, options]) => options?.method === "POST").map(([, options]) => new Headers(options?.headers).get("Idempotency-Key"))).size).toBe(1);
  expect(panel.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("");
});

it("retains an in-flight attempt across remounts, blocks overlap and reconciles late success", async () => {
  let finish!: (response: Response) => void;
  let count = 0;
  const { fetcher } = await mount(async () => ++count === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(saved));
  await fill();
  await waitFor(() => expect(finish).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: "Toggle supplier workspace" }));
  fireEvent.click(screen.getByRole("button", { name: "Toggle supplier workspace" }));
  const panel = await open();
  expect(panel.getByLabelText("Unit cost (THB per product unit)")).toBeDisabled();
  fireEvent.submit(panel.getByRole("form", { name: "Save supplier terms" }));
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  await act(async () => { finish(json(saved)); });
  expect(panel.queryByText("Supplier terms saved.")).not.toBeInTheDocument();
  fireEvent.click(await panel.findByRole("button", { name: "Retry same supplier terms" }));
  await panel.findByText("Supplier terms saved.");
  expect(new Set(fetcher.mock.calls.filter(([, options]) => options?.method === "POST").map(([, options]) => new Headers(options?.headers).get("Idempotency-Key"))).size).toBe(1);
});

it("permits correction with a new key after a first definitive rejection", async () => {
  let count = 0;
  const { fetcher } = await mount(async (options) => ++count === 1 ? json({ error: { code: "validation_error" } }, 422) : json({ ...saved, ...JSON.parse(String(options.body)) }));
  const panel = await fill();
  await waitFor(() => expect(panel.getByLabelText("Unit cost (THB per product unit)")).toBeEnabled());
  expect(panel.queryByRole("button", { name: "Retry same supplier terms" })).not.toBeInTheDocument();
  fireEvent.change(panel.getByLabelText("Unit cost (THB per product unit)"), { target: { value: "1.90" } });
  fireEvent.click(panel.getByRole("button", { name: "Save supplier terms" }));
  await panel.findByText("Supplier terms saved.");
  const posts = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(posts).toHaveLength(2);
  expect(new Headers(posts[0][1]?.headers).get("Idempotency-Key")).not.toBe(new Headers(posts[1][1]?.headers).get("Idempotency-Key"));
  expect(JSON.parse(String(posts[1][1]?.body)).unit_cost_minor).toBe(190);
});

it.each([{}, { ...saved, organization_id: "00000000-0000-4000-8000-000000000002" }, { ...saved, unit_cost_minor: 125 }, { ...saved, product_id: supplier }])("does not confirm an unmatched persisted terms response %j", async (response) => {
  await mount(async () => json(response));
  const panel = await fill();
  await panel.findByRole("button", { name: "Retry same supplier terms" });
  expect(panel.queryByText("Supplier terms saved.")).not.toBeInTheDocument();
  expect(panel.getByLabelText("Unit cost (THB per product unit)")).toBeDisabled();
});

it("blocks retry when catalog membership is unresolved or malformed", async () => {
  const { client, fetcher } = await mount(async () => json({}, 503));
  await fill();
  const retry = await screen.findByRole("button", { name: "Retry same supplier terms" });
  await act(async () => { client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin", currency: "THB" }, { id: org, role: "viewer", currency: "THB" }] }); });
  fireEvent.click(retry);
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
});

it("quarantines a denied attempt until explicit access refresh and then retains its original key", async () => {
  let count = 0;
  const { fetcher } = await mount(async () => ++count === 1 ? json({}, 403) : json(saved));
  const panel = await fill();
  const refresh = await panel.findByRole("button", { name: "Refresh supplier terms access" });
  expect(panel.queryByText("Supplier terms saved.")).not.toBeInTheDocument();
  fireEvent.click(refresh);
  const retry = await panel.findByRole("button", { name: "Retry same supplier terms" });
  await waitFor(() => expect(retry).toBeEnabled());
  fireEvent.click(retry);
  await panel.findByText("Supplier terms saved.");
  const posts = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});

it("retains a late success after authority changes and requires permitted reconciliation", async () => {
  let finish!: (response: Response) => void;
  let count = 0;
  const { client, fetcher } = await mount(async () => ++count === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(saved));
  await fill();
  await waitFor(() => expect(finish).toBeDefined());
  await act(async () => { client.setQueryData(["organizations"], { items: [{ id: org, role: "viewer", currency: "THB" }] }); });
  await act(async () => { finish(json(saved)); });
  expect(screen.queryByText("Supplier terms saved.")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Save supplier terms" })).not.toBeInTheDocument();
  await act(async () => { client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin", currency: "THB" }] }); });
  const retry = await screen.findByRole("button", { name: "Retry same supplier terms" });
  fireEvent.click(retry);
  await screen.findByText("Supplier terms saved.");
  const posts = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(posts).toHaveLength(2);
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});

it("keeps an uncertain terms attempt locked while recovering a malformed saved-page refresh", async () => {
  let broken = false;
  let count = 0;
  const { client, fetcher } = await mount(async () => ++count === 1 ? json({}, 503) : json(saved), async () => json({ items: broken ? null : [term], next_offset: null }));
  const panel = await fill();
  await panel.findByRole("button", { name: "Retry same supplier terms" });
  broken = true;
  await act(async () => { await client.invalidateQueries({ queryKey: ["supplier-products", org, supplier] }); });
  const readRetry = await panel.findByRole("button", { name: "Retry saved supplier terms" });
  expect(panel.getByLabelText("Unit cost (THB per product unit)")).toBeDisabled();
  expect(panel.getByRole("button", { name: "Refresh saved supplier terms" })).toBeDisabled();
  broken = false;
  fireEvent.click(readRetry);
  await panel.findByRole("cell", { name: "APPLE" });
  expect(panel.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("0001.75");
  expect(panel.getByRole("button", { name: "Edit terms for Apple" })).toBeDisabled();
  fireEvent.click(panel.getByRole("button", { name: "Retry same supplier terms" }));
  await panel.findByText("Supplier terms saved.");
  expect(new Set(fetcher.mock.calls.filter(([, options]) => options?.method === "POST").map(([, options]) => new Headers(options?.headers).get("Idempotency-Key"))).size).toBe(1);
});

it.each([
  [{ error: { code: "request_failed" } }, 503],
  [{ items: [{ id: org, role: "organization_admin", currency: "THB" }, { id: org, role: "viewer", currency: "THB" }] }, 200],
  [{ items: [{ id: org, role: "viewer", currency: "THB" }] }, 200],
] as const)("keeps supplier terms denial after an unsuccessful fresh access response (%j, %s)", async (response, status) => {
  let count = 0;
  const { client, fetcher, setMembershipResponse } = await mount(async () => ++count === 1 ? json({}, 403) : json(saved));
  const panel = await fill();
  const refresh = await panel.findByRole("button", { name: "Refresh supplier terms access" });
  setMembershipResponse(response, status);
  fireEvent.click(refresh);
  await waitFor(() => {
    const state = client.getQueryState(["organizations"]);
    expect(state?.fetchStatus).toBe("idle");
    if (status === 503) expect(state?.status).toBe("error"); else expect(state?.data).toEqual(response);
  });
  await act(async () => { client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin", currency: "THB" }] }); });
  // Wait for the re-enabled parent editor, then check that the separate denial still blocks sending.
  await panel.findByLabelText("Unit cost (THB per product unit)");
  expect(await panel.findByRole("button", { name: "Refresh supplier terms access" })).toBeVisible();
  expect(panel.getByRole("button", { name: "Retry same supplier terms" })).toBeDisabled();
  setMembershipResponse({ items: [{ id: org, role: "organization_admin", currency: "THB" }] });
  fireEvent.click(panel.getByRole("button", { name: "Refresh supplier terms access" }));
  await waitFor(() => expect(panel.getByRole("button", { name: "Retry same supplier terms" })).toBeEnabled());
  fireEvent.click(panel.getByRole("button", { name: "Retry same supplier terms" }));
  await panel.findByText("Supplier terms saved.");
  const posts = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(posts).toHaveLength(2);
  expect(posts[1][1]?.body).toBe(posts[0][1]?.body);
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});
