import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { LocationCreation } from "./location-creation";

const organization = "00000000-0000-4000-8000-000000000001";
const branches = Array.from({ length: 101 }, (_, index) => ({ id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, name: `Branch ${index + 1}`, code: `B${index + 1}` }));
const json = (value: unknown) => new Response(JSON.stringify(value));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount(read: (offset: number) => unknown = (offset) => ({ items: branches.slice(offset, offset + 21) })) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["me"], { subject: "location-admin", memberships: [{ id: organization, organization_id: organization, name: "Saved organization", role: "organization_admin", branch_ids: [] }] });
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/branches")) return json(url.searchParams.get("limit") === "21" ? read(Number(url.searchParams.get("offset"))) : { items: branches.slice(0, 100) });
    if (url.pathname.endsWith("/locations") && init?.method === "POST") return json({ id: "20000000-0000-4000-8000-000000000001", organization_id: organization, ...JSON.parse(String(init.body)) });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><LocationCreation /></OrganizationContext></QueryClientProvider>);
  return fetcher;
}

it("loads branch 101 for location creation and submits its saved UUID with the untouched draft", async () => {
  const fetcher = mount();
  await screen.findByRole("option", { name: "Branch 1 (B1)" });
  fireEvent.change(screen.getByLabelText("Branch"), { target: { value: branches[0].id } });
  fireEvent.change(screen.getByLabelText("Location name"), { target: { value: "Shelf draft 001" } });
  fireEvent.change(screen.getByLabelText("Kind (shelf, backroom, warehouse)"), { target: { value: "shelf" } });
  for (const count of [40, 60, 80, 100, 101]) {
    fireEvent.click(await screen.findByRole("button", { name: "Load more branches" }));
    await screen.findByRole("option", { name: `Branch ${count} (B${count})` });
    expect(screen.getByLabelText("Branch")).toHaveValue(branches[0].id);
    expect(screen.getByLabelText("Location name")).toHaveValue("Shelf draft 001");
  }
  expect(screen.queryByRole("button", { name: "Load more branches" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Branch"), { target: { value: branches[100].id } });
  fireEvent.click(screen.getByRole("button", { name: "Create location" }));
  await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
  const post = fetcher.mock.calls.find(([, init]) => init?.method === "POST");
  expect(JSON.parse(String(post?.[1]?.body))).toEqual({ branch_id: "10000000-0000-4000-8000-000000000101", name: "Shelf draft 001", kind: "shelf" });
  expect(new Headers(post?.[1]?.headers).get("X-Organization-ID")).toBe(organization);
});

it.each([{ items: [{ ...branches[20], id: "invalid" }] }, { items: [{ ...branches[20], organization_id: "00000000-0000-4000-8000-000000000002" }] }])("recovers an invalid continuation without changing chosen branch or location draft (%j)", async (invalid) => {
  let broken = true;
  mount((offset) => offset > 0 && broken ? invalid : { items: branches.slice(offset, offset + 21) });
  await screen.findByRole("option", { name: "Branch 1 (B1)" });
  fireEvent.change(screen.getByLabelText("Branch"), { target: { value: branches[0].id } });
  fireEvent.change(screen.getByLabelText("Location name"), { target: { value: "Still draft" } });
  fireEvent.click(await screen.findByRole("button", { name: "Load more branches" }));
  const retry = await screen.findByRole("button", { name: "Retry loading more branches" });
  expect(screen.queryByRole("option", { name: "Branch 21 (B21)" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Branch")).toHaveValue(branches[0].id);
  broken = false;
  fireEvent.click(retry);
  await screen.findByRole("option", { name: "Branch 21 (B21)" });
  expect(screen.getByLabelText("Location name")).toHaveValue("Still draft");
  expect(screen.getByLabelText("Branch")).toHaveValue(branches[0].id);
});
