import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { I18nProvider } from "../../i18n/provider";
import { LanguageSelect } from "../../i18n/language-select";
import { Locations } from "../operations";

const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const branchID = "10000000-0000-4000-8000-000000000001";
type Resource = "branches" | "locations";
const row = (resource: Resource, index = 1, org = organization) => ({
  id: `20000000-0000-4000-8000-${String(index).padStart(12, "0")}`, name: `${resource} saved ${index}`,
  ...(resource === "branches" ? { code: `B-${index}` } : { organization_id: org, branch_id: branchID, branch_name: "Main branch", kind: "backroom" }),
});
const rows = (resource: Resource, offset = 0) => Array.from({ length: 21 }, (_, index) => row(resource, offset + index + 1));
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
function Controls() {
  const { setOrganizationId } = useOrganization();
  return <><button onClick={() => setOrganizationId(otherOrganization)}>Switch directory organization</button><button onClick={() => setOrganizationId("")}>Clear directory organization</button></>;
}
function Workspace() {
  const [shown, setShown] = useState(true);
  return <><button onClick={() => setShown((value) => !value)}>Toggle locations workspace</button>{shown && <Locations />}</>;
}
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });
function mount(reply: (resource: Resource, offset: number, init?: RequestInit) => Promise<Response> = async (resource, offset) => json({ items: offset ? [row(resource, 21)] : rows(resource) }), selected = organization) {
  sessionStorage.setItem("stocksense.organizationId", selected);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["me"], { subject: "directory-admin", memberships: [organization, otherOrganization].map((id) => ({ id, organization_id: id, name: "Saved organization", role: "organization_admin", branch_ids: [] })) });
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    const resource = url.pathname.endsWith("/branches") ? "branches" : url.pathname.endsWith("/locations") ? "locations" : null;
    if (resource && (url.searchParams.get("limit") === "21" || !url.search)) return reply(resource, Number(url.searchParams.get("offset") ?? 0), init);
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<I18nProvider initialLocale="en"><QueryClientProvider client={client}><OrganizationContext><LanguageSelect /><Controls /><Workspace /></OrganizationContext></QueryClientProvider></I18nProvider>);
  return { client, fetcher };
}
const directory = (resource: Resource) => within(screen.getByRole("region", { name: resource === "branches" ? "Branches directory" : "Locations directory" }));
const key = (resource: Resource) => [resource, organization, "directory", 0];

it("automatically searches locations and commits kind with the current text without clearing a creation draft", async () => {
  const { fetcher } = mount();
  const view = directory("locations");
  await view.findByText("locations saved 1");
  fireEvent.change(screen.getByLabelText("Location name"), { target: { value: "Unsaved shelf" } });
  const input = view.getByRole("searchbox");
  input.focus();
  fireEvent.change(input, { target: { value: " ไทย_% " } });
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) => new URL(String(url), "http://localhost").searchParams.get("search") === "ไทย_%")).toBe(true));
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: "current" } });
  fireEvent.change(view.getByLabelText("Location kind"), { target: { value: "backroom" } });
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) => {
    const params = new URL(String(url), "http://localhost").searchParams;
    return params.get("kind") === "backroom" && params.get("search") === "current" && params.get("offset") === "0";
  })).toBe(true));
  expect(screen.getByLabelText("Location name")).toHaveValue("Unsaved shelf");
  expect(view.queryByRole("button", { name: "Apply filters" })).not.toBeInTheDocument();
});

