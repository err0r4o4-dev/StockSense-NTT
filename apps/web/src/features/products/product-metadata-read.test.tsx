import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { ProductMetadata } from "./product-metadata";

const org = "00000000-0000-4000-8000-000000000001";
const foreign = "00000000-0000-4000-8000-000000000002";
const product = "10000000-0000-4000-8000-000000000001";
const otherProduct = "10000000-0000-4000-8000-000000000002";
const timestamp = "2026-10-22T08:00:00Z";
const identity = { id: "20000000-0000-4000-8000-000000000001", organization_id: org, product_id: product, created_at: timestamp };
const productRow = { id: product, organization_id: org, created_at: timestamp, name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null };
const definitions = [
  { kind: "barcode", noun: "barcodes", label: "Barcode", add: "Add barcode", retry: "Retry same barcode creation", row: { ...identity, barcode: "000123" }, text: "000123" },
  { kind: "unit", noun: "units", label: "Unit name", add: "Add unit", retry: "Retry same unit creation", row: { ...identity, name: "case", conversion_milli: 12000 }, text: "case: 12,000 thousandths" },
] as const;
type Definition = typeof definitions[number];
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
class Boundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  render() { return this.state.crashed ? <p>Metadata rendering crashed</p> : this.props.children; }
}
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); sessionStorage.clear(); });
async function mount(def: Definition, read: () => Promise<Response> = async () => json({ items: [def.row] }), write: (init: RequestInit) => Promise<Response> = async () => json({}, 503)) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }] });
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (init?.method === "POST") return write(init);
    if (url.pathname.endsWith(`/product-${def.noun}`)) return read();
    if (url.pathname.endsWith("/products")) return json({ items: [productRow] });
    if (url.pathname.endsWith(`/products/${product}`)) return json(productRow);
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<Boundary><QueryClientProvider client={client}><OrganizationContext><ProductMetadata /></OrganizationContext></QueryClientProvider></Boundary>);
  fireEvent.change(await screen.findByLabelText("Product"), { target: { value: product } });
  return { client, fetcher, key: ["product-metadata-" + def.noun, org, product, 0] };
}
function draft(def: Definition) {
  if (!screen.queryByRole("dialog", { name: def.add })?.hasAttribute("open")) fireEvent.click(screen.getByRole("button", { name: def.add }));
  fireEvent.change(screen.getByLabelText(def.label), { target: { value: def.kind === "barcode" ? "000456" : " crate " } });
  if (def.kind === "unit") fireEvent.change(screen.getByLabelText("Conversion (thousandths)"), { target: { value: "00024000" } });
}
const retryRead = (def: Definition) => screen.findByRole("button", { name: `Retry ${def.noun}` });

