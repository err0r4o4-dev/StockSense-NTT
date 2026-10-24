import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { ProductMetadata } from "./product-metadata";
import { CatalogCategoryFilter } from "./catalog-category-filter";

const org = "00000000-0000-4000-8000-000000000001";
const otherOrg = "00000000-0000-4000-8000-000000000002";
const category = "20000000-0000-4000-8000-000000000001";
const otherCategory = "20000000-0000-4000-8000-000000000002";
const createdCategory = "20000000-0000-4000-8000-000000000003";
const timestamp = "2026-10-22T08:00:00Z";
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const definitions = [
  { operation: "create", label: "New category", button: "Add category", retry: "Retry same category creation", method: "POST", endpoint: "/api/v1/product-categories", savedID: createdCategory },
  { operation: "rename", label: "Rename category", button: "Save category name", retry: "Retry same category rename", method: "PATCH", endpoint: `/api/v1/product-categories/${category}`, savedID: category },
] as const;
type Definition = typeof definitions[number];
const saved = (def: Definition) => ({ id: def.savedID, organization_id: org, name: "Dry storage", created_at: timestamp, updated_at: timestamp });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function Workspace() {
  const { setOrganizationId } = useOrganization();
  const [visible, setVisible] = useState(true);
  return <><button onClick={() => setVisible((value) => !value)}>Toggle metadata</button><button onClick={() => setOrganizationId(otherOrg)}>Other tenant</button><button onClick={() => setOrganizationId(org)}>Original tenant</button>{visible && <ProductMetadata />}</>;
}
async function mount(write: (init: RequestInit) => Promise<Response>, options: { filter?: boolean; readCategories?: () => unknown[] } = {}) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  let memberships: unknown = { items: [{ id: org, role: "organization_admin" }, { id: otherOrg, role: "purchasing_manager" }] };
  let membershipStatus = 200;
  client.setQueryData(["organizations"], memberships);
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (init?.method === "POST" || init?.method === "PATCH") return write(init);
    if (url.pathname.endsWith("/organizations")) return json(memberships, membershipStatus);
    if (url.pathname.endsWith("/product-categories")) {
      const requestedOrg = new Headers(init?.headers).get("X-Organization-ID");
      return json({ items: options.readCategories?.() ?? [{ id: category, organization_id: requestedOrg, name: "Pantry", created_at: timestamp, updated_at: timestamp }, { id: otherCategory, organization_id: requestedOrg, name: "Chilled", created_at: timestamp, updated_at: timestamp }] });
    }
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><Workspace />{options.filter && <CatalogCategoryFilter organizationId={org} value="" onChange={() => {}} />}</OrganizationContext></QueryClientProvider>);
  await within(screen.getByRole("region", { name: "Product metadata" })).findByText("Pantry");
  return { client, fetcher, setMembershipResponse: (value: unknown, status = 200) => { memberships = value; membershipStatus = status; } };
}
function prepare(def: Definition) {
  if (def.operation === "rename") fireEvent.click(within(within(screen.getByRole("region", { name: "Product metadata" })).getByText("Pantry").closest("li")!).getByRole("button", { name: "Rename category" }));
  else if (!screen.queryByRole("dialog", { name: "Add category" })) fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  fireEvent.change(screen.getByLabelText(def.label), { target: { value: " Dry storage " } });
}
function submit(def: Definition) { fireEvent.submit(screen.getByRole("form", { name: def.button })); }
const writes = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => fetcher.mock.calls.filter(([, init]) => init?.method === "POST" || init?.method === "PATCH");
const key = (init: RequestInit | undefined) => new Headers(init?.headers).get("Idempotency-Key");

