import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProductMaintenance } from "./product-maintenance";
import { SupplierDetails } from "./supplier-details";

type Noun = "product" | "supplier";
const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const id = "10000000-0000-4000-8000-000000000001";
const otherId = "10000000-0000-4000-8000-000000000002";
const base = { id, organization_id: organization, name: "Original", created_at: "2026-10-22T08:00:00Z" };
const originals = { product: { ...base, sku: "OLD", unit: "each", safety_stock_milli: 1000, category_id: null }, supplier: { ...base, lead_time_days: 2 } };
const results = { product: { ...originals.product, name: "Revised", sku: "NEW", safety_stock_milli: 2500 }, supplier: { ...originals.supplier, name: "Revised", lead_time_days: 4 } };
const bodies = {
  product: { sku: "NEW", name: "Revised", safety_stock_milli: 2500, expected_sku: "OLD", expected_name: "Original", expected_safety_stock_milli: 1000 },
  supplier: { name: "Revised", lead_time_days: 4, expected_name: "Original", expected_lead_time_days: 2 },
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const failure = (status: number, code = "conflict") => json({ error: { code, message: "Private database diagnostic" } }, status);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(noun: Noun, write: (options?: RequestInit) => Promise<Response> = async () => failure(503)) {
  const memberships = { items: [{ id: organization, role: "organization_admin" }, { id: otherOrganization, role: "purchasing_manager" }] };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], memberships);
  let record: unknown = originals[noun];
  const fetcher = vi.fn<typeof fetch>(async (url, options) => options?.method === "PATCH" ? write(options) : json(String(url).endsWith("/organizations") ? memberships : record));
  vi.stubGlobal("fetch", fetcher);
  const saved = vi.fn();
  const tree = (org = organization, resourceId = id, canWrite = true) => <QueryClientProvider client={client}>{noun === "product"
    ? <ProductMaintenance organizationId={org} productID={resourceId} canWrite={canWrite} onSaved={saved} />
    : <SupplierDetails organizationId={org} supplierID={resourceId} canWrite={canWrite} />}</QueryClientProvider>;
  const view = render(tree());
  return { client, fetcher, saved, view, tree, setRecord: (value: unknown) => { record = value; } };
}
const patches = (fetcher: ReturnType<typeof mount>["fetcher"]) => fetcher.mock.calls.filter(([, options]) => options?.method === "PATCH");
async function edit(noun: Noun) {
  fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
  fireEvent.change(screen.getByLabelText(`${noun === "product" ? "Product" : "Supplier"} display name`), { target: { value: "Revised" } });
  if (noun === "product") fireEvent.change(screen.getByLabelText("Product SKU"), { target: { value: "NEW" } });
  fireEvent.change(screen.getByLabelText(noun === "product" ? "Product safety stock (thousandths)" : "Supplier lead time (days)"), { target: { value: noun === "product" ? "0002500" : "0004" } });
}
function submit(noun: Noun) { fireEvent.submit(screen.getByRole("form", { name: `Edit ${noun} details` })); }
const retry = () => screen.findByRole("button", { name: "Retry same detail update" });

