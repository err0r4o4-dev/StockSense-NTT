import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { AuditTrail } from "./audit-trail";

const organization = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const saved = (number: number) => ({ id: `00000000-0000-4000-8000-${String(number + 10).padStart(12, "0")}`, organization_id: organization, actor: "saved-subject", action: "POST /inventory/adjustments", resource_id: `/inventory/adjustments/${number}`, created_at: "2026-10-20T15:00:00Z" });
const response = (items: unknown[], status = 200) => new Response(JSON.stringify({ items }), { status });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function mount(fetcher: typeof fetch, tenant = organization) {
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 20_000 } } });
  const content = (id: string) => <QueryClientProvider client={client}><AuditTrail key={id} organizationId={id} /></QueryClientProvider>;
  const view = render(content(tenant));
  return { switchTenant: (id: string) => view.rerender(content(id)) };
}

it("requests bounded server pages and displays raw event fields, not invented before/after details", async () => {
  const fetcher = vi.fn<typeof fetch>(async (url) => String(url).includes("offset=20") ? response([saved(21)]) : response(Array.from({ length: 21 }, (_, index) => saved(index + 1))));
  mount(fetcher);
  const table = await screen.findByRole("table", { name: "Saved audit events" });
  expect(within(table).getAllByRole("row")).toHaveLength(21);
  expect(table).toHaveTextContent("saved-subject");
  expect(table).toHaveTextContent("POST /inventory/adjustments");
  expect(table.querySelector("time")).toHaveAttribute("dateTime", "2026-10-20T15:00:00Z");
  expect(table).toHaveTextContent("Oct 20, 2026");
  expect(table).not.toHaveTextContent("/inventory/adjustments/21");
  await userEvent.click(screen.getByText("About audit events"));
  expect(screen.getByText(/not a complete export/i)).toBeVisible();
  expect(fetcher.mock.calls[0][0]).toBe("/api/v1/audit?limit=21&offset=0");
  expect(new Headers(fetcher.mock.calls[0][1]?.headers).get("X-Organization-ID")).toBe(organization);
  expect(fetcher.mock.calls[0][1]?.method).toBe("GET");
  await userEvent.click(screen.getByRole("button", { name: "Older audit events" }));
  expect(await screen.findByText("/inventory/adjustments/21")).toBeVisible();
  expect(screen.queryByText("/inventory/adjustments/1")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Older audit events" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Newer audit events" }));
  expect(await screen.findByText("/inventory/adjustments/1")).toBeVisible();
});

it("does not query without an active organization", () => {
  const fetcher = vi.fn<typeof fetch>();
  mount(fetcher, "");
  expect(screen.getByText(/select an organization/i)).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});

it("makes empty history explicit without inventing events", async () => {
  mount(vi.fn(async () => response([])));
  expect(await screen.findByText(/no saved audit events/i)).toBeVisible();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("refreshes from the latest page and resets paging", async () => {
  const fetcher = vi.fn<typeof fetch>(async (url) => String(url).includes("offset=20") ? response([saved(21)]) : response(Array.from({ length: 21 }, (_, index) => saved(index + 1))));
  mount(fetcher);
  await screen.findByRole("table");
  await userEvent.click(screen.getByRole("button", { name: "Older audit events" }));
  await screen.findByText("/inventory/adjustments/21");
  await userEvent.click(screen.getByRole("button", { name: "Refresh latest audit events" }));
  expect(await screen.findByText("/inventory/adjustments/1")).toBeVisible();
  expect(screen.getByRole("button", { name: "Newer audit events" })).toBeDisabled();
  expect(fetcher.mock.calls.at(-1)?.[0]).toBe("/api/v1/audit?limit=21&offset=0");
});

it.each([403, 503])("removes cached events on HTTP %s and supports safe retry", async (status) => {
  let finish!: (value: Response) => void;
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response([saved(1)])).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce(response([saved(2)]));
  mount(fetcher);
  await screen.findByRole("table");
  await userEvent.click(screen.getByRole("button", { name: "Refresh latest audit events" }));
  expect(screen.getByRole("status")).toHaveTextContent("Loading");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  await act(async () => finish(new Response(JSON.stringify({ error: { message: "Private diagnostic" } }), { status })));
  expect(await screen.findByRole("alert")).not.toHaveTextContent("Private diagnostic");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Retry audit events" }));
  expect(await screen.findByText("/inventory/adjustments/2")).toBeVisible();
});

it("hides a fresh cached first page while refreshing latest from an older page", async () => {
  let finish!: (value: Response) => void;
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response(Array.from({ length: 21 }, (_, index) => saved(index + 1))))
    .mockResolvedValueOnce(response([saved(21)]))
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  mount(fetcher);
  await screen.findByRole("table");
  await userEvent.click(screen.getByRole("button", { name: "Older audit events" }));
  await screen.findByText("/inventory/adjustments/21");
  await userEvent.click(screen.getByRole("button", { name: "Refresh latest audit events" }));
  expect(screen.getByRole("status")).toHaveTextContent("Loading");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByText("/inventory/adjustments/1")).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(3);
  await act(async () => finish(response([saved(100)])));
  expect(await screen.findByText("/inventory/adjustments/100")).toBeVisible();
  expect(screen.getByRole("button", { name: "Newer audit events" })).toBeDisabled();
});

it("starts at offset zero for a new organization after browsing older events", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response(Array.from({ length: 21 }, (_, index) => saved(index + 1))))
    .mockResolvedValueOnce(response([saved(21)]))
    .mockResolvedValueOnce(response([{ ...saved(100), organization_id: other }]));
  const view = mount(fetcher);
  await screen.findByRole("table");
  await userEvent.click(screen.getByRole("button", { name: "Older audit events" }));
  await screen.findByText("/inventory/adjustments/21");
  view.switchTenant(other);
  expect(await screen.findByText("/inventory/adjustments/100")).toBeVisible();
  expect(fetcher.mock.calls.at(-1)?.[0]).toBe("/api/v1/audit?limit=21&offset=0");
  expect(new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get("X-Organization-ID")).toBe(other);
  expect(screen.getByRole("button", { name: "Newer audit events" })).toBeDisabled();
  expect(screen.queryByText("/inventory/adjustments/21")).not.toBeInTheDocument();
});

it.each([
  ["foreign organization", [{ ...saved(1), organization_id: other }]],
  ["duplicate event", [saved(1), saved(1)]],
  ["invalid timestamp", [{ ...saved(1), created_at: "yesterday" }]],
  ["missing actor", [{ ...saved(1), actor: undefined }]],
  ["over-sized page", Array.from({ length: 22 }, (_, index) => saved(index + 1))],
] as const)("rejects a whole %s page", async (_name, items) => {
  mount(vi.fn(async () => response([...items])));
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("discards late previous-organization events and cancels their request", async () => {
  let finish!: (value: Response) => void;
  const fetcher = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce(response([{ ...saved(2), organization_id: other }]));
  const view = mount(fetcher);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  view.switchTenant(other);
  expect(await screen.findByText("/inventory/adjustments/2")).toBeVisible();
  await act(async () => finish(response([saved(1)])));
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(screen.queryByText("/inventory/adjustments/1")).not.toBeInTheDocument();
});
