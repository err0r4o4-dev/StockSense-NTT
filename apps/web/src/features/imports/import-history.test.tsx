import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ImportHistory } from "./import-history";

const organization = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";

it("opens complete import provenance without widening the summary or starting another job", async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ items: [saved()] })));
  mount(fetcher);
  const table = await screen.findByRole("table", { name: "Saved sales import history" });
  expect(within(table).queryByRole("columnheader", { name: "Job ID" })).not.toBeInTheDocument();
  await userEvent.click(within(table).getByRole("button", { name: "View details" }));
  const dialog = screen.getByRole("dialog", { name: "Import details" });
  expect(within(dialog).getByText(saved().id)).toBeVisible();
  expect(within(dialog).getByText("saved-cognito-subject")).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
const saved = (number = 1) => ({
  id: `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
  organization_id: organization, source: `Saved export ${number}`, row_count: number, submitted_count: number + 1,
  duplicate_count: 1, status: "committed", actor: "saved-cognito-subject", created_at: "2026-10-20T15:00:00Z", completed_at: "2026-10-20T15:00:01Z",
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(fetcher: typeof fetch, tenant = organization) {
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const content = (id: string) => <QueryClientProvider client={client}><ImportHistory key={id} organizationId={id} /></QueryClientProvider>;
  const view = render(content(tenant));
  return { client, switchTenant: (id: string) => view.rerender(content(id)) };
}

it("loads only the active tenant's persisted import records with honest capped local pagination", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ items: Array.from({ length: 21 }, (_, index) => saved(index + 1)) })));
  mount(fetcher);
  const table = await screen.findByRole("table", { name: "Saved sales import history" });
  expect(within(table).getAllByRole("row")).toHaveLength(21);
  expect(table).toHaveTextContent("Saved export 1");
  expect(table).toHaveTextContent("saved-cognito-subject");
  expect(table).toHaveTextContent("Oct 20, 2026");
  expect(within(table).getByRole("columnheader", { name: "Submitted rows" })).toBeVisible();
  expect(within(table).getByRole("columnheader", { name: "Duplicates" })).toBeVisible();
  expect(table).toHaveTextContent(/committed/i);
  expect(table).not.toHaveTextContent("Saved export 21");
  expect(within(table).getByRole("columnheader", { name: "Inserted rows" })).toBeVisible();
  expect(screen.getByText(/latest 100/i)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Next history rows" }));
  expect(table).toHaveTextContent("Saved export 21");
  expect(within(table).getAllByRole("row")).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Next history rows" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Previous history rows" }));
  expect(table).toHaveTextContent("Saved export 1");
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe("/api/v1/imports");
  expect(init?.method).toBe("GET");
  expect((init?.headers as Headers).get("X-Organization-ID")).toBe(organization);
});

it("keeps loading, empty and refresh states distinct without inventing job success", async () => {
  let finish!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => { finish = resolve; });
  const fetcher = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(new Response(JSON.stringify({ items: [saved()] })));
  mount(fetcher);
  expect(screen.getByRole("status")).toHaveTextContent("Loading saved imports");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  await act(async () => finish(new Response(JSON.stringify({ items: [] }))));
  expect(await screen.findByText(/No saved sales imports/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Refresh import history" }));
  expect(await screen.findByRole("table")).toHaveTextContent("Saved export 1");
  expect(screen.queryByText(/No saved sales imports/)).not.toBeInTheDocument();
});

it("preserves legacy committed jobs without inventing submitted counts, duplicates or completion times", async () => {
  mount(vi.fn(async () => new Response(JSON.stringify({ items: [{ ...saved(), row_count: 0, submitted_count: null, duplicate_count: null, completed_at: null }] }))));
  const table = await screen.findByRole("table", { name: "Saved sales import history" });
  const cells = within(within(table).getAllByRole("row")[1]).getAllByRole("cell");
  expect(cells[2]).toHaveTextContent("Not recorded");
  expect(cells[3]).toHaveTextContent("0");
  expect(cells[4]).toHaveTextContent("Not recorded");
  await userEvent.click(within(table).getByRole("button", { name: "View details" }));
  expect(screen.getByRole("dialog", { name: "Import details" })).toHaveTextContent("Not recorded");
});

it.each([403, 503])("shows safe retryable history error %s without presenting cached rows", async (status) => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ items: [saved()] })));
  mount(fetcher);
  await screen.findByRole("table");
  fetcher.mockImplementation(async () => new Response(JSON.stringify({ error: { code: "forbidden", message: "Denied by current authority" } }), { status }));
  await userEvent.click(screen.getByRole("button", { name: "Refresh import history" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(status === 403 ? /not permitted/ : /Unable to load/);
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  fetcher.mockImplementation(async () => new Response(JSON.stringify({ items: [] })));
  await userEvent.click(screen.getByRole("button", { name: "Retry import history" }));
  expect(await screen.findByText(/No saved sales imports/)).toBeVisible();
});

it.each([
  { items: [{ ...saved(), organization_id: other }] },
  { items: [{ ...saved(), row_count: -1 }] },
  { items: [{ ...saved(), duplicate_count: -1 }] },
  { items: [{ ...saved(), submitted_count: 3 }] },
  { items: [{ ...saved(), submitted_count: null }] },
  { items: [{ ...saved(), completed_at: null }] },
  { items: [{ ...saved(), completed_at: "2026-10-19T15:00:00Z" }] },
  { items: [{ ...saved(), status: "failed" }] },
  { items: [{ ...saved(), completed_at: "not-a-date" }] },
  { items: [{ ...saved(), row_count: "1" }] },
  { items: [{ ...saved(), created_at: "not-a-date" }] },
  { items: [saved(), saved()] },
  { items: Array.from({ length: 101 }, (_, index) => saved(index + 1)) },
])("rejects foreign or malformed persisted histories", async (payload) => {
  mount(vi.fn(async () => new Response(JSON.stringify(payload))));
  expect(await screen.findByRole("alert")).toHaveTextContent(/Unable to load/);
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("does not show a previous tenant's late response after organization switch", async () => {
  let finish!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => { finish = resolve; });
  const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    return (init?.headers as Headers).get("X-Organization-ID") === organization ? pending : new Response(JSON.stringify({ items: [] }));
  });
  const view = mount(fetcher);
  view.switchTenant(other);
  expect(await screen.findByText(/No saved sales imports/)).toBeVisible();
  await act(async () => finish(new Response(JSON.stringify({ items: [saved()] }))));
  await waitFor(() => expect(screen.queryByText("Saved export 1")).not.toBeInTheDocument());
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});
