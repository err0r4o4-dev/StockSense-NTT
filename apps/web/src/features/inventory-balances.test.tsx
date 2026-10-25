import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { Inventory } from "./operations";

const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const saved = { organization_id: organization, location_id: "00000000-0000-4000-8000-000000000003", product_id: "00000000-0000-4000-8000-000000000004", branch_id: "00000000-0000-4000-8000-000000000005", sku: "00001", product_name: "Saved rice", location_name: "Saved backroom", kind: "backroom", unit: "kg", branch_name: "Central branch", on_hand_milli: 123456, reserved_milli: 1250, available_milli: 122206, updated_at: "2026-10-20T15:00:00Z" };
const response = (items: unknown[]) => new Response(JSON.stringify({ items }));
const region = () => screen.getByRole("region", { name: "Inventory balance snapshot" });
function TenantSwitch() {
  const { setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId(otherOrganization)}>Switch balance tenant</button>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount(balances: (url: string, options?: RequestInit) => Promise<Response>, references: Record<string, unknown[]> = {}) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 20_000 } } });
  const fetcher = vi.fn<typeof fetch>(async (input, options) => /^\/api\/v1\/inventory(?:\?|$)/.test(String(input)) ? balances(String(input), options) : response(references[String(input).split("?")[0]] ?? []));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><TenantSwitch /><Inventory /></OrganizationContext></QueryClientProvider>);
  return { client, fetcher };
}

it("shows saved quantities and identities explicitly, independent of response property order", async () => {
  const { fetcher } = mount(async () => response([saved]));
  const table = await screen.findByRole("table", { name: "Saved inventory balances" });
  expect(within(table).getByRole("columnheader", { name: "On hand" })).toBeVisible();
  expect(within(table).getByRole("columnheader", { name: "Reserved" })).toBeVisible();
  for (const value of ["123.456", "1.25", "00001", "Saved rice", "Saved backroom", saved.branch_id, "Oct 20, 2026"]) expect(table).toHaveTextContent(value);
  expect(within(table).getByRole("cell", { name: "122.206" })).toBeVisible();
  expect(within(region()).getByText(/available stock excludes reserved goods/i)).toBeVisible();
  const call = fetcher.mock.calls.find(([url]) => String(url).startsWith("/api/v1/inventory?"));
  expect(call?.[0]).toBe("/api/v1/inventory?limit=21&offset=0");
  expect(new Headers(call?.[1]?.headers).get("X-Organization-ID")).toBe(organization);
});