for (const def of definitions) {
  const invalid = [
    { items: null }, { items: [{ ...def.row, id: "invalid" }] }, { items: [{ ...def.row, organization_id: foreign }] },
    { items: [{ ...def.row, product_id: otherProduct }] }, { items: [def.row, def.row] },
    { items: [{ ...def.row, ...(def.kind === "barcode" ? { barcode: "bad\u0000code" } : { name: "" }) }] },
    { items: [{ ...def.row, ...(def.kind === "barcode" ? { barcode: "white space" } : { conversion_milli: 0.5 }) }] },
    { items: Array.from({ length: 22 }, (_, i) => ({ ...def.row, id: `20000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}` })) },
  ];
  it.each(invalid)(`rejects unsafe ${def.noun} HTTP pages and recovers explicitly (%j)`, async (payload) => {
    let broken = true;
    await mount(def, async () => json(broken ? payload : { items: [def.row] }));
    const retry = await retryRead(def);
    expect(screen.queryByText("Metadata rendering crashed")).not.toBeInTheDocument();
    expect(screen.queryByText(def.text)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(def.label)).not.toBeInTheDocument();
    broken = false; fireEvent.click(retry);
    await screen.findByText(def.text);
    expect(await screen.findByLabelText(def.label)).toBeEnabled();
  });

  it.each([{ items: null }, { items: [{ ...def.row, product_id: otherProduct }] }])(`validates shared ${def.noun} cache and preserves hidden draft (%j)`, async (payload) => {
    const { client, key } = await mount(def);
    await screen.findByText(def.text); draft(def);
    await act(async () => { client.setQueryData(key, payload); });
    await retryRead(def);
    expect(screen.queryByText("Metadata rendering crashed")).not.toBeInTheDocument();
    expect(screen.queryByText(def.text)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(def.label)).not.toBeInTheDocument();
    fireEvent.click(await retryRead(def));
    expect(await screen.findByLabelText(def.label)).toHaveValue(def.kind === "barcode" ? "000456" : " crate ");
    if (def.kind === "unit") expect(screen.getByLabelText("Conversion (thousandths)")).toHaveValue("00024000");
  });

  it.each([false, true])(`conceals ${def.noun} during actual pending/paused reads and restores the draft (%s)`, async (offline) => {
    let held = false;
    let finish!: (response: Response) => void;
    const { client, key } = await mount(def, async () => held ? new Promise<Response>((resolve) => { finish = resolve; }) : json({ items: [def.row] }));
    await screen.findByText(def.text); draft(def); held = true;
    if (offline) onlineManager.setOnline(false);
    let pending!: Promise<void>;
    act(() => { pending = client.invalidateQueries({ queryKey: key, exact: true }); });
    await waitFor(() => expect(client.getQueryState(key)?.fetchStatus).toBe(offline ? "paused" : "fetching"));
    await screen.findByText(`Loading ${def.noun}…`);
    expect(screen.queryByLabelText(def.label)).not.toBeInTheDocument();
    expect(screen.queryByText(def.text)).not.toBeInTheDocument();
    if (offline) act(() => { onlineManager.setOnline(true); });
    await waitFor(() => expect(finish).toBeDefined());
    await act(async () => { finish(json({ items: [def.row] })); await pending; });
    expect(await screen.findByLabelText(def.label)).toHaveValue(def.kind === "barcode" ? "000456" : " crate ");
  });

  it.each([401, 403])(`keeps ${def.noun} read denial across cache updates and failed explicit recovery (%s)`, async (status) => {
    let mode: "ok" | "denied" | "invalid" = "ok";
    const { client, key } = await mount(def, async () => mode === "denied" ? json({ error: { code: "forbidden", message: "Private diagnostic" } }, status) : json(mode === "ok" ? { items: [def.row] } : { items: null }));
    await screen.findByText(def.text); draft(def); mode = "denied";
    await act(async () => { await client.invalidateQueries({ queryKey: key, exact: true }); });
    await retryRead(def);
    await act(async () => { client.setQueryData(key, { items: [def.row] }); });
    expect(screen.queryByText(def.text)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(def.label)).not.toBeInTheDocument();
    expect(screen.queryByText("Private diagnostic")).not.toBeInTheDocument();
    mode = "invalid"; fireEvent.click(await retryRead(def));
    await waitFor(() => expect(screen.queryByText(`Loading ${def.noun}…`)).not.toBeInTheDocument());
    await act(async () => { client.setQueryData(key, { items: [def.row] }); });
    expect(screen.queryByLabelText(def.label)).not.toBeInTheDocument();
    mode = "ok"; fireEvent.click(await retryRead(def));
    expect(await screen.findByLabelText(def.label)).toHaveValue(def.kind === "barcode" ? "000456" : " crate ");
  });

  it(`blocks a batched ${def.kind} submission after the raw cache becomes unreadable`, async () => {
    const { client, key, fetcher } = await mount(def);
    await screen.findByText(def.text); draft(def);
    const form = screen.getByRole("form", { name: def.add });
    act(() => { client.setQueryData(key, { items: null }); fireEvent.submit(form); });
    await retryRead(def);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });

  it(`keeps ${def.noun} quarantined through an offline explicit retry until resumed fresh success`, async () => {
    let denied = false; let held = false; let finish!: (response: Response) => void;
    const { client, key } = await mount(def, async () => denied ? json({ error: { code: "forbidden" } }, 403) : held ? new Promise<Response>((resolve) => { finish = resolve; }) : json({ items: [def.row] }));
    await screen.findByText(def.text); draft(def); denied = true;
    await act(async () => { await client.invalidateQueries({ queryKey: key, exact: true }); });
    await retryRead(def); denied = false; held = true;
    onlineManager.setOnline(false);
    fireEvent.click(await retryRead(def));
    await waitFor(() => expect(client.getQueryState(key)?.fetchStatus).toBe("paused"));
    await screen.findByText(`Loading ${def.noun}…`);
    expect(screen.queryByLabelText(def.label)).not.toBeInTheDocument();
    act(() => { onlineManager.setOnline(true); });
    await waitFor(() => expect(finish).toBeDefined());
    expect(screen.queryByLabelText(def.label)).not.toBeInTheDocument();
    await act(async () => { finish(json({ items: [def.row] })); });
    expect(await screen.findByLabelText(def.label)).toHaveValue(def.kind === "barcode" ? "000456" : " crate ");
  });

  it(`retains the original ${def.kind} attempt when a successful write arrives during a denied read`, async () => {
    let denied = false; let count = 0; let finish!: (response: Response) => void;
    const saved = { ...identity, ...(def.kind === "barcode" ? { barcode: "000456" } : { name: "crate", conversion_milli: 24000 }) };
    const { client, key, fetcher } = await mount(def, async () => denied ? json({ error: { code: "forbidden" } }, 403) : json({ items: [def.row] }), async () => ++count === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(saved));
    await screen.findByText(def.text); draft(def);
    fireEvent.click(screen.getByRole("button", { name: def.add }));
    await waitFor(() => expect(finish).toBeDefined()); denied = true;
    await act(async () => { await client.invalidateQueries({ queryKey: key, exact: true }); });
    await retryRead(def);
    await act(async () => { finish(json(saved)); });
    expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
    denied = false; fireEvent.click(await retryRead(def));
    expect(await screen.findByLabelText(def.label)).toHaveValue(def.kind === "barcode" ? "000456" : " crate ");
    fireEvent.click(await screen.findByRole("button", { name: def.retry }));
    await screen.findAllByText("Saved. The server returned the persisted metadata.");
    const writes = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(writes).toHaveLength(2);
    expect(writes[1][1]?.body).toBe(writes[0][1]?.body);
    expect(new Headers(writes[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(writes[0][1]?.headers).get("Idempotency-Key"));
  });
}
