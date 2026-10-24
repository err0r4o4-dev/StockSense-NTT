import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { ProductMetadata } from "./product-metadata";
import { editAttemptKey } from "./catalog-edit-recovery";

const org = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";
const category = "20000000-0000-4000-8000-000000000001";
const timestamp = "2026-10-22T08:00:00Z";
const original = { id, organization_id: org, created_at: timestamp, name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 1000, category_id: null, archived_at: null, lifecycle_version: 1 };
const definitions = [
  { kind: "category", button: "Save category", retry: "Retry same category assignment", label: "Category", input: category, body: { category_id: category }, saved: { ...original, category_id: category } },
  { kind: "barcode", button: "Add barcode", retry: "Retry same barcode creation", label: "Barcode", input: "000123", body: { product_id: id, barcode: "000123" }, saved: { id: category, organization_id: org, product_id: id, barcode: "000123", created_at: timestamp } },
  { kind: "unit", button: "Add unit", retry: "Retry same unit creation", label: "Unit name", input: "case", body: { product_id: id, name: "case", conversion_milli: 12000 }, saved: { id: category, organization_id: org, product_id: id, name: "case", conversion_milli: 12000, created_at: timestamp } },
] as const;
type Definition = typeof definitions[number];
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const attemptKey = (def: Definition) => def.kind === "category" ? editAttemptKey(org, "product-metadata", id) : ["catalog-metadata-create-attempt", org, id, def.kind];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

async function mount(write: () => Promise<Response>) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }] });
  let current: object = original;
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    if (init?.method === "POST" || init?.method === "PATCH") return write();
    const url = new URL(String(input), "http://localhost");
    // The list deliberately retains its earlier active snapshot. Only detail is current.
    if (url.pathname.endsWith("/products")) return json({ items: [original] });
    if (url.pathname.endsWith(`/products/${id}`)) return json(current);
    if (url.pathname.endsWith("/product-categories")) return json({ items: [{ id: category, organization_id: org, name: "Pantry", created_at: timestamp, updated_at: timestamp }] });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  const tree = () => <QueryClientProvider client={client}><OrganizationContext><ProductMetadata /></OrganizationContext></QueryClientProvider>;
  let view = render(tree());
  const select = async () => {
    await screen.findByRole("option", { name: "Apple (APPLE)" });
    fireEvent.change(screen.getByLabelText("Product"), { target: { value: id } });
    await screen.findByLabelText("Barcode");
    await screen.findByLabelText("Unit name");
    await screen.findByLabelText("Category");
  };
  await select();
  return {
    client, fetcher,
    writes: () => fetcher.mock.calls.filter(([, init]) => init?.method === "POST" || init?.method === "PATCH"),
    archive: () => { current = { ...original, archived_at: "2026-10-22T09:00:00Z", lifecycle_version: 2 }; client.setQueryData(["product", org, id], current); },
    restore: () => { current = { ...original, lifecycle_version: 3 }; client.setQueryData(["product", org, id], current); },
    remount: async () => { view.unmount(); view = render(tree()); await select(); },
  };
}
function fill(def: Definition) {
  const title = def.kind === "category" ? "Category assignment" : def.button;
  const trigger = def.kind === "category" ? "Assign category" : def.button;
  if (!screen.queryByRole("dialog", { name: title })?.hasAttribute("open")) fireEvent.click(screen.getByRole("button", { name: trigger }));
  fireEvent.change(screen.getByLabelText(def.label), { target: { value: def.input } });
  if (def.kind === "unit") fireEvent.change(screen.getByLabelText("Conversion (thousandths)"), { target: { value: "00012000" } });
}
function dialogFor(def: Definition) { return within(screen.getByRole("dialog", { name: def.kind === "category" ? "Category assignment" : def.button })); }

