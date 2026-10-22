import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ProductMaintenance } from "./product-maintenance";
import { SupplierDetails } from "./supplier-details";
import { editAttemptKey } from "./catalog-edit-recovery";

type Noun = "product" | "supplier";
const org = "00000000-0000-4000-8000-000000000001";
const foreign = "00000000-0000-4000-8000-000000000002";
const id = "10000000-0000-4000-8000-000000000001";
const otherID = "10000000-0000-4000-8000-000000000002";
const base = { id, organization_id: org, name: "Saved name", created_at: "2026-10-22T08:00:00Z" };
const records = { product: { ...base, sku: "SAVED", unit: "each", safety_stock_milli: 1000, category_id: null }, supplier: { ...base, lead_time_days: 2 } };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
class Boundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  render() { return this.state.crashed ? <p>Detail rendering crashed</p> : this.props.children; }
}
function mount(noun: Noun, read: (init?: RequestInit) => Promise<Response>, write: (init?: RequestInit) => Promise<Response> = async () => json({}, 503), cached?: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }, { id: foreign, role: "organization_admin" }] });
  if (cached !== undefined) client.setQueryData([noun, org, id], cached);
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => init?.method === "PATCH" ? write(init) : read(init));
  vi.stubGlobal("fetch", fetcher);
  const saved = vi.fn();
  const tree = (organizationId = org, recordID = id) => <Boundary><QueryClientProvider client={client}>{noun === "product"
    ? <ProductMaintenance organizationId={organizationId} productID={recordID} canWrite onSaved={saved} />
    : <SupplierDetails organizationId={organizationId} supplierID={recordID} canWrite />}</QueryClientProvider></Boundary>;
  const view = render(tree());
  return { client, fetcher, saved, view, tree, refresh: () => client.invalidateQueries({ queryKey: [noun, org, id], exact: true }) };
}
const label = (noun: Noun) => `${noun === "product" ? "Product" : "Supplier"} display name`;
const summary = (noun: Noun) => noun === "product" ? "SAVED · Saved name" : "Saved name · lead time 2 days";
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

