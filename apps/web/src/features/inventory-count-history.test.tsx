import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { InventoryCounts } from "./inventory-counts";

const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const location = "00000000-0000-4000-8000-000000000003";
const identifier = (number: number) => `00000000-0000-4000-8000-${String(number + 10).padStart(12, "0")}`;
const saved = (number = 1) => ({
  id: identifier(number), organization_id: organization, location_id: location, location_name: `Saved count location ${number}`,
  actor: "saved-counter", reason: "Weekly physical reconciliation", status: "draft", source: null, snapshot_id: null,
  created_at: "2026-10-20T15:00:00Z", applied_at: null, observed_at: null,
  items: [1, 2].map((item) => ({
    organization_id: organization, stock_count_id: identifier(number), product_id: identifier(item + 100),
    sku: `000${item}`, product_name: `Counted product ${item}`, counted_milli: item === 1 ? 0 : 1250,
    expected_on_hand_milli: 1500, expected_reserved_milli: 0, variance_milli: item === 1 ? -1500 : -250,
    balance_updated_at: "2026-10-20T14:00:00Z",
  })),
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function SwitchTenant() {
  const { setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId(otherOrganization)}>Switch count organization</button>;
}
function mount(read: (url: URL, options?: RequestInit) => Promise<Response>, selected = organization, role = "viewer") {
  sessionStorage.setItem("stocksense.organizationId", selected);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role }, { id: otherOrganization, role }] });
  const fetcher = vi.fn(async (input: string | URL | Request, options?: RequestInit) => read(new URL(String(input), "http://localhost"), options));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><SwitchTenant /><InventoryCounts /></OrganizationContext></QueryClientProvider>);
  return { client, fetcher };
}
const response = (items: unknown[]) => new Response(JSON.stringify({ items }));
const history = () => within(screen.getByRole("region", { name: "Saved count history" }));

