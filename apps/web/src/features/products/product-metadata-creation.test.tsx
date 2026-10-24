import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { ProductMetadata } from "./product-metadata";

const org = "00000000-0000-4000-8000-000000000001";
const otherOrg = "00000000-0000-4000-8000-000000000002";
const product = "10000000-0000-4000-8000-000000000001";
const otherProduct = "10000000-0000-4000-8000-000000000002";
const savedID = "20000000-0000-4000-8000-000000000001";
const timestamp = "2026-10-22T08:00:00Z";
const productRow = { id: product, organization_id: org, created_at: timestamp, name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 1000, category_id: null };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const definitions = [
  { kind: "barcode", resource: "product-barcodes", label: "Barcode", button: "Add barcode", retry: "Retry same barcode creation", refresh: "Refresh barcode creation access", body: { product_id: product, barcode: "000123" }, values: { barcode: "000123" } },
  { kind: "unit", resource: "product-units", label: "Unit name", button: "Add unit", retry: "Retry same unit creation", refresh: "Refresh unit creation access", body: { product_id: product, name: "case", conversion_milli: 12000 }, values: { name: "case", conversion_milli: 12000 } },
] as const;
type Definition = typeof definitions[number];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function Switch() { const { setOrganizationId } = useOrganization(); return <button onClick={() => setOrganizationId(otherOrg)}>Switch tenant</button>; }
async function mount(write: (init: RequestInit) => Promise<Response>) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  let memberships: unknown = { items: [{ id: org, role: "organization_admin" }, { id: otherOrg, role: "purchasing_manager" }] };
  client.setQueryData(["organizations"], memberships);
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (init?.method === "POST") return write(init);
    if (url.pathname.endsWith("/organizations")) return json(memberships);
    const requestedOrg = new Headers(init?.headers).get("X-Organization-ID");
    if (url.pathname.endsWith("/products")) return json({ items: [{ ...productRow, organization_id: requestedOrg }, { ...productRow, organization_id: requestedOrg, id: otherProduct, name: "Bean", sku: "BEAN" }] });
    if (url.pathname.endsWith(`/products/${product}`)) return json({ ...productRow, organization_id: requestedOrg });
    if (url.pathname.endsWith(`/products/${otherProduct}`)) return json({ ...productRow, id: otherProduct, organization_id: requestedOrg, name: "Bean", sku: "BEAN" });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><Switch /><ProductMetadata /></OrganizationContext></QueryClientProvider>);
  await screen.findByRole("option", { name: "Apple (APPLE)" });
  fireEvent.change(screen.getByLabelText("Product"), { target: { value: product } });
  await screen.findByLabelText("Barcode");
  return { client, fetcher, setMemberships: (value: unknown) => { memberships = value; } };
}
function submit(def: Definition) {
  if (!screen.getByLabelText(def.label).closest("dialog")?.hasAttribute("open")) fireEvent.click(screen.getByRole("button", { name: def.button }));
  fireEvent.change(screen.getByLabelText(def.label), { target: { value: def.kind === "barcode" ? "000123" : " case " } });
  if (def.kind === "unit") fireEvent.change(screen.getByLabelText("Conversion (thousandths)"), { target: { value: "00012000" } });
  fireEvent.submit(screen.getByRole("form", { name: def.button }));
}
const posts = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
const key = (request: RequestInit | undefined) => new Headers(request?.headers).get("Idempotency-Key");
const saved = (def: Definition) => ({ id: savedID, organization_id: org, created_at: timestamp, ...def.body });