it("searches the server across pages with literal Thai and symbols, and resets paging", async () => {
  const { fetcher } = mount(async (url) => {
    const params = new URL(url, "http://localhost").searchParams;
    if (params.has("search")) return response([{ ...saved, product_name: "Match beyond the first page" }]);
    return response(Array.from({ length: 21 }, (_, index) => ({ ...saved, product_id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}` })));
  });
  await screen.findByRole("table", { name: "Saved inventory balances" });
  await userEvent.click(within(region()).getByRole("button", { name: "Older balances" }));
  await userEvent.type(within(region()).getByRole("searchbox", { name: "Search stock" }), "ข้าว_%");
  expect(await screen.findByText("Match beyond the first page")).toBeVisible();
  await userEvent.selectOptions(within(region()).getByLabelText("Sort stock"), "available_asc");
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) => String(url).includes("sort=available_asc"))).toBe(true));
  const call = fetcher.mock.calls.find(([url]) => String(url).includes("sort=available_asc"));
  const params = new URL(String(call?.[0]), "http://localhost").searchParams;
  expect(params.get("search")).toBe("ข้าว_%");
  expect(params.get("sort")).toBe("available_asc");
  expect(params.get("offset")).toBe("0");
  expect(within(region()).getByRole("button", { name: "Newer balances" })).toBeDisabled();
  await userEvent.click(within(region()).getByRole("button", { name: "Clear filters" }));
  expect(within(region()).getByRole("searchbox", { name: "Search stock" })).toHaveValue("");
  expect(within(region()).getByLabelText("Sort stock")).toHaveValue("sku");
});

it("applies authorized branch and location selections and rejects a response ignoring their scope", async () => {
  mount(async (url) => response([{ ...saved, branch_id: url.includes("branch_id=") ? otherOrganization : saved.branch_id }]), {
    "/api/v1/branches": [{ id: saved.branch_id, organization_id: organization, name: "Central branch" }],
    "/api/v1/locations": [{ id: saved.location_id, organization_id: organization, name: "Saved backroom" }],
  });
  await screen.findByRole("option", { name: "Central branch" });
  await userEvent.selectOptions(within(region()).getByLabelText("Branch (all by default)"), saved.branch_id);
  await userEvent.selectOptions(within(region()).getByLabelText("Location (all by default)"), saved.location_id);
  expect(await within(region()).findByRole("alert")).toHaveTextContent("Unable to load saved balances");
  expect(within(region()).queryByRole("table")).not.toBeInTheDocument();
});

it("accepts the production branch response shape without organization_id", async () => {
  const { fetcher } = mount(async () => response([saved]), {
    "/api/v1/branches": [{ id: saved.branch_id, name: "Central branch", code: "CENTRAL" }],
  });
  await screen.findByRole("option", { name: "Central branch (CENTRAL)" });
  await userEvent.selectOptions(within(region()).getByLabelText("Branch (all by default)"), saved.branch_id);
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) => String(url).includes("branch_id="))).toBe(true));
  await screen.findByRole("table", { name: "Saved inventory balances" });
  const call = fetcher.mock.calls.find(([url]) => String(url).includes("branch_id="));
  expect(new URL(String(call?.[0]), "http://localhost").searchParams.get("branch_id")).toBe(saved.branch_id);
});

it("aborts an older search and does not let its late response replace the latest matches", async () => {
  let resolveOld: (response: Response) => void = () => {};
  let oldSignal: AbortSignal | undefined;
  mount(async (url, options) => {
    const search = new URL(url, "http://localhost").searchParams.get("search");
    if (search === "old") {
      oldSignal = options?.signal ?? undefined;
      return new Promise((resolve) => { resolveOld = resolve; });
    }
    return response([{ ...saved, product_name: search === "latest" ? "Latest matching balance" : saved.product_name }]);
  });
  await screen.findByRole("table", { name: "Saved inventory balances" });
  const search = within(region()).getByRole("searchbox", { name: "Search stock" });
  fireEvent.change(search, { target: { value: "old" } });
  await waitFor(() => expect(oldSignal).toBeDefined());
  fireEvent.change(search, { target: { value: "latest" } });
  expect(await screen.findByText("Latest matching balance")).toBeVisible();
  expect(oldSignal?.aborted).toBe(true);
  await act(async () => resolveOld(response([{ ...saved, product_name: "Late old search" }])));
  expect(region()).not.toHaveTextContent("Late old search");
  expect(region()).toHaveTextContent("Latest matching balance");
});

it("pages composite product/location balances with a sentinel and no invented total", async () => {
  mount(async (url) => response(url.includes("offset=20") ? [{ ...saved, product_name: "Older balance" }] : Array.from({ length: 21 }, (_, index) => ({ ...saved, product_id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`, product_name: `Balance ${index + 1}` }))));
  const table = await screen.findByRole("table", { name: "Saved inventory balances" });
  expect(within(table).getAllByRole("row")).toHaveLength(21);
  expect(table).not.toHaveTextContent("Balance 21");
  await userEvent.click(within(region()).getByRole("button", { name: "Older balances" }));
  expect(await screen.findByRole("cell", { name: /Older balance/ })).toBeVisible();
  expect(within(region()).getByRole("button", { name: "Older balances" })).toBeDisabled();
  await userEvent.click(within(region()).getByRole("button", { name: "Newer balances" }));
  expect(await screen.findByRole("cell", { name: /^Balance 1 00001/ })).toBeVisible();
});

it.each([
  ["foreign tenant", { ...saved, organization_id: otherOrganization }],
  ["unsafe quantity", { ...saved, on_hand_milli: 9007199254740992 }],
  ["out-of-domain quantity", { ...saved, on_hand_milli: 1000000000001 }],
  ["fractional quantity", { ...saved, reserved_milli: 0.5 }],
  ["negative on hand", { ...saved, on_hand_milli: -1 }],
  ["negative reservation", { ...saved, reserved_milli: -1 }],
  ["reservation above on hand", { ...saved, reserved_milli: 123457 }],
  ["missing server availability", { ...saved, available_milli: undefined }],
  ["inconsistent server availability", { ...saved, available_milli: 1 }],
  ["availability above on hand", { ...saved, available_milli: 123457 }],
  ["malformed branch", { ...saved, branch_id: "invalid" }],
  ["malformed timestamp", { ...saved, updated_at: "yesterday" }],
  ["unknown location kind", { ...saved, kind: "in_transit" }],
])("rejects the entire %s page without exposing partial balances", async (_description, invalid) => {
  mount(async () => response([saved, { ...invalid, product_id: "00000000-0000-4000-8000-000000000099" }]));
  expect(await within(region()).findByRole("alert")).toHaveTextContent("Unable to load saved balances");
  expect(within(region()).queryByRole("table")).not.toBeInTheDocument();
  expect(region()).not.toHaveTextContent("Saved rice");
});