it("shows all saved count lines and exact server provenance without additive calculations", async () => {
  const { fetcher } = mount(async () => response([saved()]));
  await screen.findByText("Saved count location 1", { selector: "strong" });
  expect(history().queryByText(`Count ID: ${identifier(1)}`)).not.toBeInTheDocument();
  expect(history().getByText("Weekly physical reconciliation")).toBeInTheDocument();
  expect(history().getByText("saved-counter")).toBeInTheDocument();
  fireEvent.click(history().getByText("Inspect 2 counted products"));
  const table = history().getByRole("table", { name: "Counted products · Saved count location 1" });
  expect(within(table).getAllByRole("row")).toHaveLength(3);
  expect(within(table).getByRole("cell", { name: /0002 · Counted product 2/ })).toBeInTheDocument();
  expect(within(table).getByRole("cell", { name: "-1.5 product units" })).toBeInTheDocument();
  expect(within(table).getByRole("cell", { name: "1.25 product units" })).toBeInTheDocument();
  expect(history().queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
  expect(fetcher.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
});

it("uses sentinel pages, retries the current offset and forces latest-page refresh", async () => {
  let denied = false;
  const { client, fetcher } = mount(async (url) => denied ? new Response(JSON.stringify({ error: { message: "Private count diagnostic" } }), { status: 403 }) : response(url.searchParams.get("offset") === "20" ? [saved(21)] : Array.from({ length: 21 }, (_, index) => saved(index + 1))));
  await screen.findByText("Saved count location 20", { selector: "strong" });
  expect(screen.queryByText("Saved count location 21", { selector: "strong" })).not.toBeInTheDocument();
  fireEvent.click(history().getByRole("button", { name: "Older counts" }));
  await screen.findByText("Saved count location 21", { selector: "strong" });
  denied = true;
  await act(async () => { await client.invalidateQueries({ queryKey: ["inventory-counts", organization] }); });
  await history().findByText("Saved counts are not permitted for your current membership.");
  expect(screen.queryByText("Saved count location 21", { selector: "strong" })).not.toBeInTheDocument();
  expect(screen.queryByText("Private count diagnostic")).not.toBeInTheDocument();
  denied = false;
  fireEvent.click(history().getByRole("button", { name: "Retry counts" }));
  await screen.findByText("Saved count location 21", { selector: "strong" });
  fireEvent.click(history().getByRole("button", { name: "Refresh latest counts" }));
  await screen.findByText("Saved count location 1", { selector: "strong" });
  const reads = fetcher.mock.calls.map(([url]) => new URL(String(url), "http://localhost")).filter((url) => url.pathname.endsWith("/inventory/counts"));
  expect(reads.every((url) => url.searchParams.get("limit") === "21")).toBe(true);
  expect(reads.map((url) => url.searchParams.get("offset"))).toEqual(["0", "20", "20", "20", "0"]);
});

it.each(["tenant", "duplicate", "line tenant", "line count", "variance", "quantity", "timestamp", "status", "empty lines", "duplicate lines", "too many lines", "reserved", "applied timestamp", "source pair"])("rejects an invalid saved count page: %s", async (variant) => {
  const count = saved();
  if (variant === "tenant") count.organization_id = otherOrganization;
  if (variant === "line tenant") count.items[0].organization_id = otherOrganization;
  if (variant === "line count") count.items[0].stock_count_id = identifier(99);
  if (variant === "variance") count.items[0].variance_milli = 500;
  if (variant === "quantity") count.items[0].counted_milli = 0.5;
  if (variant === "timestamp") count.created_at = "yesterday";
  if (variant === "status") count.status = "unknown";
  if (variant === "empty lines") count.items = [];
  if (variant === "duplicate lines") count.items = [count.items[0], count.items[0]];
  if (variant === "too many lines") count.items = Array.from({ length: 101 }, () => count.items[0]);
  if (variant === "reserved") count.items[0].expected_reserved_milli = 1600;
  if (variant === "applied timestamp") count.status = "applied";
  const raw = variant === "source pair" ? { ...count, source: "retail-snapshot" } : count;
  mount(async () => response(variant === "duplicate" ? [count, count] : [raw]));
  await screen.findByText("Unable to load saved counts. Try again or contact your administrator.");
  expect(screen.queryByText("Saved count location 1", { selector: "strong" })).not.toBeInTheDocument();
});

it("validates the sentinel instead of hiding a foreign count beyond the visible page", async () => {
  mount(async () => response([...Array.from({ length: 20 }, (_, index) => saved(index + 1)), { ...saved(21), organization_id: otherOrganization }]));
  await screen.findByText("Unable to load saved counts. Try again or contact your administrator.");
  expect(screen.queryByText("Saved count location 1", { selector: "strong" })).not.toBeInTheDocument();
});

it("conceals cached counts during refresh and aborts the old tenant read", async () => {
  let refreshing = false;
  let signal: AbortSignal | null | undefined;
  mount(async (_url, options) => {
    if (new Headers(options?.headers).get("X-Organization-ID") === otherOrganization) return response([]);
    if (!refreshing) return response([saved()]);
    signal = options?.signal;
    return new Promise<Response>(() => undefined);
  });
  await screen.findByText("Saved count location 1", { selector: "strong" });
  refreshing = true;
  fireEvent.click(history().getByRole("button", { name: "Refresh latest counts" }));
  await history().findByText("Loading saved counts…");
  expect(screen.queryByText("Saved count location 1", { selector: "strong" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Switch count organization" }));
  await history().findByText("No saved counts on this page. Create a draft count when authorized, refresh latest counts or return to a newer page.");
  expect(signal?.aborted).toBe(true);
});

it("does not request count history without an organization", () => {
  const { fetcher } = mount(async () => response([]), "");
  expect(history().getByText("Select an organization to inspect saved counts.")).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it("conceals cached rows and actions when a history refresh is paused", async () => {
  const { client } = mount(async (url) => url.pathname.endsWith("/inventory/counts") ? response([saved()]) : response([]), organization, "inventory_operator");
  await history().findByRole("button", { name: "Apply snapshot" });
  act(() => client.getQueryCache().find({ queryKey: ["inventory-counts", organization, 0], exact: true })!.setState({ fetchStatus: "paused" }));
  await history().findByText("Waiting for a connection to refresh saved counts…");
  expect(screen.queryByText("Saved count location 1", { selector: "strong" })).not.toBeInTheDocument();
  expect(history().queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
  expect(history().queryByRole("button", { name: "Cancel draft" })).not.toBeInTheDocument();
});

it.each(["apply", "cancel"] as const)("refreshes validated history after an authorized %s action", async (operation) => {
  let changed = false;
  const { fetcher } = mount(async (url, options) => {
    if (options?.method === "POST") {
      expect(url.pathname).toBe(`/api/v1/inventory/counts/${identifier(1)}/${operation}`);
      expect(new Headers(options.headers).get("X-Organization-ID")).toBe(organization);
      changed = true;
      return new Response(JSON.stringify({ ...saved(), status: operation === "apply" ? "applied" : "cancelled", applied_at: operation === "apply" ? "2026-10-20T16:00:00Z" : null }));
    }
    if (url.pathname.endsWith("/organizations")) return response([{ id: organization, role: "inventory_operator" }]);
    if (!url.pathname.endsWith("/inventory/counts")) return response([]);
    const count = saved();
    return response([{ ...count, status: changed ? operation === "apply" ? "applied" : "cancelled" : "draft", applied_at: changed && operation === "apply" ? "2026-10-20T16:00:00Z" : null }]);
  }, organization, "inventory_operator");
  const button = await history().findByRole("button", { name: operation === "apply" ? "Apply snapshot" : "Cancel draft" });
  fireEvent.click(button);
  const confirmation = screen.getByRole("dialog", { name: operation === "apply" ? "Apply snapshot" : "Cancel draft" });
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  fireEvent.click(within(confirmation).getByRole("button", { name: operation === "apply" ? "Apply snapshot" : "Cancel draft" }));
  await history().findByText(operation === "apply" ? "applied" : "cancelled", { exact: true });
  expect(history().queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
  expect(history().queryByRole("button", { name: "Cancel draft" })).not.toBeInTheDocument();
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
});

it("resets count pages and conceals old results on organization changes", async () => {
  const { fetcher } = mount(async (url, options) => new Headers(options?.headers).get("X-Organization-ID") === otherOrganization ? response([]) : response(url.searchParams.get("offset") === "20" ? [saved(21)] : Array.from({ length: 21 }, (_, index) => saved(index + 1))));
  await screen.findByText("Saved count location 20", { selector: "strong" });
  fireEvent.click(history().getByRole("button", { name: "Older counts" }));
  await screen.findByText("Saved count location 21", { selector: "strong" });
  fireEvent.click(screen.getByRole("button", { name: "Switch count organization" }));
  await history().findByText("No saved counts on this page. Create a draft count when authorized, refresh latest counts or return to a newer page.");
  expect(screen.queryByText("Saved count location 21", { selector: "strong" })).not.toBeInTheDocument();
  await waitFor(() => expect(new URL(String(fetcher.mock.lastCall?.[0]), "http://localhost").searchParams.get("offset")).toBe("0"));
});
