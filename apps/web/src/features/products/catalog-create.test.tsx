import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { Catalog } from "./catalog-page";
import { I18nProvider } from "../../i18n/provider";
import { LanguageSelect } from "../../i18n/language-select";

const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const id = "10000000-0000-4000-8000-000000000001";
const supplier = { id, organization_id: organization, name: "Saved supplier", lead_time_days: 0, created_at: "2026-10-22T08:00:00Z" };
const product = { id, organization_id: organization, sku: "APPLE", name: "Apples", unit: "each", safety_stock_milli: 1250, category_id: null, created_at: "2026-10-22T08:00:00Z" };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const failure = (status: number, code = "conflict") => json({ error: { code, message: "Private fixture diagnostic" } }, status);
type Noun = "product" | "supplier";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

function SwitchOrganization() {
  const { setOrganizationId } = useOrganization();
  return <><button onClick={() => setOrganizationId(otherOrganization)}>Other tenant</button><button onClick={() => setOrganizationId(organization)}>Original tenant</button></>;
}

function mount({ role = "organization_admin", write = async () => failure(503) }: { role?: string; write?: (options?: RequestInit) => Promise<Response> } = {}) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  let memberships: unknown = { items: [{ id: organization, role }, { id: otherOrganization, role }] };
  let membershipStatus = 200;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], memberships);
  const fetcher = vi.fn<typeof fetch>(async (input, options) => options?.method === "POST" ? write(options) : String(input).endsWith("/organizations") ? json(memberships, membershipStatus) : json({ items: [] }));
  vi.stubGlobal("fetch", fetcher);
  const tree = () => <I18nProvider initialLocale="en"><QueryClientProvider client={client}><MemoryRouter><OrganizationContext><LanguageSelect /><SwitchOrganization /><Catalog /></OrganizationContext></MemoryRouter></QueryClientProvider></I18nProvider>;
  const view = render(tree());
  return { fetcher, client, view, tree, setMembershipResponse: (value: unknown, status = 200) => { memberships = value; membershipStatus = status; } };
}

const writes = (fetcher: ReturnType<typeof mount>["fetcher"]) => fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
function dialogFor(noun: Noun) {
  const dialogName = `Add ${noun}`;
  if (!screen.queryByRole("dialog", { name: dialogName })?.hasAttribute("open")) fireEvent.click(screen.getByRole("button", { name: dialogName }));
  return within(screen.getByRole("dialog", { name: dialogName }));
}
function formFor(noun: Noun) { const dialog = dialogFor(noun); return within(dialog.getByRole("form", { name: `Create ${noun}` })); }
function fill(noun: Noun) {
  const form = formFor(noun);
  const values = noun === "product" ? [["SKU", "APPLE"], ["Product name", "Apples"], ["Unit", "each"], ["Safety stock (product units)", "1.25"]] : [["Supplier name", "Saved supplier"], ["Lead time (days)", "0"]];
  for (const [label, value] of values) fireEvent.change(form.getByLabelText(label), { target: { value } });
  return form;
}
function submit(noun: Noun) {
  const dialog = screen.getByRole("dialog", { name: `Add ${noun}` });
  fireEvent.submit(within(dialog).getByRole("form", { name: `Create ${noun}` }));
}

// A new key, unlocked uncertain draft, or accepting a malformed success can duplicate a saved catalog record.
it.each<Noun>(["product", "supplier"])("reconciles %s creation with the exact original body, tenant and key", async (noun) => {
  const { fetcher } = mount();
  const form = fill(noun); submit(noun);
  const retry = await dialogFor(noun).findByRole("button", { name: "Retry same creation" });
  expect(form.getByLabelText(noun === "product" ? "SKU" : "Supplier name")).toBeDisabled();
  fireEvent.click(retry);
  await waitFor(() => expect(writes(fetcher)).toHaveLength(2));
  const [first, second] = writes(fetcher);
  expect(first[0]).toBe(`/api/v1/${noun}s`);
  expect(first[1]?.body).toBe(noun === "product" ? '{"sku":"APPLE","name":"Apples","unit":"each","safety_stock_milli":1250}' : '{"name":"Saved supplier","lead_time_days":0}');
  expect(second[1]?.body).toBe(first[1]?.body);
  const headers = new Headers(first[1]?.headers);
  expect(headers.get("Idempotency-Key")).toMatch(/^[\da-f-]{36}$/);
  expect(new Headers(second[1]?.headers).get("Idempotency-Key")).toBe(headers.get("Idempotency-Key"));
  expect(new Headers(second[1]?.headers).get("X-Organization-ID")).toBe(organization);
  expect(screen.queryByText("Private fixture diagnostic")).not.toBeInTheDocument();
});