for (const def of definitions) {
  it(`does not defer an ineligible ${def.kind} submit into a new command after archive/restore in the same event batch`, async () => {
    const fixture = await mount(async () => json(def.saved));
    fill(def);
    const form = screen.getByRole("form", { name: def.kind === "category" ? "Category assignment" : def.button });
    await act(async () => { fixture.archive(); fireEvent.submit(form); fixture.restore(); });
    expect(fixture.writes()).toHaveLength(0);
    expect(fixture.client.getQueryData(attemptKey(def))).toBeNull();
    expect(screen.getByLabelText(def.label)).toHaveValue(def.input);
    fireEvent.submit(form);
    await waitFor(() => expect(fixture.writes()).toHaveLength(1));
  });

  it(`disables new ${def.kind} commands after archive while retaining the unsent draft through restore`, async () => {
    const fixture = await mount(async () => json(def.saved));
    fill(def);
    await act(async () => { fixture.archive(); });
    await screen.findByText("This catalog record is archived. Restore it before editing.");
    expect(dialogFor(def).getByRole("button", { name: def.button })).toBeDisabled();
    expect(screen.getByLabelText(def.label)).toBeDisabled();
    expect(fixture.writes()).toHaveLength(0);
    await act(async () => { fixture.restore(); });
    await waitFor(() => expect(dialogFor(def).getByRole("button", { name: def.button })).toBeEnabled());
    expect(screen.getByLabelText(def.label)).toHaveValue(def.input);
  });

  it(`does not freeze or send a new ${def.kind} command if archive reaches live cache before render`, async () => {
    const fixture = await mount(async () => json(def.saved));
    fill(def);
    const form = screen.getByRole("form", { name: def.kind === "category" ? "Category assignment" : def.button });
    await act(async () => { fixture.archive(); fireEvent.submit(form); });
    expect(fixture.writes()).toHaveLength(0);
    expect(fixture.client.getQueryData(attemptKey(def))).toBeNull();
  });

  it(`checks active detail again before a queued new ${def.kind} mutation sends HTTP`, async () => {
    const fixture = await mount(async () => json(def.saved));
    fill(def);
    const unsubscribe = fixture.client.getMutationCache().subscribe((event) => {
      if (event.type === "added") fixture.archive();
    });
    try {
      fireEvent.submit(screen.getByRole("form", { name: def.kind === "category" ? "Category assignment" : def.button }));
      await screen.findByText("This catalog record is archived. Restore it before editing.");
      await waitFor(() => expect(fixture.client.isMutating()).toBe(0));
      expect(fixture.writes()).toHaveLength(0);
    } finally { unsubscribe(); }
  });

  it.each([false, true])(`reconciles the original uncertain ${def.kind} body/key after archive (remount %s)`, async (remount) => {
    let writes = 0;
    const fixture = await mount(async () => ++writes === 1 ? json({}, 503) : json(def.saved));
    fill(def);
    fireEvent.submit(screen.getByRole("form", { name: def.kind === "category" ? "Category assignment" : def.button }));
    await screen.findByRole("button", { name: def.retry });
    await act(async () => { fixture.archive(); });
    await screen.findByText("This catalog record is archived. Restore it before editing.");
    if (remount) await fixture.remount();
    fireEvent.click(await screen.findByRole("button", { name: def.retry }));
    await waitFor(() => expect(fixture.client.getQueryData(attemptKey(def))).toBeNull());
    const requests = fixture.writes();
    expect(requests).toHaveLength(2);
    expect(requests[0][1]?.body).toBe(JSON.stringify(def.body));
    expect(requests[1][1]?.body).toBe(requests[0][1]?.body);
    expect(new Headers(requests[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[0][1]?.headers).get("Idempotency-Key"));
    expect(fixture.client.getQueryData(["product", org, id])).toMatchObject({ archived_at: "2026-10-22T09:00:00Z", lifecycle_version: 2 });
    if (def.kind === "category") {
      fireEvent.click(screen.getByRole("button", { name: "Assign category" }));
      expect(dialogFor(def).getByRole("button", { name: def.button })).toBeDisabled();
    } else {
      expect(screen.getByRole("button", { name: def.button })).toBeDisabled();
    }
  });
}
