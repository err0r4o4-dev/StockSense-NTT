import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { SupplierDetails } from "./supplier-details";

const organizationOne = "00000000-0000-4000-8000-000000000001";
const organizationTwo = "00000000-0000-4000-8000-000000000002";
const supplier = { id: "10000000-0000-4000-8000-000000000001", organization_id: organizationOne, created_at: "2026-10-22T08:00:00Z", name: "Farm", lead_time_days: 2 };

function mount(canWrite = true, conflict = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: organizationOne, role: canWrite ? "organization_admin" : "viewer" }, { id: organizationTwo, role: canWrite ? "organization_admin" : "viewer" }] });
  const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => new Response(JSON.stringify(init?.method === "PATCH" ? conflict ? { error: { code: "conflict", message: "Supplier details changed. Reload the current details before saving again." } } : { ...supplier, name: "Revised farm", lead_time_days: 4 } : { ...supplier, organization_id: new Headers(init?.headers).get("X-Organization-ID") }), { status: init?.method === "PATCH" && conflict ? 409 : 200, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetch);
  const component = (organizationId: string) => <QueryClientProvider client={client}><SupplierDetails key={organizationId} organizationId={organizationId} supplierID={supplier.id} canWrite={canWrite} /></QueryClientProvider>;
  const view = render(component(organizationOne));
  return { fetch, switchTenant: () => view.rerender(component(organizationTwo)) };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("saves supplier changes with the exact original snapshot and tenant", async () => {
  const { fetch } = mount();
  await userEvent.click(await screen.findByRole("button", { name: "Edit supplier details" }));
  await userEvent.clear(screen.getByLabelText("Supplier display name"));
  await userEvent.type(screen.getByLabelText("Supplier display name"), "Revised farm");
  await userEvent.clear(screen.getByLabelText("Supplier lead time (days)"));
  await userEvent.type(screen.getByLabelText("Supplier lead time (days)"), "4");
  await userEvent.click(screen.getByRole("button", { name: "Save supplier details" }));
  await screen.findByText("Supplier details saved.");
  const request = fetch.mock.calls.find(([, init]) => init?.method === "PATCH");
  expect(JSON.parse(request![1]!.body as string)).toEqual({ name: "Revised farm", lead_time_days: 4, expected_name: "Farm", expected_lead_time_days: 2 });
  expect((request![1]!.headers as Headers).get("X-Organization-ID")).toBe(organizationOne);
});

it("retains stale drafts on conflict until an explicit reload", async () => {
  const { fetch } = mount(true, true);
  await userEvent.click(await screen.findByRole("button", { name: "Edit supplier details" }));
  await userEvent.type(screen.getByLabelText("Supplier display name"), " draft");
  await userEvent.click(screen.getByRole("button", { name: "Save supplier details" }));
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Supplier display name")).toHaveValue("Farm draft");
  await userEvent.click(screen.getByRole("button", { name: "Reload latest supplier details" }));
  await screen.findByRole("button", { name: "Edit supplier details" });
  expect(fetch.mock.calls.filter(([, init]) => init?.method !== "PATCH").length).toBeGreaterThan(1);
});

it("provides read-only details without maintenance controls", async () => {
  mount(false);
  await screen.findByText("Farm · lead time 2 days");
  expect(screen.queryByRole("button", { name: "Edit supplier details" })).not.toBeInTheDocument();
});

it("rejects decimal lead times without sending a patch", async () => {
  const { fetch } = mount();
  await userEvent.click(await screen.findByRole("button", { name: "Edit supplier details" }));
  await userEvent.clear(screen.getByLabelText("Supplier lead time (days)"));
  await userEvent.type(screen.getByLabelText("Supplier lead time (days)"), "1.5");
  await userEvent.click(screen.getByRole("button", { name: "Save supplier details" }));
  await waitFor(() => expect(screen.getByLabelText("Supplier lead time (days)")).toHaveAttribute("aria-invalid", "true"));
  expect(fetch.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
});

it("discards another tenant's supplier draft", async () => {
  const { switchTenant } = mount();
  await userEvent.click(await screen.findByRole("button", { name: "Edit supplier details" }));
  await userEvent.type(screen.getByLabelText("Supplier display name"), " secret draft");
  switchTenant();
  await screen.findByRole("button", { name: "Edit supplier details" });
  expect(screen.queryByLabelText("Supplier display name")).not.toBeInTheDocument();
});

it.each(["1e", "000000000000000000000000000000001"])("retains and rejects raw lead time %s", async (value) => {
  const { fetch } = mount();
  await userEvent.click(await screen.findByRole("button", { name: "Edit supplier details" }));
  const input = screen.getByLabelText("Supplier lead time (days)");
  fireEvent.change(input, { target: { value } });
  await userEvent.click(screen.getByRole("button", { name: "Save supplier details" }));
  await waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
  expect(input).toHaveValue(value);
  expect(fetch.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
});

it.each(["0", "365", "0004"])("sends exact supplier lead time %s with its original snapshot", async (value) => {
  const { fetch } = mount(true, true);
  await userEvent.click(await screen.findByRole("button", { name: "Edit supplier details" }));
  const input = screen.getByLabelText("Supplier lead time (days)");
  fireEvent.change(input, { target: { value } });
  await userEvent.click(screen.getByRole("button", { name: "Save supplier details" }));
  await screen.findByRole("alert");
  expect(input).toHaveValue(value);
  const request = fetch.mock.calls.find(([, init]) => init?.method === "PATCH")!;
  expect(JSON.parse(String(request[1]?.body))).toEqual({ name: supplier.name, lead_time_days: Number(value), expected_name: supplier.name, expected_lead_time_days: supplier.lead_time_days });
});
