import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProductMaintenance } from "./product-maintenance";
import { SupplierDetails } from "./supplier-details";
import { editAttemptKey } from "./catalog-edit-recovery";

const org = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";
const base = { id, organization_id: org, name: "Saved name", created_at: "2026-10-22T08:00:00Z", archived_at: null, lifecycle_version: 1 };
const records = { product: { ...base, sku: "SAVED", unit: "each", safety_stock_milli: 1000, category_id: null }, supplier: { ...base, lead_time_days: 2 } };
type Noun = keyof typeof records;
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(noun: Noun, write: () => Promise<Response>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }] });
  let current: object = records[noun];
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => init?.method === "PATCH" ? write() : json(current));
  vi.stubGlobal("fetch", fetcher);
  const tree = () => <QueryClientProvider client={client}>{noun === "product"
    ? <ProductMaintenance organizationId={org} productID={id} canWrite onSaved={() => undefined} />
    : <SupplierDetails organizationId={org} supplierID={id} canWrite />}</QueryClientProvider>;
  let view = render(tree());
  return {
    client, fetcher,
    remount: () => { view.unmount(); view = render(tree()); },
    archive: () => { current = { ...records[noun], name: "Later archived name", archived_at: "2026-10-22T09:00:00Z", lifecycle_version: 2 }; client.setQueryData([noun, org, id], current); },
    restore: () => { current = { ...records[noun], lifecycle_version: 3 }; client.setQueryData([noun, org, id], current); },
  };
}

for (const noun of ["product", "supplier"] as const) {
  const field = `${noun === "product" ? "Product" : "Supplier"} display name`;

  it(`does not defer an ineligible ${noun} edit submit into a new command after a synchronous archive/restore`, async () => {
    const { client, fetcher, archive, restore } = mount(noun, async () => json(records[noun]));
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    const form = screen.getByRole("form", { name: `Edit ${noun} details` });
    await act(async () => { archive(); fireEvent.submit(form); restore(); });
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);
    expect(client.getQueryData(editAttemptKey(org, `${noun}s`, id))).toBeNull();
    fireEvent.submit(form);
    await waitFor(() => expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1));
  });

  it.each([false, true])(`reconciles an uncertain ${noun} edit with its original body/key after a later archive (remount %s)`, async (remount) => {
    let writes = 0;
    const fixture = mount(noun, async () => ++writes === 1 ? json({}, 503) : json({ ...records[noun], name: "Revised name" }));
    const { client, fetcher, archive } = fixture;
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    fireEvent.change(screen.getByLabelText(field), { target: { value: "Revised name" } });
    fireEvent.submit(screen.getByRole("form", { name: `Edit ${noun} details` }));
    await screen.findByRole("button", { name: "Retry same detail update" });
    await act(async () => { archive(); });
    await screen.findByText("This catalog record is archived. Restore it before editing.");
    if (remount) fixture.remount();
    fireEvent.click(screen.getByRole("button", { name: "Retry same detail update" }));
    await waitFor(() => expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(2));
    await waitFor(() => expect(client.getQueryData(editAttemptKey(org, `${noun}s`, id))).toBeNull());
    const patches = fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH");
    expect(patches[1][1]?.body).toBe(patches[0][1]?.body);
    expect(new Headers(patches[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(patches[0][1]?.headers).get("Idempotency-Key"));
    expect(screen.queryByRole("button", { name: `Edit ${noun} details` })).not.toBeInTheDocument();
    expect(client.getQueryData([noun, org, id])).toMatchObject({ name: "Later archived name", lifecycle_version: 2 });
  });

  it(`does not freeze or send a new ${noun} edit when the live cache becomes archived before render`, async () => {
    const { client, fetcher, archive } = mount(noun, async () => json(records[noun]));
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    const form = screen.getByRole("form", { name: `Edit ${noun} details` });
    await act(async () => { archive(); fireEvent.submit(form); });
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);
    expect(client.getQueryData(editAttemptKey(org, `${noun}s`, id))).toBeNull();
    await screen.findByText("This catalog record is archived. Restore it before editing.");
    expect(screen.getByRole("button", { name: `Save ${noun} details` })).toBeDisabled();
    expect(screen.getByRole("button", { name: `Discard ${noun} detail edits` })).toBeEnabled();
  });

  it(`never replaces a newer ${noun} lifecycle snapshot with a late successful edit response`, async () => {
    let finish!: (value: Response) => void;
    const { client, archive } = mount(noun, async () => new Promise<Response>((resolve) => { finish = resolve; }));
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    fireEvent.change(screen.getByLabelText(field), { target: { value: "Revised name" } });
    fireEvent.submit(screen.getByRole("form", { name: `Edit ${noun} details` }));
    await waitFor(() => expect(finish).toBeDefined());
    await act(async () => { archive(); });
    await screen.findByText("This catalog record is archived. Restore it before editing.");
    const snapshots: unknown[] = [];
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.query.queryKey[0] === noun) snapshots.push(event.query.state.data);
    });
    try {
      await act(async () => { finish(json({ ...records[noun], name: "Revised name" })); });
      await waitFor(() => expect(client.getQueryData(editAttemptKey(org, `${noun}s`, id))).toBeNull());
      expect(snapshots.length).toBeGreaterThan(0);
      for (const snapshot of snapshots) expect(snapshot).toMatchObject({ lifecycle_version: 2, archived_at: "2026-10-22T09:00:00Z" });
    } finally { unsubscribe(); }
  });

  it(`checks active ${noun} state again if archive happens while a new mutation is queued`, async () => {
    const { client, fetcher, archive } = mount(noun, async () => json(records[noun]));
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${noun} details` }));
    const unsubscribe = client.getMutationCache().subscribe((event) => {
      if (event.type === "added" && event.mutation.options.mutationKey?.[0] === "catalog-edit") archive();
    });
    try {
      fireEvent.submit(screen.getByRole("form", { name: `Edit ${noun} details` }));
      await screen.findByText("This catalog record is archived. Restore it before editing.");
      await waitFor(() => expect(client.isMutating()).toBe(0));
      expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);
      expect(client.getQueryData(editAttemptKey(org, `${noun}s`, id))).toMatchObject({ uncertain: true });
    } finally { unsubscribe(); }
  });
}