it.each(["branches", "locations"] as const)("navigates %s with a 21-row lookahead, independently of the other directory and creation drafts", async (resource) => {
  const { fetcher } = mount();
  const next = await screen.findByRole("button", { name: `Next ${resource} page` });
  const view = directory(resource);
  await view.findByRole("cell", { name: `${resource} saved 1` });
  expect(view.getAllByRole("row")).toHaveLength(21);
  expect(view.queryByRole("cell", { name: `${resource} saved 21` })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Branch name"), { target: { value: "Unsubmitted branch" } });
  fireEvent.change(screen.getByLabelText("Location name"), { target: { value: "Unsubmitted location" } });
  const other = resource === "branches" ? "locations" : "branches";
  const before = fetcher.mock.calls.filter(([url]) => String(url).includes(`/${other}?limit=21`)).length;
  fireEvent.click(next);
  await view.findByRole("cell", { name: `${resource} saved 21` });
  expect(view.getByRole("button", { name: `Next ${resource} page` })).toBeDisabled();
  expect(view.queryByRole("cell", { name: `${resource} saved 1` })).not.toBeInTheDocument();
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes(`/${other}?limit=21`))).toHaveLength(before);
  expect(screen.getByLabelText("Branch name")).toHaveValue("Unsubmitted branch");
  expect(screen.getByLabelText("Location name")).toHaveValue("Unsubmitted location");
  const call = fetcher.mock.calls.find(([url]) => String(url) === `/api/v1/${resource}?limit=21&offset=20`);
  expect(new Headers(call?.[1]?.headers).get("X-Organization-ID")).toBe(organization);
  expect(call?.[1]?.signal).toBeInstanceOf(AbortSignal);
  fireEvent.click(view.getByRole("button", { name: `Previous ${resource} page` }));
  await view.findByRole("cell", { name: `${resource} saved 1` });
  fireEvent.click(view.getByRole("button", { name: `Next ${resource} page` }));
  await view.findByRole("cell", { name: `${resource} saved 21` });
  fireEvent.click(view.getByRole("button", { name: `Refresh ${resource} directory` }));
  await view.findByRole("cell", { name: `${resource} saved 1` });
  expect(view.getByRole("button", { name: `Previous ${resource} page` })).toBeDisabled();
});

for (const resource of ["branches", "locations"] as const) {
  it.each([{}, { items: null }, { items: [{ ...row(resource), id: "invalid" }] }, { items: [row(resource), row(resource)] }, { items: [...rows(resource), row(resource, 22)] },
    { items: [{ ...row(resource), ...(resource === "branches" ? { code: null } : { organization_id: otherOrganization }) }] },
    { items: [{ ...row(resource), ...(resource === "branches" ? { name: {} } : { branch_id: "invalid" }) }] },
  ])(`rejects unsafe ${resource} HTTP pages and recovers without partial rows (%j)`, async (invalid) => {
    let broken = true;
    mount(async (requested, offset) => json({ ...(requested === resource && broken ? invalid : { items: [row(requested, offset + 1)] }) }));
    const retry = await screen.findByRole("button", { name: `Retry ${resource} directory` });
    expect(directory(resource).queryByRole("table")).not.toBeInTheDocument();
    expect(directory(resource).getByRole("button", { name: `Next ${resource} page` })).toBeDisabled();
    broken = false; fireEvent.click(retry);
    await directory(resource).findByRole("cell", { name: `${resource} saved 1` });
  });

  it(`revalidates raw ${resource} cache and preserves first-page recovery on an empty later page`, async () => {
    const { client } = mount(async (requested, offset) => json({ items: offset ? [] : rows(requested) }));
    await screen.findByRole("button", { name: `Next ${resource} page` });
    await directory(resource).findByRole("cell", { name: `${resource} saved 1` });
    await act(async () => { client.setQueryData(key(resource), { items: null }); });
    expect(await screen.findByRole("button", { name: `Retry ${resource} directory` })).toBeEnabled();
    expect(directory(resource).queryByRole("table")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: `Retry ${resource} directory` }));
    await directory(resource).findByRole("cell", { name: `${resource} saved 1` });
    fireEvent.click(directory(resource).getByRole("button", { name: `Next ${resource} page` }));
    await directory(resource).findByText("No records on this page.");
    expect(directory(resource).getByRole("button", { name: `Previous ${resource} page` })).toBeEnabled();
    fireEvent.click(directory(resource).getByRole("button", { name: `Refresh ${resource} directory` }));
    await directory(resource).findByRole("cell", { name: `${resource} saved 1` });
  });

  it.each([false, true])(`conceals cached ${resource} rows during actual pending/paused reads (%s)`, async (offline) => {
    let held = false;
    let finish!: (value: Response) => void;
    const { client } = mount(async (requested) => requested === resource && held ? new Promise<Response>((resolve) => { finish = resolve; }) : json({ items: [row(requested)] }));
    await screen.findByRole("button", { name: `Refresh ${resource} directory` });
    await directory(resource).findByRole("cell", { name: `${resource} saved 1` });
    held = true;
    if (offline) onlineManager.setOnline(false);
    let pending!: Promise<void>;
    act(() => { pending = client.invalidateQueries({ queryKey: key(resource), exact: true }); });
    await waitFor(() => expect(client.getQueryState(key(resource))?.fetchStatus).toBe(offline ? "paused" : "fetching"));
    await waitFor(() => expect(directory(resource).queryByRole("table")).not.toBeInTheDocument());
    expect(directory(resource).getByRole("status")).toHaveTextContent("Loading");
    if (offline) act(() => { onlineManager.setOnline(true); });
    await waitFor(() => expect(finish).toBeDefined());
    await act(async () => { finish(json({ items: [row(resource)] })); await pending; });
    await directory(resource).findByRole("cell", { name: `${resource} saved 1` });
  });

  it.each([401, 403])(`keeps ${resource} denial through cache replacement/remount and requires fresh explicit recovery (%s)`, async (status) => {
    let denied = false;
    const { client } = mount(async (requested) => requested === resource && denied ? json({ error: { message: "Private database diagnostic" } }, status) : json({ items: [row(requested)] }));
    await screen.findByRole("button", { name: `Refresh ${resource} directory` });
    await directory(resource).findByRole("cell", { name: `${resource} saved 1` });
    denied = true;
    await act(async () => { await client.invalidateQueries({ queryKey: key(resource), exact: true }); });
    await screen.findByRole("button", { name: `Retry ${resource} directory` });
    await act(async () => { client.setQueryData(key(resource), { items: [row(resource)] }); });
    fireEvent.click(screen.getByRole("button", { name: "Toggle locations workspace" }));
    fireEvent.click(screen.getByRole("button", { name: "Toggle locations workspace" }));
    expect(await screen.findByRole("button", { name: `Retry ${resource} directory` })).toBeEnabled();
    expect(directory(resource).queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("Private database diagnostic")).not.toBeInTheDocument();
    denied = false;
    fireEvent.click(screen.getByRole("button", { name: `Retry ${resource} directory` }));
    await directory(resource).findByRole("cell", { name: `${resource} saved 1` });
  });
}

