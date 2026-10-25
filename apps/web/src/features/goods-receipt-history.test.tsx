import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { GoodsReceiptsHistory } from "./workflows";

const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const product = "10000000-0000-4000-8000-000000000001";
const saved = { id: "20000000-0000-4000-8000-000000000001", organization_id: organization, document_id: "30000000-0000-4000-8000-000000000001", document_type: "purchase", actor: "saved-receipt-actor", created_at: "2026-10-20T15:00:00Z", items: [{ product_id: product, accepted_milli: 1250, rejected_milli: 500, rejection_reason: "Saved damaged packaging" }] };
const response = (items: unknown[], next_offset: number | null = null) => new Response(JSON.stringify({ items, next_offset }));
const page = () => Array.from({ length: 20 }, (_, index) => ({ ...saved, id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}` }));
function TenantSwitch() {
  const { setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId(otherOrganization)}>Switch receipt tenant</button>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount(receipts: (url: string, options?: RequestInit) => Promise<Response>, documentType?: "purchase" | "transfer") {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const fetcher = vi.fn<typeof fetch>((input, options) => receipts(String(input), options));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><TenantSwitch /><GoodsReceiptsHistory documentType={documentType} /></OrganizationContext></QueryClientProvider>);
  return { client, fetcher };
}

it("requests a bounded tenant page and presents full saved identities and exact line values", async () => {
  const { fetcher } = mount(async () => response([saved]));
  const summary = await screen.findByText(/Receipt · Purchase/, { selector: "summary" });
  expect(summary).not.toHaveTextContent(saved.id);
  await userEvent.click(summary);
  const table = screen.getByRole("table", { name: /Saved receipt lines · Purchase/ });
  expect(table).not.toHaveTextContent(product);
  expect(within(table).getByRole("cell", { name: "1.25 product units" })).toBeVisible();
  expect(within(table).getByRole("cell", { name: "0.5 product units" })).toBeVisible();
  expect(table).toHaveTextContent("Saved damaged packaging");
  await userEvent.click(within(table).getByRole("button", { name: "View details" }));
  expect(screen.getByRole("dialog", { name: "Receipt line details" })).toHaveTextContent(product);
  expect(screen.getByText(saved.document_id)).toBeVisible();
  expect(screen.getByText(saved.actor)).toBeVisible();
  expect(screen.getAllByText(/Oct 20, 2026/).length).toBeGreaterThan(0);
  await userEvent.click(screen.getByText("About receipt history"));
  expect(screen.getByText(/New receipts can change the page order/)).toBeVisible();
  expect(fetcher.mock.calls[0][0]).toBe("/api/v1/receipts?limit=20&offset=0");
  expect(new Headers(fetcher.mock.calls[0][1]?.headers).get("X-Organization-ID")).toBe(organization);
});

it("uses server next_offset, returns to newer pages and refreshes the first page", async () => {
  const { fetcher } = mount(async (url) => url.endsWith("offset=20") ? response([{ ...saved, actor: "older-receipt-actor" }]) : response(page(), 20));
  await screen.findByText(/Receipts 1–20/);
  await userEvent.click(screen.getByRole("button", { name: "Older receipts" }));
  await screen.findByText(/Receipts 21–21/);
  expect(screen.getByRole("button", { name: "Older receipts" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Newer receipts" }));
  await screen.findByText(/Receipts 1–20/);
  await userEvent.click(screen.getByRole("button", { name: "Older receipts" }));
  await screen.findByText(/Receipts 21–21/);
  await userEvent.click(screen.getByRole("button", { name: "Refresh latest receipts" }));
  await screen.findByText(/Receipts 1–20/);
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("offset=0"))).toHaveLength(2);
});

it.each([
  ["foreign receipt tenant", { ...saved, organization_id: otherOrganization }],
  ["unknown document type", { ...saved, document_type: "sale" }],
  ["bad timestamp", { ...saved, created_at: "yesterday" }],
  ["missing accepted quantity", { ...saved, items: [{ product_id: product, quantity_milli: 1250, rejected_milli: 0 }] }],
  ["fractional quantity", { ...saved, items: [{ ...saved.items[0], accepted_milli: 0.5 }] }],
  ["negative quantity", { ...saved, items: [{ ...saved.items[0], rejected_milli: -1 }] }],
  ["over-limit quantity", { ...saved, items: [{ ...saved.items[0], accepted_milli: 1_000_000_000_001 }] }],
  ["foreign line tenant", { ...saved, items: [{ ...saved.items[0], organization_id: otherOrganization }] }],
  ["wrong line receipt", { ...saved, items: [{ ...saved.items[0], goods_receipt_id: saved.document_id }] }],
  ["missing rejection reason", { ...saved, items: [{ ...saved.items[0], rejection_reason: null }] }],
  ["zero total", { ...saved, items: [{ ...saved.items[0], accepted_milli: 0, rejected_milli: 0 }] }],
  ["duplicate saved line IDs", { ...saved, items: [{ ...saved.items[0], id: product }, { ...saved.items[0], id: product }] }],
  ["invalid optional line timestamp", { ...saved, items: [{ ...saved.items[0], created_at: "yesterday" }] }],
] as const)("rejects the entire %s snapshot without fabricating saved data", async (_name, receipt) => {
  mount(async () => response([receipt]));
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load saved receipts");
  expect(screen.queryByText(`Receipt ${saved.id}`)).not.toBeInTheDocument();
});

it.each([
  ["duplicate receipt IDs", { items: [saved, saved], next_offset: null }],
  ["oversized page", { items: [...page(), saved], next_offset: null }],
  ["missing pagination", { items: [saved] }],
  ["short nonterminal page", { items: [saved], next_offset: 20 }],
  ["invalid next offset", { items: page(), next_offset: 40 }],
  ["fractional next offset", { items: page(), next_offset: 20.5 }],
  ["negative next offset", { items: page(), next_offset: -20 }],
] as const)("rejects %s", async (_name, body) => {
  mount(async () => new Response(JSON.stringify(body)));
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load saved receipts");
});

it("shows historical empty lines honestly and preserves zero accepted / boundary rejected amounts", async () => {
  mount(async () => response([{ ...saved, items: [] }, { ...saved, id: saved.document_id, items: [{ ...saved.items[0], accepted_milli: 0, rejected_milli: 1_000_000_000_000 }] }]));
  await userEvent.click((await screen.findAllByText(/Receipt · Purchase/, { selector: "summary" }))[0]);
  expect(screen.getByText("No saved receipt lines were returned.")).toBeVisible();
  await userEvent.click(screen.getAllByText(/Receipt · Purchase/, { selector: "summary" })[1]);
  const table = screen.getAllByRole("table", { name: /Saved receipt lines · Purchase/ })[0];
  expect(within(table).getByRole("cell", { name: "0 product units" })).toBeVisible();
  expect(within(table).getByRole("cell", { name: "1,000,000,000 product units" })).toBeVisible();
});

it("conceals cached data during refetch and after branch denial; retry recovers", async () => {
  let respond = async () => response([saved]);
  mount(async () => respond());
  await screen.findByText(/Receipt · Purchase/, { selector: "summary" });
  let resolve!: (value: Response) => void;
  respond = () => new Promise<Response>((done) => { resolve = done; });
  await userEvent.click(screen.getByRole("button", { name: "Refresh latest receipts" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Loading saved receipts");
  expect(screen.queryByText(/Receipt · Purchase/, { selector: "summary" })).not.toBeInTheDocument();
  await act(async () => resolve(new Response(JSON.stringify({ error: { message: "Private diagnostic" } }), { status: 403 })));
  expect(await screen.findByRole("alert")).toHaveTextContent("not permitted for your current membership");
  expect(screen.getByRole("alert")).not.toHaveTextContent("Private diagnostic");
  respond = async () => response([]);
  await userEvent.click(screen.getByRole("button", { name: "Retry receipts" }));
  expect(await screen.findByText("No saved receipts on this page.")).toBeVisible();
});

it("resets pagination and aborts the previous request when switching tenants", async () => {
  let oldSignal: AbortSignal | null | undefined;
  const { fetcher } = mount(async (url, options) => {
    if (new Headers(options?.headers).get("X-Organization-ID") === otherOrganization) return response([]);
    if (url.endsWith("offset=20")) { oldSignal = options?.signal; return new Promise<Response>(() => {}); }
    return response(page(), 20);
  });
  await screen.findByText(/Receipts 1–20/);
  await userEvent.click(screen.getByRole("button", { name: "Older receipts" }));
  await screen.findByRole("status");
  await userEvent.click(screen.getByRole("button", { name: "Switch receipt tenant" }));
  await screen.findByText("No saved receipts on this page.");
  expect(oldSignal?.aborted).toBe(true);
  const last = fetcher.mock.calls.at(-1)!;
  expect(last[0]).toBe("/api/v1/receipts?limit=20&offset=0");
  expect(new Headers(last[1]?.headers).get("X-Organization-ID")).toBe(otherOrganization);
  expect(screen.getByRole("button", { name: "Newer receipts" })).toBeDisabled();
});


it("filters purchase receipts on the server and does not reuse transfer cache", async () => {
  const { fetcher } = mount(async () => response([saved]), "purchase");
  await screen.findByText(/Receipt · Purchase/, { selector: "summary" });
  expect(fetcher.mock.calls[0][0]).toBe("/api/v1/receipts?limit=20&offset=0&document_type=purchase");
});

it("rejects receipts when the server ignores the selected document type", async () => {
  mount(async () => response([saved]), "transfer");
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load saved receipts");
  expect(screen.queryByText(`Receipt ${saved.id}`)).not.toBeInTheDocument();
});