for (const def of definitions) {
  it(`keeps immutable category ${def.operation} body/key and raw draft after remount and changed saved names`, async () => {
    let count = 0;
    const { client, fetcher } = await mount(async () => ++count === 1 ? json({}, 503) : json(saved(def)));
    prepare(def); submit(def);
    await screen.findByRole("button", { name: def.retry });
    expect(screen.getByLabelText(def.label)).toBeDisabled();
    if (def.operation === "create") expect(screen.getAllByRole("button", { name: "Add category" }).some((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getAllByRole("button", { name: "Rename category" }).every((button) => button.hasAttribute("disabled"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Toggle metadata" }));
    fireEvent.click(screen.getByRole("button", { name: "Toggle metadata" }));
    expect(await screen.findByLabelText(def.label)).toHaveValue(" Dry storage ");
    await act(async () => { client.setQueryData(["product-metadata-categories", org, 0], { items: [{ id: category, organization_id: org, name: "Remote name", created_at: timestamp, updated_at: timestamp }] }); });
    await screen.findByRole("button", { name: def.retry });
    await waitFor(() => expect(screen.getByRole("button", { name: def.retry })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: def.retry }));
    await screen.findByText("Saved. The server returned the persisted metadata.");
    expect(writes(fetcher)).toHaveLength(2);
    expect(writes(fetcher)[0][0]).toBe(def.endpoint);
    expect(writes(fetcher)[1][0]).toBe(def.endpoint);
    expect(writes(fetcher)[0][1]?.method).toBe(def.method);
    expect(writes(fetcher)[0][1]?.body).toBe('{"name":"Dry storage"}');
    expect(writes(fetcher)[1][1]?.body).toBe(writes(fetcher)[0][1]?.body);
    expect(key(writes(fetcher)[0][1])).toMatch(/^[0-9a-f-]{36}$/);
    expect(key(writes(fetcher)[1][1])).toBe(key(writes(fetcher)[0][1]));
    expect(screen.getByLabelText("New category")).toHaveValue("");
    if (def.operation === "rename") expect(screen.queryByLabelText("Rename category")).not.toBeInTheDocument();
  });

  it(`serializes pending category ${def.operation} across workspace remounts and reconciles late success`, async () => {
    let finish!: (response: Response) => void;
    let count = 0;
    const { fetcher } = await mount(async () => ++count === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(saved(def)));
    prepare(def); submit(def);
    await waitFor(() => expect(finish).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "Toggle metadata" }));
    fireEvent.click(screen.getByRole("button", { name: "Toggle metadata" }));
    expect(await screen.findByLabelText(def.label)).toBeDisabled();
    submit(def);
    expect(writes(fetcher)).toHaveLength(1);
    await act(async () => { finish(json(saved(def))); });
    expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: def.retry }));
    await screen.findByText("Saved. The server returned the persisted metadata.");
    expect(writes(fetcher)).toHaveLength(2);
    expect(key(writes(fetcher)[1][1])).toBe(key(writes(fetcher)[0][1]));
  });

  it.each([{}, { organization_id: otherOrg }, { id: "bad" }, { name: "Other name" }, { name: " Dry storage " }, { created_at: "yesterday" }, { updated_at: "tomorrow" }])(`does not confirm unmatched category ${def.operation} response %j`, async (override) => {
    await mount(async () => json(Object.keys(override).length ? { ...saved(def), ...override } : {}));
    prepare(def); submit(def);
    await screen.findByRole("button", { name: def.retry });
    expect(screen.getByLabelText(def.label)).toHaveValue(" Dry storage ");
    expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
  });

  it.each([401, 403])(`quarantines category ${def.operation} denial until explicit authorized refresh (%s)`, async (status) => {
    let count = 0;
    const { fetcher } = await mount(async () => ++count === 1 ? json({ error: { code: "forbidden", message: "Private diagnostic" } }, status) : json(saved(def)));
    prepare(def); submit(def);
    const retry = await screen.findByRole("button", { name: def.retry });
    expect(retry).toBeDisabled();
    expect(screen.queryByText("Private diagnostic")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh category management access" }));
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);
    await screen.findByText("Saved. The server returned the persisted metadata.");
    expect(key(writes(fetcher)[1][1])).toBe(key(writes(fetcher)[0][1]));
  });

  it.each([[409, "conflict"], [422, "validation_error"]] as const)(`permits corrected category ${def.operation} only after a first definite rejection (%s)`, async (status, code) => {
    let count = 0;
    const { fetcher } = await mount(async () => ++count === 1 || count === 3 ? json({ error: { code } }, status) : json({}, 503));
    prepare(def); submit(def);
    await waitFor(() => expect(writes(fetcher)).toHaveLength(1));
    await waitFor(() => expect(screen.getByLabelText(def.label)).toBeEnabled());
    fireEvent.change(screen.getByLabelText(def.label), { target: { value: "Corrected name" } });
    submit(def);
    fireEvent.click(await screen.findByRole("button", { name: def.retry }));
    await waitFor(() => expect(writes(fetcher)).toHaveLength(3));
    expect(screen.getByLabelText(def.label)).toBeDisabled();
    expect(writes(fetcher)[1][1]?.body).toBe('{"name":"Corrected name"}');
    expect(key(writes(fetcher)[1][1])).not.toBe(key(writes(fetcher)[0][1]));
    expect(key(writes(fetcher)[2][1])).toBe(key(writes(fetcher)[1][1]));
  });

  it(`rechecks unambiguous current authority at category ${def.operation} send boundary`, async () => {
    const { client, fetcher } = await mount(async () => json(saved(def)));
    prepare(def);
    act(() => {
      client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }, { id: org, role: "viewer" }] });
      fireEvent.submit(screen.getByRole("form", { name: def.button }));
    });
    await waitFor(() => expect(screen.getAllByRole("button", { name: def.button }).some((button) => (button as HTMLButtonElement).disabled)).toBe(true));
    expect(writes(fetcher)).toHaveLength(0);
  });

  it(`retains category ${def.operation} after authority changes before confirmation`, async () => {
    let count = 0;
    const result = await mount(async () => {
      if (++count === 1) client.setQueryData(["organizations"], { items: [] });
      return json(saved(def));
    });
    const client = result.client;
    prepare(def); submit(def);
    await screen.findByText("Current catalog permission is required to manage categories.");
    await act(async () => { client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }] }); });
    await screen.findByRole("button", { name: def.retry });
    await waitFor(() => expect(screen.getByRole("button", { name: def.retry })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: def.retry }));
    await screen.findByText("Saved. The server returned the persisted metadata.");
    expect(writes(result.fetcher)).toHaveLength(2);
    expect(key(writes(result.fetcher)[1][1])).toBe(key(writes(result.fetcher)[0][1]));
  });

  it(`isolates the category ${def.operation} attempt across tenants and restores its original retry`, async () => {
    const { fetcher } = await mount(async () => json({}, 503));
    prepare(def); submit(def);
    await screen.findByRole("button", { name: def.retry });
    fireEvent.click(screen.getByRole("button", { name: "Other tenant" }));
    expect(await screen.findByLabelText("New category")).toHaveValue("");
    expect(screen.queryByLabelText("Rename category")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: def.retry })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Original tenant" }));
    fireEvent.click(await screen.findByRole("button", { name: def.retry }));
    await waitFor(() => expect(writes(fetcher)).toHaveLength(2));
    expect(new Headers(writes(fetcher)[1][1]?.headers).get("X-Organization-ID")).toBe(org);
    expect(key(writes(fetcher)[1][1])).toBe(key(writes(fetcher)[0][1]));
  });
}

