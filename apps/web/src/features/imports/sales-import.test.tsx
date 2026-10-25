import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { SalesImport } from "./sales-import";

const organization = "00000000-0000-4000-8000-000000000001";
const branch = "00000000-0000-4000-8000-000000000002";
const product = "00000000-0000-4000-8000-000000000003";
const job = "00000000-0000-4000-8000-000000000004";
const csv = `source_id,product_id,date,quantity_milli\n00001,${product},2026-01-01,0`;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function SwitchTenant({ target = "00000000-0000-4000-8000-000000000006" }: { target?: string }) {
  const { setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId(target)}>Switch tenant</button>;
}

function mount(role = "inventory_operator", failure?: number, pending?: Promise<Response>, referenceResponse?: (tenant?: string) => Promise<Response>, nextOrganization = "00000000-0000-4000-8000-000000000006") {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role }, { id: nextOrganization, role }] });
  const identity = { subject: "import-test-owner", memberships: [organization, nextOrganization].filter((id) => /^[0-9a-f-]{36}$/i.test(id)).map((id) => ({ organization_id: id, role, branch_ids: [] })) };
  client.setQueryData(["me"], identity);
  let history: unknown[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      if (pending) return pending;
      return new Response(JSON.stringify(failure ? { error: { code: "conflict", message: "Source row already exists with different data." } } : { id: job, inserted: 1, duplicates: 0 }), { status: failure ?? 200 });
    }
    if (/\/(products|product-barcodes)\?/.test(String(input))) return referenceResponse ? referenceResponse((init?.headers as Headers).get("X-Organization-ID") ?? undefined) : new Response(JSON.stringify({ items: [] }));
    if (String(input).endsWith("/imports")) return new Response(JSON.stringify({ items: history }));
    if (String(input).endsWith("/me")) return new Response(JSON.stringify(identity));
    return new Response(JSON.stringify({ items: String(input).includes("/branches") ? [{ id: branch, name: "Central" }] : [{ id: organization, role }, { id: nextOrganization, role }] }));
  });
  vi.stubGlobal("fetch", fetch);
  render(<QueryClientProvider client={client}><OrganizationContext><SwitchTenant target={nextOrganization} /><SalesImport /></OrganizationContext></QueryClientProvider>);
  const launcher = screen.queryByRole("button", { name: "Import sales data" });
  if (launcher) fireEvent.click(launcher);
  return { client, fetch, setHistory: (items: unknown[]) => { history = items; } };
}

async function upload(text = csv, name = "sales.csv", reading?: Promise<string>) {
  const file = new File([text], name, { type: "text/csv" });
  Object.defineProperty(file, "text", { value: () => reading ?? Promise.resolve(text) });
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(await (reading ?? Promise.resolve(text))).buffer });
  await userEvent.upload(screen.getByLabelText("Sales CSV file"), file, { applyAccept: false });
}

