import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { SessionGate } from "../auth/session-gate";
import { LocationCreation } from "./location-creation";
import { LocationDirectories } from "./location-directory";

const org = "00000000-0000-4000-8000-000000000001";
const otherOrg = "00000000-0000-4000-8000-000000000002";
const branch = "10000000-0000-4000-8000-000000000001";
const otherBranch = "10000000-0000-4000-8000-000000000002";
const savedID = "20000000-0000-4000-8000-000000000001";
const membership = { id: org, organization_id: org, name: "Organization one", role: "organization_admin", branch_ids: [] as string[] };
const snapshot = { subject: "current-subject", memberships: [membership, { ...membership, id: otherOrg, organization_id: otherOrg }] };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
type Noun = "branch" | "location";
const body = (noun: Noun) => noun === "branch" ? { name: "  Branch 001  ", code: "000B" } : { branch_id: branch, name: "  Shelf 001  ", kind: "shelf" };
const saved = (noun: Noun) => ({ id: savedID, ...(noun === "location" ? { organization_id: org } : {}), ...body(noun) });
function Controls() {
  const { setOrganizationId } = useOrganization();
  return <><button onClick={() => setOrganizationId(otherOrg)}>Other location tenant</button><button onClick={() => setOrganizationId(org)}>Original location tenant</button><button onClick={() => setOrganizationId("")}>Clear location tenant</button></>;
}
function Workspace() {
  const [shown, setShown] = useState(true);
  return <><button onClick={() => setShown((value) => !value)}>Toggle creation workspace</button>{shown && <><LocationCreation /><LocationDirectories /></>}</>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount(write: (noun: Noun, init: RequestInit) => Promise<Response> = async () => json({}, 503), access: unknown = snapshot, withSessionGate = false) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["me"], access);
  let nextAccess: unknown = access;
  let accessStatus = 200;
  let holdAccess = false;
  let releaseAccess!: (value?: unknown, status?: number) => void;
  let brokenBranches = false;
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/me")) {
      if (holdAccess) return new Promise<Response>((resolve) => { releaseAccess = (value = nextAccess, status = accessStatus) => { holdAccess = false; resolve(json(value, status)); }; });
      return json(nextAccess, accessStatus);
    }
    if (init?.method === "POST") return write(url.pathname.endsWith("/branches") ? "branch" : "location", init);
    if (url.pathname.endsWith("/branches")) return json({ items: brokenBranches ? null : [{ id: branch, name: "Main branch", code: "MAIN" }] });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  const workspace = <><Controls /><Workspace /></>;
  render(<QueryClientProvider client={client}><OrganizationContext>{withSessionGate ? <SessionGate>{workspace}</SessionGate> : workspace}</OrganizationContext></QueryClientProvider>);
  return { client, fetcher, setAccess: (value: unknown, status = 200) => { nextAccess = value; accessStatus = status; }, holdAccess: () => { holdAccess = true; }, releaseAccess: (value?: unknown, status?: number) => releaseAccess(value, status), breakChoices: (broken: boolean) => { brokenBranches = broken; } };
}
const form = (noun: Noun) => screen.getByRole("heading", { name: `Create ${noun}` }).closest("form")!;
async function fill(noun: Noun) {
  await screen.findByLabelText(noun === "branch" ? "Branch name" : "Location name");
  if (noun === "location") {
    await within(form("location")).findByRole("option", { name: "Main branch (MAIN)" });
    fireEvent.change(screen.getByLabelText("Branch"), { target: { value: branch } });
    fireEvent.change(screen.getByLabelText("Kind (shelf, backroom, warehouse)"), { target: { value: "shelf" } });
  } else fireEvent.change(screen.getByLabelText("Branch code"), { target: { value: "000B" } });
  fireEvent.change(screen.getByLabelText(noun === "branch" ? "Branch name" : "Location name"), { target: { value: noun === "branch" ? "  Branch 001  " : "  Shelf 001  " } });
}
function send(noun: Noun) { fireEvent.submit(form(noun)); }
const posts = (fetcher: ReturnType<typeof mount>["fetcher"]) => fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
const retry = (noun: Noun) => screen.findByRole("button", { name: `Retry same ${noun} creation` });