it("rejects a category rename confirmation for another UUID", async () => {
  await mount(async () => json({ ...saved(definitions[1]), id: otherCategory }));
  prepare(definitions[1]); submit(definitions[1]);
  await screen.findByRole("button", { name: definitions[1].retry });
  expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
});

it.each(definitions)("refreshes directory and shared category choices after confirmed $operation without invalidating another tenant", async (def) => {
  let changed = false;
  const before = { id: category, organization_id: org, name: "Pantry", created_at: timestamp, updated_at: timestamp };
  const after = saved(def);
  const { client } = await mount(async () => { changed = true; return json(after); }, { filter: true, readCategories: () => !changed ? [before] : def.operation === "create" ? [before, after] : [after] });
  const choices = within(screen.getByLabelText("Filter products by category"));
  await choices.findByRole("option", { name: "Pantry" });
  client.setQueryData(["product-categories", org, "paginated"], { pages: [{ items: [before] }], pageParams: [0] });
  client.setQueryData(["product-categories", otherOrg, "directory-filter", 0], { items: [{ ...before, organization_id: otherOrg }] });
  prepare(def); submit(def);
  await screen.findByText("Saved. The server returned the persisted metadata.");
  expect(await choices.findByRole("option", { name: "Dry storage" })).toHaveValue(def.savedID);
  if (def.operation === "rename") expect(choices.queryByRole("option", { name: "Pantry" })).not.toBeInTheDocument();
  expect(client.getQueryState(["product-categories", org, "paginated"])?.isInvalidated).toBe(true);
  expect(client.getQueryState(["product-categories", otherOrg, "directory-filter", 0])?.isInvalidated).toBe(false);
});