for (const def of definitions) {
  it(`opens ${def.kind} creation in a dialog while keeping the form mounted on demand`, async () => {
    await mount(async () => json(saved(def)));
    expect(screen.getByLabelText(def.label)).not.toBeVisible();
    fireEvent.click(screen.getAllByRole("button", { name: def.button })[0]);
    expect(await screen.findByRole("dialog", { name: def.button })).toBeInTheDocument();
    expect(screen.getByLabelText(def.label)).toBeVisible();
  });

  it(`retains an uncertain ${def.kind} body/key through product remount and confirms exact replay`, async () => {
    let writes = 0;
    const { fetcher } = await mount(async () => ++writes === 1 ? json({}, 503) : json(saved(def)));
    submit(def);
    await screen.findByRole("button", { name: def.retry });
    expect(screen.getByLabelText(def.label)).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Product"), { target: { value: otherProduct } });
    expect(screen.queryByRole("button", { name: def.retry })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Product"), { target: { value: product } });
    expect(screen.getByLabelText(def.label)).toHaveValue(def.kind === "barcode" ? "000123" : " case ");
    fireEvent.click(await screen.findByRole("button", { name: def.retry }));
    expect(await screen.findAllByText("Saved. The server returned the persisted metadata.")).not.toHaveLength(0);
    expect(screen.getByLabelText(def.label)).toHaveValue("");
    expect(posts(fetcher)).toHaveLength(2);
    expect(posts(fetcher)[0][1]?.body).toBe(JSON.stringify(def.body));
    expect(posts(fetcher)[1][1]?.body).toBe(posts(fetcher)[0][1]?.body);
    expect(key(posts(fetcher)[0][1])).toMatch(/^[0-9a-f-]{36}$/);
    expect(key(posts(fetcher)[1][1])).toBe(key(posts(fetcher)[0][1]));
  });

  it(`serializes pending ${def.kind} across remounts and retains a late success for reconciliation`, async () => {
    let finish!: (response: Response) => void;
    let writes = 0;
    const { fetcher } = await mount(async () => ++writes === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(saved(def)));
    submit(def);
    await waitFor(() => expect(finish).toBeDefined());
    expect(screen.getAllByRole("button", { name: "Add barcode" }).some((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByRole("button", { name: "Add unit" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Product"), { target: { value: otherProduct } });
    fireEvent.change(screen.getByLabelText("Product"), { target: { value: product } });
    fireEvent.click(screen.getByRole("button", { name: def.button }));
    expect(posts(fetcher)).toHaveLength(1);
    await act(async () => { finish(json(saved(def))); });
    expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: def.retry })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: def.retry }));
    expect(await screen.findAllByText("Saved. The server returned the persisted metadata.")).not.toHaveLength(0);
    expect(posts(fetcher)).toHaveLength(2);
    expect(key(posts(fetcher)[1][1])).toBe(key(posts(fetcher)[0][1]));
  });

  it.each([
    {}, { organization_id: otherOrg }, { product_id: otherProduct }, { id: "bad" }, { created_at: "yesterday" },
    def.kind === "barcode" ? { barcode: "000124" } : { conversion_milli: 12001 },
    def.kind === "barcode" ? { barcode: "000123\u0000" } : { name: " case " },
  ])(`rejects malformed or mismatched ${def.kind} confirmation %j`, async (override) => {
    await mount(async () => json(Object.keys(override).length ? { ...saved(def), ...override } : {}));
    submit(def);
    await screen.findByRole("button", { name: def.retry });
    expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
    expect(screen.getByLabelText(def.label)).toBeDisabled();
  });

  it.each([401, 403])(`quarantines ${def.kind} denial until explicit successful access refresh (%s)`, async (status) => {
    let writes = 0;
    const { fetcher } = await mount(async () => ++writes === 1 ? json({ error: { code: "forbidden", message: "Private diagnostic" } }, status) : json(saved(def)));
    submit(def);
    const retry = await screen.findByRole("button", { name: def.retry });
    expect(retry).toBeDisabled();
    expect(screen.queryByText("Private diagnostic")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: def.refresh }));
    await waitFor(() => expect(screen.getByRole("button", { name: def.retry })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: def.retry }));
    expect(await screen.findAllByText("Saved. The server returned the persisted metadata.")).not.toHaveLength(0);
    expect(key(posts(fetcher)[1][1])).toBe(key(posts(fetcher)[0][1]));
  });

  it.each([[409, "conflict"], [422, "validation_error"]] as const)(`permits correction after a first definite ${def.kind} rejection but retains uncertain retry (%s)`, async (status, code) => {
    let writes = 0;
    const { fetcher } = await mount(async () => ++writes === 1 || writes === 3 ? json({ error: { code } }, status) : json({}, 503));
    submit(def);
    await waitFor(() => expect(posts(fetcher)).toHaveLength(1));
    await waitFor(() => expect(screen.getByLabelText(def.label)).toBeEnabled());
    submit(def);
    await waitFor(() => expect(screen.getByRole("button", { name: def.retry })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: def.retry }));
    await waitFor(() => expect(posts(fetcher)).toHaveLength(3));
    expect(screen.getByLabelText(def.label)).toBeDisabled();
    expect(key(posts(fetcher)[1][1])).not.toBe(key(posts(fetcher)[0][1]));
    expect(key(posts(fetcher)[2][1])).toBe(key(posts(fetcher)[1][1]));
  });

  it(`keeps ${def.kind} quarantine after an explicit ambiguous access response and later cache update`, async () => {
    const { client, setMemberships } = await mount(async () => json({ error: { code: "forbidden" } }, 403));
    submit(def);
    const retry = await screen.findByRole("button", { name: def.retry });
    expect(retry).toBeDisabled();
    const duplicate = { items: [{ id: org, role: "organization_admin" }, { id: org, role: "viewer" }] };
    setMemberships(duplicate);
    fireEvent.click(screen.getByRole("button", { name: def.refresh }));
    await waitFor(() => { expect(client.getQueryData(["organizations"])).toEqual(duplicate); expect(client.getQueryState(["organizations"])?.fetchStatus).toBe("idle"); });
    await act(async () => { client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }] }); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Assign category" })).toBeEnabled());
    expect(retry).toBeDisabled();
  });

  it(`checks current unambiguous authority at the ${def.kind} send boundary`, async () => {
    const { client, fetcher } = await mount(async () => json(saved(def)));
    act(() => {
      client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }, { id: org, role: "viewer" }] });
      submit(def);
    });
    await waitFor(() => expect(screen.getAllByRole("button", { name: def.button }).some((button) => (button as HTMLButtonElement).disabled)).toBe(true));
    expect(posts(fetcher)).toHaveLength(0);
  });

  it(`does not confirm late ${def.kind} success after current authority becomes unresolved`, async () => {
    let finish!: (response: Response) => void;
    await mount(async () => new Promise<Response>((resolve) => { finish = resolve; })).then(async ({ client }) => {
      submit(def);
      await waitFor(() => expect(finish).toBeDefined());
      await act(async () => { client.setQueryData(["organizations"], { items: [] }); finish(json(saved(def))); });
      expect(await screen.findByRole("button", { name: def.retry })).toBeDisabled();
      expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
    });
  });

  it(`isolates the uncertain ${def.kind} attempt when changing tenant`, async () => {
    const { fetcher } = await mount(async () => json({}, 503));
    submit(def);
    await screen.findByRole("button", { name: def.retry });
    fireEvent.click(screen.getByRole("button", { name: "Switch tenant" }));
    await screen.findByRole("option", { name: "Apple (APPLE)" });
    fireEvent.change(screen.getByLabelText("Product"), { target: { value: product } });
    expect(await screen.findByLabelText(def.label)).toHaveValue("");
    expect(screen.queryByRole("button", { name: def.retry })).not.toBeInTheDocument();
    expect(posts(fetcher)).toHaveLength(1);
  });
}