it.each<Noun>(["branch", "location"])("retries uncertain %s creation with exact original body/key and freezes the draft", async (noun) => {
  let count = 0;
  const { fetcher } = mount(async () => ++count === 1 ? json({}, 503) : json(saved(noun)));
  await fill(noun); send(noun);
  const retryButton = await retry(noun);
  expect(screen.getByLabelText(noun === "branch" ? "Branch name" : "Location name")).toBeDisabled();
  fireEvent.click(retryButton);
  await within(form(noun)).findByText("Creation confirmed by the server.");
  const [first, second] = posts(fetcher);
  expect(posts(fetcher)).toHaveLength(2);
  expect(JSON.parse(String(first[1]?.body))).toEqual(body(noun));
  expect(second[1]?.body).toBe(first[1]?.body);
  expect(new Headers(second[1]?.headers).get("Idempotency-Key")).toBe(new Headers(first[1]?.headers).get("Idempotency-Key"));
  expect(new Headers(second[1]?.headers).get("X-Organization-ID")).toBe(org);
});

it.each<Noun>(["branch", "location"])("retains %s request through remount and a later definitive rejection", async (noun) => {
  let count = 0;
  const { fetcher } = mount(async () => ++count === 1 ? json({}, 503) : count === 2 ? json({ error: { code: "validation_error" } }, 422) : json(saved(noun)));
  await fill(noun); send(noun); await retry(noun);
  fireEvent.click(screen.getByRole("button", { name: "Toggle creation workspace" }));
  fireEvent.click(screen.getByRole("button", { name: "Toggle creation workspace" }));
  const retryButton = await retry(noun);
  expect(screen.getByLabelText(noun === "branch" ? "Branch name" : "Location name")).toHaveValue(noun === "branch" ? "  Branch 001  " : "  Shelf 001  ");
  fireEvent.click(retryButton);
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  await waitFor(() => expect(screen.getByRole("button", { name: `Retry same ${noun} creation` })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: `Retry same ${noun} creation` }));
  await within(form(noun)).findByText("Creation confirmed by the server.");
  expect(new Set(posts(fetcher).map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"))).size).toBe(1);
});

it.each<Noun>(["branch", "location"])("serializes rapid %s submits and does not confirm a late response on a remounted controller", async (noun) => {
  let finish!: (value: Response) => void;
  let count = 0;
  const { fetcher } = mount(async () => ++count === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(saved(noun)));
  await fill(noun); send(noun); send(noun);
  await waitFor(() => expect(posts(fetcher)).toHaveLength(1));
  expect(screen.getByLabelText(noun === "branch" ? "Branch name" : "Location name")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Toggle creation workspace" }));
  fireEvent.click(screen.getByRole("button", { name: "Toggle creation workspace" }));
  await screen.findByLabelText(noun === "branch" ? "Branch name" : "Location name");
  send(noun);
  await act(async () => { finish(json(saved(noun))); });
  expect(screen.queryByText("Creation confirmed by the server.")).not.toBeInTheDocument();
  fireEvent.click(await retry(noun));
  await within(form(noun)).findByText("Creation confirmed by the server.");
  expect(posts(fetcher)).toHaveLength(2);
  expect(new Set(posts(fetcher).map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"))).size).toBe(1);
});

it.each<Noun>(["branch", "location"])("permits a corrected %s creation with a new key after the first definitive rejection", async (noun) => {
  let count = 0;
  const { fetcher } = mount(async (_noun, init) => ++count === 1 ? json({ error: { code: "validation_error" } }, 422) : json({ ...saved(noun), ...JSON.parse(String(init.body)) }));
  await fill(noun); send(noun);
  await within(form(noun)).findByText("The server rejected this creation. Correct the draft before trying again.");
  fireEvent.change(screen.getByLabelText(noun === "branch" ? "Branch name" : "Location name"), { target: { value: "Corrected name" } });
  send(noun);
  await within(form(noun)).findByText("Creation confirmed by the server.");
  const calls = posts(fetcher);
  expect(new Headers(calls[1][1]?.headers).get("Idempotency-Key")).not.toBe(new Headers(calls[0][1]?.headers).get("Idempotency-Key"));
  expect(JSON.parse(String(calls[1][1]?.body)).name).toBe("Corrected name");
});

for (const noun of ["branch", "location"] as const) {
  it.each([{}, { ...saved(noun), id: "invalid" }, { ...saved(noun), organization_id: otherOrg }, { ...saved(noun), name: "Unexpected name" }, { ...saved(noun), ...(noun === "branch" ? { code: "different" } : { branch_id: otherBranch }) }])(`retains ${noun} creation on an unconfirmed persisted response (%j)`, async (response) => {
    mount(async () => json(response)); await fill(noun); send(noun);
    await retry(noun);
    expect(screen.queryByText("Creation confirmed by the server.")).not.toBeInTheDocument();
    expect(screen.getByLabelText(noun === "branch" ? "Branch name" : "Location name")).toBeDisabled();
  });
}

it.each(["viewer", "purchasing_manager", "branch_manager", "inventory_operator"])("keeps creation unavailable to %s while directories remain readable", async (role) => {
  const { fetcher } = mount(undefined, { ...snapshot, memberships: [{ ...membership, role }] });
  await screen.findByRole("heading", { name: "Branches directory" });
  expect(screen.queryByLabelText("Branch name")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Location name")).not.toBeInTheDocument();
  expect(posts(fetcher)).toHaveLength(0);
});

it("checks live membership and branch restrictions at a batched submit boundary", async () => {
  const { client, fetcher } = mount(); await fill("location");
  const element = form("location");
  await act(async () => {
    client.setQueryData(["me"], { ...snapshot, memberships: [{ ...membership, branch_ids: [otherBranch] }] });
    fireEvent.submit(element);
  });
  expect(posts(fetcher)).toHaveLength(0);
});

it("keeps an uncertain location attempt with its original tenant across a tenant round trip", async () => {
  const { fetcher } = mount(); await fill("location"); send("location"); await retry("location");
  fireEvent.click(screen.getByRole("button", { name: "Other location tenant" }));
  await screen.findByLabelText("Location name");
  expect(screen.getByLabelText("Location name")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Original location tenant" }));
  fireEvent.click(await retry("location"));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2));
  expect(posts(fetcher).every(([, init]) => new Headers(init?.headers).get("X-Organization-ID") === org)).toBe(true);
  expect(new Set(posts(fetcher).map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"))).size).toBe(1);
});

it("does not confirm a late success after the actor changes", async () => {
  let finish!: (value: Response) => void;
  const { client } = mount(async () => new Promise<Response>((resolve) => { finish = resolve; }));
  await fill("branch"); send("branch"); await waitFor(() => expect(finish).toBeDefined());
  await act(async () => { client.setQueryData(["me"], { ...snapshot, subject: "other-subject" }); finish(json(saved("branch"))); });
  expect(screen.queryByText("Creation confirmed by the server.")).not.toBeInTheDocument();
  expect(await retry("branch")).toBeDisabled();
});

it("keeps mutation denial after failed access refresh and favorable cache replacement", async () => {
  let count = 0;
  const { client, fetcher, setAccess } = mount(async () => ++count === 1 ? json({}, 403) : json(saved("branch")), snapshot, true);
  await fill("branch"); send("branch");
  const refresh = await screen.findByRole("button", { name: "Refresh branch/location creation access" });
  setAccess({}, 503);
  fireEvent.click(refresh);
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("/me"), expect.anything()));
  expect(client.getQueryState(["me"])?.status).toBe("success");
  await act(async () => { client.setQueryData(["me"], snapshot); });
  expect(await retry("branch")).toBeDisabled();
  expect(posts(fetcher)).toHaveLength(1);
  setAccess(snapshot);
  fireEvent.click(screen.getByRole("button", { name: "Refresh branch/location creation access" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry same branch creation" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Retry same branch creation" }));
  await within(form("branch")).findByText("Creation confirmed by the server.");
  expect(new Set(posts(fetcher).map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"))).size).toBe(1);
});

it("does not let a late refresh from the previous actor overwrite current session authority", async () => {
  const { client, holdAccess, releaseAccess } = mount(async () => json({}, 403));
  await fill("branch"); send("branch");
  await screen.findByRole("button", { name: "Refresh branch/location creation access" });
  holdAccess();
  fireEvent.click(screen.getByRole("button", { name: "Refresh branch/location creation access" }));
  await waitFor(() => expect(typeof releaseAccess).toBe("function"));
  await act(async () => {
    client.setQueryData(["me"], { ...snapshot, subject: "new-subject" });
    releaseAccess(snapshot);
  });
  expect(client.getQueryData<{ subject?: string }>(["me"])?.subject).toBe("new-subject");
  expect(await retry("branch")).toBeDisabled();
});

it("keeps branch-choice read retry usable while an uncertain location creation is locked", async () => {
  const { client, breakChoices } = mount(); await fill("location"); send("location"); await retry("location");
  breakChoices(true);
  await act(async () => { await client.invalidateQueries({ queryKey: ["branches", org, "paginated"] }); });
  const readRetry = await within(form("location")).findByRole("button", { name: "Retry loading branches" });
  expect(readRetry).toBeEnabled();
  breakChoices(false);
  await userEvent.click(readRetry);
  await within(form("location")).findByRole("option", { name: "Main branch (MAIN)" });
  expect(screen.getByLabelText("Location name")).toHaveValue("  Shelf 001  ");
  expect(screen.getByLabelText("Location name")).toBeDisabled();
});