it.each(["duplicate", "oversized"])("rejects %s snapshots", async (kind) => {
  mount(async () => response(kind === "duplicate" ? [saved, saved] : Array.from({ length: 22 }, (_, index) => ({ ...saved, product_id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}` }))));
  expect(await within(region()).findByRole("alert")).toHaveTextContent("Unable to load saved balances");
});

it("preserves zero and maximum persisted quantities without deriving availability", async () => {
  mount(async () => response([{ ...saved, on_hand_milli: 0, reserved_milli: 0, available_milli: 0 }, { ...saved, location_id: "00000000-0000-4000-8000-000000000099", on_hand_milli: 1000000000000, reserved_milli: 1000000000000, available_milli: 0 }]));
  const table = await screen.findByRole("table", { name: "Saved inventory balances" });
  expect(within(table).getAllByRole("cell", { name: "0" })).toHaveLength(4);
  expect(within(table).getAllByRole("cell", { name: "1,000,000,000" })).toHaveLength(2);
});

it("hides cached quantities during refresh and denial, and retries without leaking diagnostics", async () => {
  let resolveRefresh: (response: Response) => void = () => {};
  let calls = 0;
  mount(async () => ++calls === 1 ? response([saved]) : calls === 2 ? new Promise((resolve) => { resolveRefresh = resolve; }) : response([saved]));
  await screen.findByRole("table", { name: "Saved inventory balances" });
  await userEvent.click(within(region()).getByRole("button", { name: "Refresh latest balances" }));
  expect(within(region()).getByRole("status")).toHaveTextContent("Loading saved balances");
  expect(within(region()).queryByRole("table")).not.toBeInTheDocument();
  await act(async () => resolveRefresh(new Response(JSON.stringify({ error: { message: "Private balance diagnostic" } }), { status: 403 })));
  expect(await within(region()).findByRole("alert")).toHaveTextContent("not permitted");
  expect(region()).not.toHaveTextContent("Private balance diagnostic");
  expect(region()).not.toHaveTextContent("Saved rice");
  await userEvent.click(within(region()).getByRole("button", { name: "Retry balances" }));
  expect(await screen.findByRole("table", { name: "Saved inventory balances" })).toBeVisible();
});

it("resets tenant paging and ignores a late previous-tenant response", async () => {
  let resolveOld: (response: Response) => void = () => {};
  let oldSignal: AbortSignal | undefined;
  mount(async (url, options) => {
    if (new Headers(options?.headers).get("X-Organization-ID") === otherOrganization) return response([{ ...saved, organization_id: otherOrganization, product_name: "Current tenant balance" }]);
    if (url.includes("offset=20")) { oldSignal = options?.signal ?? undefined; return new Promise((resolve) => { resolveOld = resolve; }); }
    return response(Array.from({ length: 21 }, (_, index) => ({ ...saved, product_id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}` })));
  });
  await screen.findByRole("table", { name: "Saved inventory balances" });
  await userEvent.click(within(region()).getByRole("button", { name: "Older balances" }));
  await userEvent.click(screen.getByRole("button", { name: "Switch balance tenant" }));
  expect(await screen.findByText(/Current tenant balance/)).toBeVisible();
  expect(oldSignal?.aborted).toBe(true);
  await act(async () => resolveOld(response([{ ...saved, product_name: "Late old tenant" }])));
  expect(region()).not.toHaveTextContent("Late old tenant");
  expect(within(region()).getByRole("button", { name: "Newer balances" })).toBeDisabled();
});

it("invalidates a fresh cached first page when refreshing from an empty older page", async () => {
  let latest = false;
  const { fetcher } = mount(async (url) => response(url.includes("offset=20") ? [] : latest ? [{ ...saved, product_name: "Updated saved balance" }] : Array.from({ length: 21 }, (_, index) => ({ ...saved, product_id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}` }))));
  await screen.findByRole("table", { name: "Saved inventory balances" });
  await userEvent.click(within(region()).getByRole("button", { name: "Older balances" }));
  expect(await within(region()).findByText(/No stock records on this page/)).toBeVisible();
  expect(within(region()).getByRole("button", { name: "Newer balances" })).toBeEnabled();
  latest = true;
  await userEvent.click(within(region()).getByRole("button", { name: "Refresh latest balances" }));
  expect(await screen.findByText(/Updated saved balance/)).toBeVisible();
  await waitFor(() => expect(fetcher.mock.calls.filter(([url]) => String(url) === "/api/v1/inventory?limit=21&offset=0")).toHaveLength(2));
});