it("rejects malformed UTF-8 before mapping instead of replacing an exact source identifier", async () => {
  const { fetch } = mount();
  await review();
  const prefix = new TextEncoder().encode("source_id,product_id,date,quantity_milli\n000");
  const suffix = new TextEncoder().encode(`,${product},2026-01-01,0`);
  const bytes = new Uint8Array([...prefix, 0xff, ...suffix]);
  const file = new File([bytes], "broken.csv", { type: "text/csv" });
  Object.defineProperty(file, "text", { value: async () => new TextDecoder().decode(bytes) });
  Object.defineProperty(file, "arrayBuffer", { value: async () => bytes.buffer });
  await userEvent.upload(screen.getByLabelText("Sales CSV file"), file);
  expect(await screen.findByRole("alert")).toHaveTextContent(/valid UTF-8/);
  expect(screen.queryByRole("button", { name: "Review sales rows" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  await upload();
  await userEvent.click(await screen.findByRole("button", { name: "Review sales rows" }));
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent("00001");
});

it("shows a clear file-picker state before and after selecting a sales file", async () => {
  mount();
  expect(screen.getByText("No file selected")).toBeVisible();
  await upload();
  expect(await screen.findByText(/CSV · 1 row ready for review/)).toBeVisible();
});

async function review(text = csv) {
  await screen.findByRole("option", { name: "Central" });
  await userEvent.selectOptions(await screen.findByLabelText("Import branch"), branch);
  await userEvent.type(screen.getByLabelText("Import source label"), "January export");
  await upload(text);
  await userEvent.click(await screen.findByRole("button", { name: "Review sales rows" }));
}

it.each([
  { header: "quantity", amount: "1.001", unit: "product", expected: 1001, display: "1.001" },
  { header: "quantity_milli", amount: "1250", unit: "milli", expected: 1250, display: "1.25" },
])("reviews $header as product units and posts the exact quantity once", async ({ header, amount, unit, expected, display }) => {
  const { fetch } = mount();
  await review(`source_id,product_id,date,${header}\n00001,${product},2026-01-01,${amount}`);
  expect(screen.getByLabelText("Quantity values in file")).toHaveValue(unit);
  const table = screen.getByRole("table", { name: "Reviewed sales rows" });
  expect(within(table).getByRole("columnheader", { name: "Quantity (product units)" })).toBeVisible();
  expect(within(table).getByRole("cell", { name: display })).toBeVisible();
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  await userEvent.click(screen.getByRole("button", { name: "Import reviewed rows" }));
  await screen.findByText(/duplicates. Inventory balances were not changed/);
  const request = fetch.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(JSON.parse(String(request[1]?.body)).rows[0].quantity_milli).toBe(expected);
});

it("invalidates a review when the file quantity unit changes and requires another review", async () => {
  const { fetch } = mount();
  await review(`source_id,product_id,date,quantity\n00001,${product},2026-01-01,1`);
  await userEvent.selectOptions(screen.getByLabelText("Quantity values in file"), "milli");
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Review sales rows" }));
  expect(within(screen.getByRole("table", { name: "Reviewed sales rows" })).getByRole("cell", { name: "0.001" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Import reviewed rows" }));
  await screen.findByText(/duplicates. Inventory balances were not changed/);
  expect(JSON.parse(String(fetch.mock.calls.find(([, init]) => init?.method === "POST")?.[1]?.body)).rows[0].quantity_milli).toBe(1);
});

it("updates the quantity interpretation for the selected column and a replacement file", async () => {
  mount();
  await review(`source_id,product_id,date,quantity,quantity_milli\n00001,${product},2026-01-01,1.25,1250`);
  expect(screen.getByLabelText("Quantity values in file")).toHaveValue("product");
  await userEvent.selectOptions(screen.getByLabelText("Quantity column"), "4");
  expect(screen.getByLabelText("Quantity values in file")).toHaveValue("milli");
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Review sales rows" }));
  expect(within(screen.getByRole("table", { name: "Reviewed sales rows" })).getByRole("cell", { name: "1.25" })).toBeVisible();
  await upload(`source_id,product_id,date,quantity\n00001,${product},2026-01-01,1.001`);
  expect(screen.getByLabelText("Quantity values in file")).toHaveValue("product");
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
});

it("moves focus to the review result for a 4000-row SKU file without submitting it", async () => {
  const { fetch } = mount("inventory_operator", undefined, undefined, async () => new Response(JSON.stringify({ items: [
    { id: product, organization_id: organization, sku: "105574" },
    { id: "00000000-0000-4000-8000-000000000007", organization_id: organization, sku: "105575" },
    { id: "00000000-0000-4000-8000-000000000008", organization_id: organization, sku: "105857" },
  ] })));
  await userEvent.selectOptions(screen.getByLabelText("Product reference type"), "sku");
  await screen.findByText(/3 saved product references loaded/);
  const skus = ["105574", "105575", "105857"];
  const rows = Array.from({ length: 4000 }, (_, index) => `sale-${index},${skus[index % 3]},2013-01-02,8000`);
  await review(`source_id,sku,date,quantity_milli\n${rows.join("\n")}`);
  const heading = screen.getByRole("heading", { name: "Confirm 4000 reviewed rows" });
  expect(heading).toHaveFocus();
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent("105574");
  expect(screen.getByRole("button", { name: "Import reviewed rows" })).toBeEnabled();
  expect(fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});

it("moves focus to validation feedback when the import source label is missing", async () => {
  const { fetch } = mount();
  await screen.findByRole("option", { name: "Central" });
  await userEvent.selectOptions(screen.getByLabelText("Import branch"), branch);
  await upload();
  await userEvent.click(screen.getByRole("button", { name: "Review sales rows" }));
  expect(screen.getByText("Enter an import source label of 1–200 characters.", { selector: "li" })).toBeVisible();
  expect(screen.getByLabelText("Import source label")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByLabelText("Import source label")).toHaveAttribute("aria-describedby");
  expect(screen.getByRole("heading", { name: "Resolve data quality issues before importing" })).toHaveFocus();
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
  expect(fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});

it("requires review before posting exact rows and shows the server reconciliation result", async () => {
  const { fetch, setHistory } = mount();
  await review();
  expect(await screen.findByText(/No saved sales imports/)).toBeVisible();
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent("00001");
  setHistory([{ id: product, organization_id: organization, source: "January export", row_count: 1, submitted_count: 1, duplicate_count: 0, status: "committed", actor: "saved-actor", created_at: "2026-10-20T15:00:00Z", completed_at: "2026-10-20T15:00:01Z" }]);
  await userEvent.click(screen.getByRole("button", { name: "Import reviewed rows" }));
  expect(await screen.findByRole("status")).toHaveTextContent("1 inserted, 0 duplicates");
  const request = fetch.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(request[0]).toBe("/api/v1/sales/import");
  expect(JSON.parse(request[1]!.body as string)).toEqual({ source: "January export", rows: [{ source_id: "00001", branch_id: branch, product_id: product, date: "2026-01-01", quantity_milli: 0 }] });
  expect((request[1]!.headers as Headers).get("X-Organization-ID")).toBe(organization);
  expect(await screen.findByRole("table", { name: "Saved sales import history" })).toHaveTextContent("January export");
  expect(screen.getByRole("table", { name: "Saved sales import history" })).toHaveTextContent("saved-actor");
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
});

it.each(["sku", "barcode"])("resolves exact saved %s references and posts only UUIDs after confirmation", async (kind) => {
  const reference = kind === "sku" ? "SKU-00001" : "0000123";
  const saved = kind === "sku" ? { id: product, sku: reference } : { product_id: product, barcode: reference };
  const { fetch } = mount("inventory_operator", undefined, undefined, async () => new Response(JSON.stringify({ items: [{ ...saved, organization_id: organization }] })));
  await userEvent.selectOptions(screen.getByLabelText("Product reference type"), kind);
  await review(`source_id,${kind},date,quantity_milli\n00001,${reference},2026-01-01,0`);
  expect(await screen.findByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent(product);
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent(reference);
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  await userEvent.click(screen.getByRole("button", { name: "Import reviewed rows" }));
  expect(await screen.findByRole("status")).toHaveTextContent("1 inserted");
  const request = fetch.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(JSON.parse(request[1]!.body as string).rows[0].product_id).toBe(product);
});

it("fails closed on unresolved saved references and removes review when reference mode changes", async () => {
  mount("inventory_operator", undefined, undefined, async () => new Response(JSON.stringify({ items: [{ id: product, sku: "SKU", organization_id: organization }] })));
  await userEvent.selectOptions(screen.getByLabelText("Product reference type"), "sku");
  await review("source_id,sku,date,quantity_milli\n00001,missing,2026-01-01,0");
  expect(await screen.findByRole("alert")).toHaveTextContent("not found");
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
  await upload("source_id,sku,date,quantity_milli\n00001,SKU,2026-01-01,0");
  await userEvent.click(screen.getByRole("button", { name: "Review sales rows" }));
  expect(screen.getByRole("button", { name: "Import reviewed rows" })).toBeEnabled();
  await userEvent.selectOptions(screen.getByLabelText("Product reference type"), "uuid");
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
});

it("shows retryable reference-loading errors without allowing partial review", async () => {
  const references = vi.fn(async () => new Response(JSON.stringify({ error: { code: "unavailable", message: "Catalog lookup unavailable" } }), { status: 503 }));
  mount("inventory_operator", undefined, undefined, references);
  await userEvent.selectOptions(screen.getByLabelText("Product reference type"), "sku");
  expect(await screen.findByRole("alert")).toHaveTextContent("The request could not be completed.");
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
  references.mockImplementation(async () => new Response(JSON.stringify({ items: [] })));
  await userEvent.click(screen.getByRole("button", { name: "Retry product references" }));
  expect(await screen.findByText(/0 saved product references loaded/)).toBeVisible();
});

it("uses the current reference mode when a pending file read completes", async () => {
  mount("inventory_operator", undefined, undefined, async () => new Response(JSON.stringify({ items: [{ id: product, sku: "SKU", organization_id: organization }] })));
  await screen.findByRole("option", { name: "Central" });
  await userEvent.selectOptions(screen.getByLabelText("Import branch"), branch);
  await userEvent.type(screen.getByLabelText("Import source label"), "January export");
  let complete!: (text: string) => void;
  const pending = new Promise<string>((resolve) => { complete = resolve; });
  const text = `source_id,product_id,sku,date,quantity_milli\n00001,${product},SKU,2026-01-01,0`;
  await upload(text, "sales.csv", pending);
  await userEvent.selectOptions(screen.getByLabelText("Product reference type"), "sku");
  await act(async () => { complete(text); });
  await userEvent.click(await screen.findByRole("button", { name: "Review sales rows" }));
  expect(await screen.findByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent(product);
});

it("discards the old catalog and review when tenant changes during reference loading", async () => {
  let complete!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => { complete = resolve; });
  mount("inventory_operator", undefined, undefined, () => pending);
  await userEvent.selectOptions(screen.getByLabelText("Product reference type"), "sku");
  expect(screen.getByRole("status")).toHaveTextContent("Loading saved product references");
  await upload("source_id,sku,date,quantity_milli\n00001,SKU,2026-01-01,0");
  expect(screen.getByRole("button", { name: "Review sales rows" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Switch tenant" }));
  const reopen = screen.queryByRole("button", { name: "Import sales data" });
  if (reopen) await userEvent.click(reopen);
  await act(async () => { complete(new Response(JSON.stringify({ items: [{ id: product, sku: "SKU", organization_id: organization }] }))); });
  expect(screen.getByLabelText("Product reference type")).toHaveValue("uuid");
  expect(screen.queryByText(/saved product references loaded/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
});

it("requires a new review after refreshing saved reference identities", async () => {
  const replacement = "00000000-0000-4000-8000-000000000004";
  let current = product;
  mount("inventory_operator", undefined, undefined, async () => new Response(JSON.stringify({ items: [{ id: current, sku: "SKU", organization_id: organization }] })));
  await userEvent.selectOptions(screen.getByLabelText("Product reference type"), "sku");
  await review("source_id,sku,date,quantity_milli\n00001,SKU,2026-01-01,0");
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent(product);
  current = replacement;
  await userEvent.click(screen.getByRole("button", { name: "Refresh product references" }));
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
  await screen.findByText(/1 saved product references loaded/);
  await userEvent.click(screen.getByRole("button", { name: "Review sales rows" }));
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent(replacement);
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).not.toHaveTextContent(product);
});

it("does not publish a late first-tenant lookup into a second valid tenant lookup", async () => {
  const secondTenant = "00000000-0000-4000-8000-000000000005";
  const secondProduct = "00000000-0000-4000-8000-000000000006";
  let completeFirst!: (response: Response) => void;
  let completeSecond!: (response: Response) => void;
  const first = new Promise<Response>((resolve) => { completeFirst = resolve; });
  const second = new Promise<Response>((resolve) => { completeSecond = resolve; });
  mount("inventory_operator", undefined, undefined, (tenant) => tenant === organization ? first : second, secondTenant);
  await userEvent.selectOptions(screen.getByLabelText("Product reference type"), "sku");
  await userEvent.click(screen.getByRole("button", { name: "Switch tenant" }));
  const reopen = screen.queryByRole("button", { name: "Import sales data" });
  if (reopen) await userEvent.click(reopen);
  await userEvent.selectOptions(screen.getByLabelText("Product reference type"), "sku");
  await act(async () => { completeFirst(new Response(JSON.stringify({ items: [{ id: product, sku: "SKU", organization_id: organization }] }))); });
  expect(screen.getByRole("status")).toHaveTextContent("Loading saved product references");
  expect(screen.queryByText(/saved product references loaded/)).not.toBeInTheDocument();
  await act(async () => { completeSecond(new Response(JSON.stringify({ items: [{ id: secondProduct, sku: "SKU", organization_id: secondTenant }] }))); });
  await review("source_id,sku,date,quantity_milli\n00001,SKU,2026-01-01,0");
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent(secondProduct);
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).not.toHaveTextContent(product);
});

it("supports explicit column mapping and invalidates review when inputs change", async () => {
  mount();
  await review(`receipt,item,day,sold\n001,${product},2026-01-01,1000`);
  expect(await screen.findByRole("alert")).toHaveTextContent("Map each required field");
  for (const [label, value] of [["Source row ID column", "0"], ["Product UUID column", "1"], ["Sale date column", "2"], ["Quantity column", "3"]]) await userEvent.selectOptions(screen.getByLabelText(label), value);
  await userEvent.click(screen.getByRole("button", { name: "Review sales rows" }));
  expect(screen.getByRole("button", { name: "Import reviewed rows" })).toBeEnabled();
  await userEvent.type(screen.getByLabelText("Import source label"), " changed");
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
});

it("blocks invalid quantities without turning blanks into zero", async () => {
  const { fetch } = mount();
  await review(csv.replace(/,0$/, ","));
  expect(await screen.findByRole("alert")).toHaveTextContent("Row 2");
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
  expect(fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});

it.each(["viewer", "purchasing_manager"])("does not expose import controls to %s", async (role) => {
  mount(role);
  expect(await screen.findByText(/Stock permission is required/)).toBeVisible();
  expect(screen.queryByLabelText("Sales CSV file")).not.toBeInTheDocument();
});

it("retains reviewed rows on server failure and rechecks revoked permission", async () => {
  const { client } = mount("inventory_operator", 403);
  await review();
  await userEvent.click(screen.getByRole("button", { name: "Import reviewed rows" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This record has changed. Refresh its saved state before trying again.");
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toBeVisible();
  await act(async () => { client.setQueryData(["organizations"], { items: [{ id: organization, role: "viewer" }] }); });
  await waitFor(() => expect(screen.queryByLabelText("Sales CSV file")).not.toBeInTheDocument());
});

it("clears private file content and pending file reads when the tenant changes", async () => {
  mount();
  let finish!: (text: string) => void;
  const reading = new Promise<string>((resolve) => { finish = resolve; });
  await upload(csv, "private.csv", reading);
  await userEvent.click(screen.getByRole("button", { name: "Switch tenant" }));
  const reopen = screen.queryByRole("button", { name: "Import sales data" });
  if (reopen) await userEvent.click(reopen);
  await act(async () => finish(csv));
  expect(screen.queryByText("private.csv")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Source row ID column")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Import source label")).toHaveValue("");
});

it("does not let an older file read replace a newer selected file", async () => {
  mount();
  let finish!: (text: string) => void;
  const reading = new Promise<string>((resolve) => { finish = resolve; });
  await upload(csv, "old.csv", reading);
  await upload(csv.replace("00001", "new-source"), "new.csv");
  await act(async () => finish(csv));
  expect(await screen.findByText(/new.csv/)).toBeVisible();
  await userEvent.selectOptions(await screen.findByLabelText("Import branch"), branch);
  await userEvent.type(screen.getByLabelText("Import source label"), "New export");
  await userEvent.click(screen.getByRole("button", { name: "Review sales rows" }));
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent("new-source");
});

it("prevents repeated submission while the server is reconciling", async () => {
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => { finish = resolve; });
  const { fetch } = mount("inventory_operator", undefined, pending);
  await review();
  await userEvent.click(screen.getByRole("button", { name: "Import reviewed rows" }));
  expect(screen.getByRole("button", { name: "Importing…" })).toBeDisabled();
  expect(screen.getByLabelText("Import source label")).toBeDisabled();
  await act(async () => finish(new Response(JSON.stringify({ id: job, inserted: 0, duplicates: 1 }))));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("0 inserted, 1 duplicates"));
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
});

it("rejects macro-enabled Excel files explicitly instead of pretending to import them", async () => {
  mount();
  await upload("binary", "sales.xlsm");
  expect(await screen.findByRole("alert")).toHaveTextContent("Macro-enabled Excel files are not supported");
});

it("allows inspecting mapped rows beyond the first preview page before importing", async () => {
  mount();
  const rows = Array.from({ length: 21 }, (_, index) => `source-${index + 1},${product},2026-01-01,${index}`);
  await review(`source_id,product_id,date,quantity_milli\n${rows.join("\n")}`);
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).not.toHaveTextContent("source-21");
  await userEvent.click(screen.getByRole("button", { name: "Next review rows" }));
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent("source-21");
  expect(screen.getByRole("button", { name: "Next review rows" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Previous review rows" }));
  expect(screen.getByRole("table", { name: "Reviewed sales rows" })).toHaveTextContent("source-1");
});

it("rejects valid CSV whose escaped JSON exceeds the API transport limit", async () => {
  const { fetch } = mount();
  const rows = Array.from({ length: 6000 }, (_, index) => `"${index}${"\n".repeat(100)}",${product},2026-01-01,0`);
  const input = `source_id,product_id,date,quantity_milli\n${rows.join("\n")}`;
  expect(new TextEncoder().encode(input).length).toBeLessThan(1_048_576);
  await review(input);
  expect(await screen.findByRole("alert")).toHaveTextContent("2 MiB API request limit");
  expect(screen.queryByRole("button", { name: "Import reviewed rows" })).not.toBeInTheDocument();
  expect(fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});