it("serializes rapid submissions and locks fields while the request is pending", async () => {
  let resolve!: (response: Response) => void;
  const { fetcher } = mount({ write: () => new Promise<Response>((done) => { resolve = done; }) });
  const form = fill("supplier"); submit("supplier"); submit("supplier");
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  expect(form.getByLabelText("Supplier name")).toBeDisabled();
  await act(async () => resolve(json(supplier)));
  await waitFor(() => expect(form.getByLabelText("Supplier name")).toHaveValue(""));
});

it.each(["viewer", "branch_manager", "inventory_operator"])("keeps creation unavailable to %s", async (role) => {
  const { fetcher } = mount({ role });
  await waitFor(() => expect(screen.getAllByText("Current catalog permission is required to create products and suppliers.")).toHaveLength(2));
  expect(screen.queryByRole("button", { name: "Create supplier" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Create product" })).not.toBeInTheDocument();
  expect(writes(fetcher)).toHaveLength(0);
});

it.each<Noun>(["product", "supplier"])("confirms validated %s responses and resets exact inputs to blank", async (noun) => {
  const { fetcher } = mount({ role: "purchasing_manager", write: async () => json(noun === "product" ? product : supplier) });
  const form = fill(noun); submit(noun);
  await form.findByText("Creation confirmed by the server.");
  expect(form.getByLabelText(noun === "product" ? "Safety stock (product units)" : "Lead time (days)")).toHaveValue("");
  expect(writes(fetcher)).toHaveLength(1);
});

it.each([{}, { ...supplier, organization_id: otherOrganization }, { ...supplier, lead_time_days: 1 }, { ...supplier, id: "invalid" }])("retains an unconfirmed supplier success %j", async (response) => {
  mount({ write: async () => json(response) }); fill("supplier"); submit("supplier");
  await dialogFor("supplier").findByRole("button", { name: "Retry same creation" });
  expect(formFor("supplier").getByLabelText("Supplier name")).toHaveValue("Saved supplier");
});

it("preserves uncertainty after a later conflict and across a route remount", async () => {
  let count = 0;
  const { fetcher, view, tree } = mount({ write: async () => ++count === 1 ? failure(503) : failure(409) });
  fill("supplier"); submit("supplier");
  await dialogFor("supplier").findByRole("button", { name: "Retry same creation" });
  view.unmount(); render(tree());
  fireEvent.click(await dialogFor("supplier").findByRole("button", { name: "Retry same creation" }));
  await waitFor(() => expect(writes(fetcher)).toHaveLength(2));
  expect(formFor("supplier").getByLabelText("Supplier name")).toBeDisabled();
  expect(new Headers(writes(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(writes(fetcher)[0][1]?.headers).get("Idempotency-Key"));
});

it.each([[409, "conflict"], [422, "validation_error"]] as const)("allows correction only after a definitive first %s", async (status, code) => {
  const { fetcher } = mount({ write: async () => failure(status, code) });
  const form = fill("supplier"); submit("supplier");
  await form.findByText("The server rejected this creation. Correct the draft before trying again.");
  expect(form.getByLabelText("Supplier name")).not.toBeDisabled();
  fireEvent.change(form.getByLabelText("Supplier name"), { target: { value: "Corrected supplier" } }); submit("supplier");
  await waitFor(() => expect(writes(fetcher)).toHaveLength(2));
  expect(new Headers(writes(fetcher)[1][1]?.headers).get("Idempotency-Key")).not.toBe(new Headers(writes(fetcher)[0][1]?.headers).get("Idempotency-Key"));
});

it("isolates tenant drafts and retains the original uncertain attempt after switching back", async () => {
  const { fetcher } = mount(); fill("supplier"); submit("supplier");
  await dialogFor("supplier").findByRole("button", { name: "Retry same creation" });
  fireEvent.click(screen.getByRole("button", { name: "Other tenant" }));
  expect(formFor("supplier").getByLabelText("Supplier name")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Original tenant" }));
  fireEvent.click(await dialogFor("supplier").findByRole("button", { name: "Retry same creation" }));
  await waitFor(() => expect(writes(fetcher)).toHaveLength(2));
  expect(new Headers(writes(fetcher)[1][1]?.headers).get("X-Organization-ID")).toBe(organization);
});

it("checks the current permission snapshot at the retry boundary", async () => {
  const { fetcher, client } = mount(); fill("supplier"); submit("supplier");
  const retry = await dialogFor("supplier").findByRole("button", { name: "Retry same creation" });
  act(() => { client.setQueryData(["organizations"], { items: [{ id: organization, role: "viewer" }] }); fireEvent.click(retry); });
  await screen.findAllByText("Current catalog permission is required to create products and suppliers.");
  expect(writes(fetcher)).toHaveLength(1);
});

it("quarantines server denial until explicit access refresh", async () => {
  const { fetcher } = mount({ write: async () => failure(403, "forbidden") }); fill("supplier"); submit("supplier");
  await screen.findAllByText("The server denied catalog creation. Refresh access before retrying.");
  expect(screen.queryByRole("button", { name: "Retry same creation" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Refresh catalog creation access" }));
  await screen.findByRole("heading", { name: "Add supplier" });
  fireEvent.click(await dialogFor("supplier").findByRole("button", { name: "Retry same creation" }));
  await waitFor(() => expect(writes(fetcher)).toHaveLength(2));
  expect(new Headers(writes(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(writes(fetcher)[0][1]?.headers).get("Idempotency-Key"));
});

it("retains a lost network response and translates recovery without changing the retry", async () => {
  const { fetcher } = mount({ write: async () => { throw new TypeError("Network unavailable"); } }); fill("supplier"); submit("supplier");
  await dialogFor("supplier").findByRole("button", { name: "Retry same creation" });
  fireEvent.click(screen.getByRole("button", { name: "TH" }));
  expect(screen.getByLabelText("ชื่อผู้จำหน่าย")).toHaveValue("Saved supplier");
  expect(screen.getByLabelText("ชื่อผู้จำหน่าย")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "ลองสร้างรายการเดิมอีกครั้ง" }));
  await waitFor(() => expect(writes(fetcher)).toHaveLength(2));
  expect(writes(fetcher)[1][1]?.body).toBe(writes(fetcher)[0][1]?.body);
  expect(new Headers(writes(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(writes(fetcher)[0][1]?.headers).get("Idempotency-Key"));
});

it("blocks a remounted form until the original request settles and reconciles its late success", async () => {
  let resolve!: (response: Response) => void;
  let count = 0;
  const { fetcher, view, tree } = mount({ write: async () => ++count === 1 ? new Promise<Response>((done) => { resolve = done; }) : json(supplier) });
  fill("supplier"); submit("supplier");
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  view.unmount(); render(tree());
  expect(formFor("supplier").getByLabelText("Supplier name")).toBeDisabled();
  expect(formFor("supplier").queryByRole("button", { name: "Retry same creation" })).not.toBeInTheDocument();
  await act(async () => resolve(json(supplier)));
  fireEvent.click(await dialogFor("supplier").findByRole("button", { name: "Retry same creation" }));
  await formFor("supplier").findByText("Creation confirmed by the server.");
  expect(writes(fetcher)).toHaveLength(2);
  expect(new Headers(writes(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(writes(fetcher)[0][1]?.headers).get("Idempotency-Key"));
});

it("keeps a late success out of another tenant and reconciles when returning", async () => {
  let resolve!: (response: Response) => void;
  const { fetcher } = mount({ write: () => new Promise<Response>((done) => { resolve = done; }) });
  fill("supplier"); submit("supplier");
  await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "Other tenant" }));
  fireEvent.change(formFor("supplier").getByLabelText("Supplier name"), { target: { value: "Other tenant draft" } });
  await act(async () => resolve(json(supplier)));
  expect(formFor("supplier").getByLabelText("Supplier name")).toHaveValue("Other tenant draft");
  expect(formFor("supplier").queryByText("Creation confirmed by the server.")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Original tenant" }));
  await dialogFor("supplier").findByRole("button", { name: "Retry same creation" });
  expect(formFor("supplier").getByLabelText("Supplier name")).toHaveValue("Saved supplier");
});

it("fails closed on ambiguous or malformed membership snapshots", async () => {
  const { client, fetcher } = mount();
  act(() => { client.setQueryData(["organizations"], { items: [{ id: organization, role: "organization_admin" }, { id: organization, role: "viewer" }] }); });
  await screen.findAllByText("Current catalog permission is required to create products and suppliers.");
  expect(screen.queryByRole("button", { name: "Create supplier" })).not.toBeInTheDocument();
  act(() => { client.setQueryData(["organizations"], { items: [{ id: "invalid", role: "organization_admin" }] }); });
  expect(screen.queryByRole("button", { name: "Create product" })).not.toBeInTheDocument();
  expect(writes(fetcher)).toHaveLength(0);
});

it("requires idle current permission reads before retry and preserves its attempt through refetch", async () => {
  const { fetcher, client } = mount(); fill("supplier"); submit("supplier");
  const retry = await dialogFor("supplier").findByRole("button", { name: "Retry same creation" });
  let resolve!: (value: unknown) => void;
  let pending!: Promise<unknown>;
  act(() => {
    pending = client.fetchQuery({ queryKey: ["organizations"], staleTime: 0, queryFn: () => new Promise((done) => { resolve = done; }) });
    fireEvent.click(retry);
  });
  await screen.findAllByText("Checking catalog permissions…");
  expect(writes(fetcher)).toHaveLength(1);
  await act(async () => { resolve({ items: [{ id: organization, role: "organization_admin" }] }); await pending; });
  await screen.findByRole("heading", { name: "Add supplier" });
  fireEvent.click(await dialogFor("supplier").findByRole("button", { name: "Retry same creation" }));
  await waitFor(() => expect(writes(fetcher)).toHaveLength(2));
  expect(new Headers(writes(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(writes(fetcher)[0][1]?.headers).get("Idempotency-Key"));
});

for (const noun of ["product", "supplier"] as const) {
  it.each([
    { items: [] },
    { items: [{ id: organization, role: "viewer" }] },
    { items: [{ id: organization, role: "organization_admin" }, { id: organization, role: "viewer" }] },
  ])(`retains original ${noun} creation if current authority changes before success notification (%j)`, async (snapshot) => {
    let count = 0;
    const result = mount({ write: async () => {
      if (++count === 1) client.setQueryData(["organizations"], snapshot);
      return json(noun === "product" ? product : supplier);
    } });
    const client = result.client;
    fill(noun); submit(noun);
    await screen.findAllByText("Current catalog permission is required to create products and suppliers.");
    await act(async () => { client.setQueryData(["organizations"], { items: [{ id: organization, role: "organization_admin" }] }); });
    await screen.findByRole("heading", { name: `Add ${noun}` });
    fireEvent.click(await dialogFor(noun).findByRole("button", { name: "Retry same creation" }));
    await formFor(noun).findByText("Creation confirmed by the server.");
    expect(writes(result.fetcher)).toHaveLength(2);
    expect(writes(result.fetcher)[1][1]?.body).toBe(writes(result.fetcher)[0][1]?.body);
    expect(new Headers(writes(result.fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(writes(result.fetcher)[0][1]?.headers).get("Idempotency-Key"));
  });

  it.each([
    [{ error: { code: "request_failed" } }, 503],
    [{ items: [{ id: organization, role: "organization_admin" }, { id: organization, role: "viewer" }] }, 200],
    [{ items: [{ id: organization, role: "viewer" }] }, 200],
  ] as const)(`keeps ${noun} creation denial through unsuccessful fresh access and later cache update (%j, %s)`, async (response, status) => {
    let count = 0;
    const { client, fetcher, setMembershipResponse } = mount({ write: async () => ++count === 1 ? failure(403, "forbidden") : json(noun === "product" ? product : supplier) });
    fill(noun); submit(noun);
    await screen.findAllByText("The server denied catalog creation. Refresh access before retrying.");
    setMembershipResponse(response, status);
    fireEvent.click(screen.getByRole("button", { name: "Refresh catalog creation access" }));
    await waitFor(() => {
      const state = client.getQueryState(["organizations"]);
      expect(state?.fetchStatus).toBe("idle");
      if (status === 503) expect(state?.status).toBe("error"); else expect(state?.data).toEqual(response);
    });
    await act(async () => { client.setQueryData(["organizations"], { items: [{ id: organization, role: "organization_admin" }] }); });
    expect((await screen.findAllByText("The server denied catalog creation. Refresh access before retrying."))[0]).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: `Create ${noun}` })).not.toBeInTheDocument();
    setMembershipResponse({ items: [{ id: organization, role: "organization_admin" }] });
    fireEvent.click(screen.getByRole("button", { name: "Refresh catalog creation access" }));
    await screen.findByRole("heading", { name: `Add ${noun}` });
    fireEvent.click(await dialogFor(noun).findByRole("button", { name: "Retry same creation" }));
    await formFor(noun).findByText("Creation confirmed by the server.");
    expect(writes(fetcher)).toHaveLength(2);
    expect(new Headers(writes(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(writes(fetcher)[0][1]?.headers).get("Idempotency-Key"));
  });
}