// A fresh PATCH key or abandoning an unknown outcome defeats the existing server replay contract.
for (const noun of ["product", "supplier"] as const) {
  it(`retries ${noun} edits with the original exact body/key and locks discard`, async () => {
    const { fetcher } = mount(noun); await edit(noun); submit(noun);
    fireEvent.click(await retry());
    await waitFor(() => expect(patches(fetcher)).toHaveLength(2));
    const [first, second] = patches(fetcher);
    expect(first[0]).toBe(`/api/v1/${noun}s/${id}`);
    expect(JSON.parse(String(first[1]?.body))).toEqual(bodies[noun]);
    expect(second[1]?.body).toBe(first[1]?.body);
    expect(new Headers(first[1]?.headers).get("Idempotency-Key")).toMatch(/^[\da-f-]{36}$/);
    expect(new Headers(second[1]?.headers).get("Idempotency-Key")).toBe(new Headers(first[1]?.headers).get("Idempotency-Key"));
    expect(new Headers(second[1]?.headers).get("X-Organization-ID")).toBe(organization);
    expect(screen.getByRole("button", { name: `Discard ${noun} detail edits` })).toBeDisabled();
    expect(screen.getByLabelText(`${noun === "product" ? "Product" : "Supplier"} display name`)).toBeDisabled();
    expect(screen.queryByText("Private database diagnostic")).not.toBeInTheDocument();
  });

  it(`serializes rapid ${noun} saves and pending remounts, retaining late success for reconciliation`, async () => {
    let finish!: (response: Response) => void;
    let calls = 0;
    const { fetcher, view, tree } = mount(noun, async () => ++calls === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(results[noun]));
    await edit(noun); submit(noun); submit(noun);
    await waitFor(() => expect(patches(fetcher)).toHaveLength(1));
    view.unmount(); render(tree());
    expect(await screen.findByLabelText(`${noun === "product" ? "Product" : "Supplier"} display name`)).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Retry same detail update" })).not.toBeInTheDocument();
    await act(async () => finish(json(results[noun])));
    fireEvent.click(await retry());
    await screen.findByRole("button", { name: `Edit ${noun} details` });
    expect(patches(fetcher)).toHaveLength(2);
    expect(new Headers(patches(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(patches(fetcher)[0][1]?.headers).get("Idempotency-Key"));
  });

  it(`restores uncertain ${noun} drafts without replacing the expected snapshot with a newer read`, async () => {
    const { fetcher, view, tree, setRecord, client } = mount(noun);
    await edit(noun); submit(noun); await retry();
    setRecord({ ...originals[noun], name: "A later remote update" });
    await act(async () => { await client.invalidateQueries({ queryKey: [noun, organization, id], exact: true }); });
    expect(client.getQueryData([noun, organization, id])).toEqual({ ...originals[noun], name: "A later remote update" });
    view.unmount(); render(tree());
    fireEvent.click(await retry());
    await waitFor(() => expect(patches(fetcher)).toHaveLength(2));
    expect(screen.getByLabelText(`${noun === "product" ? "Product" : "Supplier"} display name`)).toHaveValue("Revised");
    expect(JSON.parse(String(patches(fetcher)[1][1]?.body))).toEqual(bodies[noun]);
  });

  it(`retains ${noun} uncertainty after a later conflict and prevents reload/replacement`, async () => {
    let calls = 0;
    mount(noun, async () => ++calls === 1 ? failure(503) : failure(409));
    await edit(noun); submit(noun); fireEvent.click(await retry());
    await waitFor(() => expect(calls).toBe(2));
    expect(await retry()).toBeVisible();
    expect(screen.queryByRole("button", { name: `Reload latest ${noun} details` })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Discard ${noun} detail edits` })).toBeDisabled();
  });

  it(`preserves definitive ${noun} conflict reload and uses the explicitly refreshed snapshot`, async () => {
    const { fetcher, setRecord } = mount(noun, async () => failure(409));
    await edit(noun); submit(noun);
    await screen.findByRole("button", { name: `Reload latest ${noun} details` });
    expect(screen.getByLabelText(`${noun === "product" ? "Product" : "Supplier"} display name`)).toHaveValue("Revised");
    setRecord({ ...originals[noun], name: "Latest" });
    fireEvent.click(screen.getByRole("button", { name: `Reload latest ${noun} details` }));
    await screen.findByRole("button", { name: `Edit ${noun} details` });
    await edit(noun); submit(noun);
    await waitFor(() => expect(patches(fetcher)).toHaveLength(2));
    expect(JSON.parse(String(patches(fetcher)[1][1]?.body)).expected_name).toBe("Latest");
    expect(new Headers(patches(fetcher)[1][1]?.headers).get("Idempotency-Key")).not.toBe(new Headers(patches(fetcher)[0][1]?.headers).get("Idempotency-Key"));
  });

  it.each([{}, { ...results[noun], organization_id: otherOrganization }, { ...results[noun], id: otherId }, { ...results[noun], name: "Wrong result" }])(`rejects unconfirmed ${noun} success %j`, async (result) => {
    const { saved } = mount(noun, async () => json(result));
    await edit(noun); submit(noun); await retry();
    expect(saved).not.toHaveBeenCalled();
    expect(screen.getByRole("form", { name: `Edit ${noun} details` })).toBeVisible();
  });

  it(`rechecks current ${noun} edit authority at the retry boundary`, async () => {
    const { fetcher, client } = mount(noun); await edit(noun); submit(noun);
    const button = await retry();
    act(() => { client.setQueryData(["organizations"], { items: [{ id: organization, role: "viewer" }] }); fireEvent.click(button); });
    await screen.findByText("Current catalog permission is required to edit these details.");
    expect(patches(fetcher)).toHaveLength(1);
  });

  it.each([401, 403])(`quarantines ${noun} denial %s until explicit access refresh`, async (status) => {
    const { fetcher } = mount(noun, async () => failure(status, "forbidden")); await edit(noun); submit(noun);
    await screen.findByText("The server denied this detail update. Refresh access before retrying.");
    expect(screen.queryByRole("button", { name: "Retry same detail update" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh detail update access" }));
    fireEvent.click(await retry());
    await waitFor(() => expect(patches(fetcher)).toHaveLength(2));
    expect(new Headers(patches(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(patches(fetcher)[0][1]?.headers).get("Idempotency-Key"));
  });

  it(`isolates a late ${noun} edit from another tenant and restores it on return`, async () => {
    let finish!: (response: Response) => void;
    const { view, tree, setRecord, saved } = mount(noun, () => new Promise<Response>((resolve) => { finish = resolve; }));
    await edit(noun); submit(noun);
    await waitFor(() => expect(screen.getByRole("button", { name: `Discard ${noun} detail edits` })).toBeDisabled());
    setRecord({ ...originals[noun], organization_id: otherOrganization, name: "Other tenant" });
    view.rerender(tree(otherOrganization));
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    fireEvent.change(screen.getByLabelText(`${noun === "product" ? "Product" : "Supplier"} display name`), { target: { value: "Other draft" } });
    await act(async () => finish(json(results[noun])));
    expect(screen.getByLabelText(`${noun === "product" ? "Product" : "Supplier"} display name`)).toHaveValue("Other draft");
    expect(saved).not.toHaveBeenCalled();
    setRecord(originals[noun]); view.rerender(tree());
    await retry();
    expect(screen.getByLabelText(`${noun === "product" ? "Product" : "Supplier"} display name`)).toHaveValue("Revised");
  });

  it(`retains ${noun} uncertainty after network loss followed by validation rejection`, async () => {
    let count = 0;
    const { fetcher } = mount(noun, async () => { if (++count === 1) throw new TypeError("Network unavailable"); return failure(422, "validation_error"); });
    await edit(noun); submit(noun); fireEvent.click(await retry());
    await waitFor(() => expect(patches(fetcher)).toHaveLength(2));
    expect(await retry()).toBeVisible();
    expect(screen.getByRole("button", { name: `Discard ${noun} detail edits` })).toBeDisabled();
    expect(new Headers(patches(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(patches(fetcher)[0][1]?.headers).get("Idempotency-Key"));
  });

  it(`does not confirm ${noun} success after permission is revoked in flight`, async () => {
    let finish!: (response: Response) => void;
    const { client, saved } = mount(noun, () => new Promise<Response>((resolve) => { finish = resolve; }));
    await edit(noun); submit(noun);
    await waitFor(() => expect(screen.getByRole("button", { name: `Discard ${noun} detail edits` })).toBeDisabled());
    act(() => { client.setQueryData(["organizations"], { items: [{ id: organization, role: "viewer" }] }); });
    await screen.findByText("Current catalog permission is required to edit these details.");
    await act(async () => finish(json(results[noun])));
    expect(saved).not.toHaveBeenCalled();
    expect(screen.queryByText("Supplier details saved.")).not.toBeInTheDocument();
    act(() => { client.setQueryData(["organizations"], { items: [{ id: organization, role: "organization_admin" }] }); });
    await retry();
  });

  it(`does not release ${noun} quarantine when explicit access refresh fails`, async () => {
    const { fetcher } = mount(noun, async () => failure(403, "forbidden"));
    await edit(noun); submit(noun);
    await screen.findByText("The server denied this detail update. Refresh access before retrying.");
    fetcher.mockImplementation(async (url, options) => String(url).endsWith("/organizations") ? failure(503) : options?.method === "PATCH" ? failure(403) : json(originals[noun]));
    fireEvent.click(screen.getByRole("button", { name: "Refresh detail update access" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh detail update access" })).not.toBeDisabled());
    expect(screen.getByText("The server denied this detail update. Refresh access before retrying.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Retry same detail update" })).not.toBeInTheDocument();
    expect(patches(fetcher)).toHaveLength(1);
  });

  it(`blocks ${noun} retry during membership refetch and restores its immutable attempt afterwards`, async () => {
    const { client, fetcher } = mount(noun); await edit(noun); submit(noun);
    const button = await retry();
    let finish!: (value: unknown) => void;
    let pending!: Promise<unknown>;
    act(() => {
      pending = client.fetchQuery({ queryKey: ["organizations"], staleTime: 0, queryFn: () => new Promise((resolve) => { finish = resolve; }) });
      fireEvent.click(button);
    });
    await screen.findByText("Checking catalog permissions…");
    expect(patches(fetcher)).toHaveLength(1);
    await act(async () => { finish({ items: [{ id: organization, role: "organization_admin" }] }); await pending; });
    fireEvent.click(await retry());
    await waitFor(() => expect(patches(fetcher)).toHaveLength(2));
    expect(JSON.parse(String(patches(fetcher)[1][1]?.body))).toEqual(bodies[noun]);
  });

  it(`fails closed on ambiguous ${noun} membership and does not treat canWrite as authority`, async () => {
    const { client, fetcher } = mount(noun);
    act(() => { client.setQueryData(["organizations"], { items: [{ id: organization, role: "organization_admin" }, { id: organization, role: "viewer" }] }); });
    await screen.findByText("Current catalog permission is required to edit these details.");
    expect(screen.queryByRole("button", { name: `Edit ${noun} details` })).not.toBeInTheDocument();
    expect(patches(fetcher)).toHaveLength(0);
  });

  it(`keeps different ${noun} records independent while preserving a pending attempt`, async () => {
    let finish!: (response: Response) => void;
    const { view, tree, setRecord, saved } = mount(noun, () => new Promise<Response>((resolve) => { finish = resolve; }));
    await edit(noun); submit(noun);
    await waitFor(() => expect(screen.getByRole("button", { name: `Discard ${noun} detail edits` })).toBeDisabled());
    setRecord({ ...originals[noun], id: otherId, name: "Another record" }); view.rerender(tree(organization, otherId));
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    fireEvent.change(screen.getByLabelText(`${noun === "product" ? "Product" : "Supplier"} display name`), { target: { value: "Another draft" } });
    await act(async () => finish(json(results[noun])));
    expect(screen.getByLabelText(`${noun === "product" ? "Product" : "Supplier"} display name`)).toHaveValue("Another draft");
    expect(screen.getByRole("button", { name: `Discard ${noun} detail edits` })).not.toBeDisabled();
    expect(saved).not.toHaveBeenCalled();
    setRecord(originals[noun]); view.rerender(tree()); await retry();
  });
}

it.each([{ ...results.product, unit: "carton" }, { ...results.product, safety_stock_milli: 2501 }, { ...results.product, sku: "OTHER" }])("rejects changed immutable units or mismatched product values %j", async (result) => {
  const { saved } = mount("product", async () => json(result)); await edit("product"); submit("product");
  await retry(); expect(saved).not.toHaveBeenCalled();
});

it("rejects a supplier response with a mismatched lead time", async () => {
  mount("supplier", async () => json({ ...results.supplier, lead_time_days: 5 })); await edit("supplier"); submit("supplier"); await retry();
  expect(screen.queryByText("Supplier details saved.")).not.toBeInTheDocument();
});