it("cancels an old-organization directory request and cannot show its late reply in the new organization", async () => {
  let finish!: (value: Response) => void;
  let signal: AbortSignal | undefined;
  mount(async (resource, _offset, init) => {
    const org = new Headers(init?.headers).get("X-Organization-ID");
    if (resource === "locations" && org === organization) { signal = init?.signal ?? undefined; return new Promise<Response>((resolve) => { finish = resolve; }); }
    return json({ items: [{ ...row(resource, 1, org ?? organization), name: org === otherOrganization ? "New organization record" : "Old organization record" }] });
  });
  await waitFor(() => expect(finish).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: "Switch directory organization" }));
  await directory("locations").findByRole("cell", { name: "New organization record" });
  expect(signal?.aborted).toBe(true);
  await act(async () => { finish(json({ items: [{ ...row("locations"), name: "Leaked old record" }] })); });
  expect(screen.queryByText("Leaked old record")).not.toBeInTheDocument();
  expect(directory("locations").getByRole("button", { name: "Previous locations page" })).toBeDisabled();
});

it("does not request directories without an organization and translates navigation without changing drafts", async () => {
  const { fetcher } = mount(undefined, "");
  await screen.findByText("Select an organization to browse branches and locations.");
  expect(fetcher.mock.calls.some(([url]) => /\/(?:branches|locations)\?limit=21/.test(String(url)))).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Switch directory organization" }));
  await screen.findByRole("button", { name: "Next branches page" });
  fireEvent.change(screen.getByLabelText("Branch name"), { target: { value: "Draft unchanged" } });
  fireEvent.click(screen.getByRole("button", { name: "TH" }));
  expect(screen.getByRole("button", { name: "สาขาหน้าถัดไป" })).toBeVisible();
  expect(screen.getByRole("button", { name: "ตำแหน่งจัดเก็บหน้าถัดไป" })).toBeVisible();
  expect(screen.getByLabelText("ชื่อสาขา")).toHaveValue("Draft unchanged");
});