for (const noun of ["product", "supplier"] as const) {
  const invalid = [null, {}, { ...records[noun], id: otherID }, { ...records[noun], organization_id: foreign }, { ...records[noun], name: {} }, { ...records[noun], created_at: "not-a-timestamp" }, noun === "product" ? { ...records.product, safety_stock_milli: 0.5 } : { ...records.supplier, lead_time_days: 366 }, noun === "product" ? { ...records.product, category_id: "not-a-uuid" } : { ...records.supplier, lead_time_days: "2" }];
  it.each(invalid)(`rejects malformed or mismatched ${noun} details before rendering/editing and recovers explicitly %j`, async (payload) => {
    let broken = true;
    mount(noun, async () => json(broken ? payload : records[noun]));
    const retry = await screen.findByRole("button", { name: `Retry ${noun} details` });
    expect(screen.queryByText("Detail rendering crashed")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Edit ${noun} details` })).not.toBeInTheDocument();
    broken = false;
    fireEvent.click(retry);
    await screen.findByText(summary(noun));
    expect(screen.getByRole("button", { name: `Edit ${noun} details` })).toBeEnabled();
  });

  it(`validates a shared ${noun} detail cache before using it as an edit snapshot`, async () => {
    mount(noun, async () => json(records[noun]), undefined, { ...records[noun], organization_id: foreign });
    const retry = await screen.findByRole("button", { name: `Retry ${noun} details` });
    expect(screen.queryByText(summary(noun))).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Edit ${noun} details` })).not.toBeInTheDocument();
    fireEvent.click(retry);
    await screen.findByText(summary(noun));
  });

  it.each([401, 403, 503])(`conceals cached ${noun} details and edit controls after a failed read (%s)`, async (status) => {
    let failed = false;
    const { refresh } = mount(noun, async () => failed ? json({ error: { code: status === 503 ? "request_failed" : "forbidden", message: "Private diagnostic" } }, status) : json(records[noun]));
    await screen.findByText(summary(noun));
    failed = true;
    await act(async () => { await refresh(); });
    const retry = await screen.findByRole("button", { name: `Retry ${noun} details` });
    expect(screen.queryByText(summary(noun))).not.toBeInTheDocument();
    expect(screen.queryByText("Private diagnostic")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Edit ${noun} details` })).not.toBeInTheDocument();
    failed = false;
    fireEvent.click(retry);
    await screen.findByText(summary(noun));
  });

  it(`conceals ${noun} details while fetching or paused and restores the draft without changing original expected values`, async () => {
    let pending = false;
    let finish!: (response: Response) => void;
    const { refresh, fetcher } = mount(noun, async () => pending ? new Promise<Response>((resolve) => { finish = resolve; }) : json(records[noun]));
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    fireEvent.change(screen.getByLabelText(label(noun)), { target: { value: "Unsaved draft" } });
    pending = true;
    act(() => { void refresh(); });
    await waitFor(() => expect(finish).toBeDefined());
    expect(screen.queryByText(summary(noun))).not.toBeInTheDocument();
    expect(screen.queryByLabelText(label(noun))).not.toBeInTheDocument();
    await act(async () => { finish(json({ ...records[noun], name: "Later remote name" })); });
    expect(await screen.findByLabelText(label(noun))).toHaveValue("Unsaved draft");
    pending = false;
    onlineManager.setOnline(false);
    act(() => { void refresh(); });
    await screen.findByText(`Loading ${noun} details…`);
    expect(screen.queryByLabelText(label(noun))).not.toBeInTheDocument();
    act(() => { onlineManager.setOnline(true); });
    expect(await screen.findByLabelText(label(noun))).toHaveValue("Unsaved draft");
    fireEvent.submit(screen.getByRole("form", { name: `Edit ${noun} details` }));
    await screen.findByRole("button", { name: "Retry same detail update" });
    const patch = fetcher.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(JSON.parse(String(patch?.[1]?.body))).toMatchObject({ name: "Unsaved draft", expected_name: "Saved name" });
  });

  it(`preserves an uncertain ${noun} update across denied detail reads and retries the same body/key only after recovery`, async () => {
    let denied = false;
    const { refresh, fetcher } = mount(noun, async () => denied ? json({}, 403) : json(records[noun]));
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    fireEvent.change(screen.getByLabelText(label(noun)), { target: { value: "Unconfirmed draft" } });
    fireEvent.submit(screen.getByRole("form", { name: `Edit ${noun} details` }));
    await screen.findByRole("button", { name: "Retry same detail update" });
    denied = true;
    await act(async () => { await refresh(); });
    const retryRead = await screen.findByRole("button", { name: `Retry ${noun} details` });
    expect(screen.queryByLabelText(label(noun))).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry same detail update" })).not.toBeInTheDocument();
    denied = false;
    fireEvent.click(retryRead);
    fireEvent.click(await screen.findByRole("button", { name: "Retry same detail update" }));
    await waitFor(() => expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(2));
    const patches = fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH");
    expect(patches[1][1]?.body).toBe(patches[0][1]?.body);
    expect(new Headers(patches[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(patches[0][1]?.headers).get("Idempotency-Key"));
    expect(screen.getByLabelText(label(noun))).toHaveValue("Unconfirmed draft");
    expect(screen.getByRole("button", { name: `Discard ${noun} detail edits` })).toBeDisabled();
  });

  it(`rechecks the current ${noun} detail cache at the write boundary before freezing an attempt`, async () => {
    const { client, fetcher } = mount(noun, async () => json(records[noun]));
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    const form = screen.getByRole("form", { name: `Edit ${noun} details` });
    // A cache update and submit can be batched before React conceals the form.
    await act(async () => {
      client.setQueryData([noun, org, id], { ...records[noun], organization_id: foreign });
      fireEvent.submit(form);
    });
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);
    expect(client.getQueryData(editAttemptKey(org, `${noun}s`, id))).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: `Retry ${noun} details` }));
    expect(await screen.findByLabelText(label(noun))).toBeEnabled();
  });

  it(`retains a late ${noun} save confirmation during a denied detail read for same-key reconciliation`, async () => {
    let failed = false;
    let finish!: (response: Response) => void;
    let writes = 0;
    const savedRecord = { ...records[noun], name: "Revised name" };
    const { refresh, fetcher, saved } = mount(noun, async () => failed ? json({}, 403) : json(records[noun]), async () => ++writes === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(savedRecord));
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    fireEvent.change(screen.getByLabelText(label(noun)), { target: { value: "Revised name" } });
    fireEvent.submit(screen.getByRole("form", { name: `Edit ${noun} details` }));
    await waitFor(() => expect(finish).toBeDefined());
    failed = true;
    await act(async () => { await refresh(); });
    await act(async () => { finish(json(savedRecord)); });
    expect(saved).not.toHaveBeenCalled();
    expect(screen.queryByText("Supplier details saved.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry same detail update" })).not.toBeInTheDocument();
    failed = false;
    fireEvent.click(await screen.findByRole("button", { name: `Retry ${noun} details` }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry same detail update" }));
    await screen.findByRole("button", { name: `Edit ${noun} details` });
    const patches = fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH");
    expect(patches).toHaveLength(2);
    expect(patches[1][1]?.body).toBe(patches[0][1]?.body);
    expect(new Headers(patches[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(patches[0][1]?.headers).get("Idempotency-Key"));
  });

  it(`cancels a superseded ${noun} read and rejects late cross-tenant details`, async () => {
    let signal: AbortSignal | null | undefined;
    let finish!: (response: Response) => void;
    const { view, tree } = mount(noun, async (init) => {
      if (new Headers(init?.headers).get("X-Organization-ID") === org) { signal = init?.signal; return new Promise<Response>((resolve) => { finish = resolve; }); }
      return json({ ...records[noun], organization_id: foreign, name: "Other tenant" });
    });
    await waitFor(() => expect(finish).toBeDefined());
    view.rerender(tree(foreign));
    expect(await screen.findByRole("button", { name: `Edit ${noun} details` })).toBeEnabled();
    expect(signal?.aborted).toBe(true);
    await act(async () => { finish(json(records[noun])); });
    expect(screen.queryByText(summary(noun))).not.toBeInTheDocument();
  });
}
