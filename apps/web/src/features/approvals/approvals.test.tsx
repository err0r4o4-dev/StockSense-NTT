import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { Approvals } from "./approvals";
import { PurchaseRevisions } from "./purchase-revisions";

function active() { const dialogs = screen.queryAllByRole("dialog"); return dialogs.length ? within(dialogs[dialogs.length - 1]) : screen; }

const organization = "00000000-0000-4000-8000-000000000001";
const orderId = "00000000-0000-4000-8000-000000000002";
const productId = "00000000-0000-4000-8000-000000000003";
const locationId = "00000000-0000-4000-8000-000000000004";
const supplierId = "00000000-0000-4000-8000-000000000005";
const order = {
  id: orderId, supplier_id: supplierId, supplier_name: "North Foods", location_id: locationId,
  location_name: "Central backroom", status: "pending_approval", version: 3,
  total_minor: 500, currency: "THB", expected_date: "2026-11-20", approval_step_index: 0,
  approval_steps: [{ approver_role: "branch_manager", allow_self_approval: false }],
  approval_expires_at: "2099-11-20T12:00:00Z",
  items: [{ product_id: productId, quantity_milli: 2000, unit_cost_minor: 250 }],
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function SwitchTenant() {
  const { setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId("00000000-0000-4000-8000-000000000099")}>Switch tenant</button>;
}

function mount(content = <Approvals />, role = "organization_admin", currency?: string) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, name: "North", role, ...(currency ? { currency } : {}) }] });
  render(<QueryClientProvider client={client}><OrganizationContext><SwitchTenant />{content}</OrganizationContext></QueryClientProvider>);
  return client;
}
function mountPolicies(role = "organization_admin") { return mount(<Approvals />, role, "THB"); }

function respond(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

function apiMock(handle?: (url: string, options?: RequestInit) => Response | undefined) {
  const fetcher = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    const url = String(input);
    const custom = handle?.(url, options);
    if (custom) return custom;
    if (url.includes("/purchase-orders?")) return respond({ items: [order], next_offset: null });
    if (url.includes("/approval-policies?")) return respond({ items: [], next_offset: null });
    if (url.includes("/approvals?")) return respond({ items: [], next_offset: null });
    if (url.includes("/branches")) return respond({ items: [] });
    if (url.includes("/products?")) return respond({ items: [{ id: productId, name: "Rice", sku: "RICE" }, { id: supplierId, name: "Second product" }] });
    if (url.includes("/product-categories")) return respond({ items: [] });
    if (new URL(url, "http://localhost").pathname.endsWith("/suppliers")) return respond({ items: [{ id: supplierId, name: "North Foods" }] });
    if (new URL(url, "http://localhost").pathname.endsWith("/locations")) return respond({ items: [{ id: locationId, name: "Central backroom" }] });
    throw new Error(`Unexpected request ${options?.method ?? "GET"} ${url}`);
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

it("requests pending orders server-side and follows the returned pagination cursor", async () => {
  const fetcher = apiMock((url) => {
    if (url.includes("/purchase-orders?") && url.includes("offset=20")) return respond({ items: [{ ...order, id: productId, supplier_name: "Older pending order" }], next_offset: null });
    if (url.includes("/purchase-orders?")) return respond({ items: [order], next_offset: 20 });
  });
  mount();
  expect(await screen.findByRole("button", { name: "Review North Foods" })).toBeVisible();
  expect(fetcher.mock.calls[0][0]).toBe("/api/v1/purchase-orders?status=pending_approval&limit=20&offset=0");
  expect(new Headers(fetcher.mock.calls[0][1]?.headers).get("X-Organization-ID")).toBe(organization);
  await userEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(await screen.findByRole("button", { name: "Review Older pending order" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Previous page" }));
  expect(await screen.findByRole("button", { name: "Review North Foods" })).toBeVisible();
});

it("requires a changes reason and sends the reviewed version and step, retaining conflicts", async () => {
  const fetcher = apiMock((url) => url.endsWith("/request-changes")
    ? respond({ error: { code: "conflict", message: "Approval request changed. Refresh orders." } }, 409) : undefined);
  mount();
  await userEvent.click(await screen.findByRole("button", { name: "Review North Foods" }));
  expect(screen.getByRole("dialog", { name: "Review order" })).toBeVisible();
  await userEvent.selectOptions(active().getByLabelText("Decision"), "request-changes");
  await userEvent.click(screen.getByRole("button", { name: "Record decision" }));
  expect(await screen.findByText("Explain the requested changes.")).toBeVisible();
  expect(active().getByLabelText("Decision reason")).toHaveAttribute("aria-invalid", "true");
  expect(active().getByLabelText("Decision reason")).toHaveAccessibleDescription("Explain the requested changes.");
  expect(fetcher.mock.calls.some(([url]) => String(url).endsWith("/request-changes"))).toBe(false);
  await userEvent.type(active().getByLabelText("Decision reason"), "Reduce quantity before ordering.");
  await userEvent.click(screen.getByRole("button", { name: "Record decision" }));
  expect(await screen.findByText("This record has changed. Refresh its saved state before trying again.")).toBeVisible();
  expect(active().getByLabelText("Decision reason")).toHaveValue("Reduce quantity before ordering.");
  const request = fetcher.mock.calls.find(([url]) => String(url).endsWith("/request-changes"))!;
  expect(JSON.parse(String(request[1]?.body))).toEqual({ reason: "Reduce quantity before ordering.", version: 3, step_index: 0 });
});

it("shows order-specific history including version, actor and reason without mixing other orders", async () => {
  const fetcher = apiMock((url) => url.includes("/approvals?") ? respond({ items: [{
    id: "history", purchase_order_id: orderId, actor: "manager-subject", decision: "request_changes",
    document_version: 2, step_index: 0, reason: "Missing pack quantities", created_at: "2026-10-20T08:00:00Z",
  }], next_offset: null }) : undefined);
  mount();
  await userEvent.click(await screen.findByRole("button", { name: "Review North Foods" }));
  expect(await screen.findByText("Missing pack quantities")).toBeVisible();
  expect(screen.getByText("manager-subject")).toBeVisible();
  expect(screen.getByText(/Version 2/)).toBeVisible();
  expect(fetcher.mock.calls.some(([url]) => String(url) === `/api/v1/approvals?purchase_order_id=${orderId}&limit=20&offset=0`)).toBe(true);
});

it("creates an ordered policy with explicit self-approval settings and server monetary units", async () => {
  const fetcher = apiMock((url, options) => url.endsWith("/approval-policies") && options?.method === "POST" ? respond({ id: "policy" }) : undefined);
  mountPolicies();
  await userEvent.click(screen.getByRole("button", { name: "Policies" }));
  await userEvent.click(screen.getByRole("button", { name: "Create approval policy" }));
  await userEvent.type(active().getByLabelText("Policy name"), "Branch review then purchasing");
  await userEvent.clear(active().getByLabelText("Minimum amount (THB)"));
  await userEvent.type(active().getByLabelText("Minimum amount (THB)"), "125");
  await userEvent.click(screen.getByRole("button", { name: "Add approval step" }));
  await userEvent.selectOptions(active().getByLabelText("Approver role 2"), "purchasing_manager");
  await userEvent.click(screen.getByRole("button", { name: "Create approval policy" }));
  expect(await screen.findByText("Approval policy created.")).toBeVisible();
  const request = fetcher.mock.calls.find(([url, options]) => String(url).endsWith("/approval-policies") && options?.method === "POST")!;
  expect(JSON.parse(String(request[1]?.body))).toEqual({
    name: "Branch review then purchasing", min_amount_minor: 12500, branch_id: null,
    category_id: null, risk_level: null,
    expires_after_hours: 24, require_distinct_approvers: true,
    steps: [{ approver_role: "branch_manager", allow_self_approval: false }, { approver_role: "purchasing_manager", allow_self_approval: false }],
  });
});

it.each([
  ["Minimum amount (THB)", "90000000000000.01", "Enter an exact amount within the supported range."],
  ["Minimum amount (THB)", "1e3", "Enter an exact amount within the supported range."],
  ["Minimum amount (THB)", "", "Enter an exact amount within the supported range."],
  ["Minimum amount (THB)", "000000000000000000000000000000001", "Enter an exact amount within the supported range."],
  ["Minimum amount (THB)", "9000000000000001", "Enter an exact amount within the supported range."],
  ["Minimum amount (THB)", "9007199254740993", "Enter an exact amount within the supported range."],
  ["Minimum amount (THB)", "-1", "Enter an exact amount within the supported range."],
  ["Minimum amount (THB)", "1.001", "Enter an exact amount within the supported range."],
  ["Expires after (hours)", "719.99999999999999", "Enter a whole number from 1 to 720."],
  ["Expires after (hours)", "1e2", "Enter a whole number from 1 to 720."],
  ["Expires after (hours)", "0", "Enter a whole number from 1 to 720."],
  ["Expires after (hours)", "721", "Enter a whole number from 1 to 720."],
  ["Expires after (hours)", "", "Enter a whole number from 1 to 720."],
  ["Expires after (hours)", "000000000000000000000000000000001", "Enter a whole number from 1 to 720."],
])("rejects raw policy field %s value %s before sending", async (label, value, message) => {
  const fetcher = apiMock((url, options) => url.endsWith("/approval-policies") && options?.method === "POST" ? respond({ error: { code: "validation_error", message: "No policy saved" } }, 422) : undefined);
  mountPolicies();
  await userEvent.click(screen.getByRole("button", { name: "Policies" }));
  await userEvent.click(screen.getByRole("button", { name: "Create approval policy" }));
  await userEvent.type(active().getByLabelText("Policy name"), "Exact policy");
  fireEvent.change(active().getByLabelText(label), { target: { value } });
  await userEvent.click(screen.getByRole("button", { name: "Create approval policy" }));
  expect(await screen.findByText(message)).toBeVisible();
  expect(active().getByLabelText(label)).toHaveValue(value);
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
});

it.each([["0", "1", 0], ["90000000000000", "720", 9000000000000000], ["000125.00", "00024", 12500]])("sends exact policy bounds %s and %s", async (amount, hours, expectedAmount) => {
  const fetcher = apiMock((url, options) => url.endsWith("/approval-policies") && options?.method === "POST" ? respond({ error: { code: "validation_error", message: "No policy saved" } }, 422) : undefined);
  mountPolicies();
  await userEvent.click(screen.getByRole("button", { name: "Policies" }));
  await userEvent.click(screen.getByRole("button", { name: "Create approval policy" }));
  await userEvent.type(active().getByLabelText("Policy name"), "Exact policy");
  fireEvent.change(active().getByLabelText("Minimum amount (THB)"), { target: { value: amount } });
  fireEvent.change(active().getByLabelText("Expires after (hours)"), { target: { value: hours } });
  await userEvent.click(screen.getByRole("button", { name: "Create approval policy" }));
  expect(await screen.findByText("Check the entered values and saved references before trying again.")).toBeVisible();
  const request = fetcher.mock.calls.find(([, options]) => options?.method === "POST")!;
  expect(JSON.parse(String(request[1]?.body))).toMatchObject({ min_amount_minor: expectedAmount, expires_after_hours: Number(hours) });
  expect(new Headers(request[1]?.headers).get("X-Organization-ID")).toBe(organization);
});

it("does not expose policy creation to viewers and displays API permission failures", async () => {
  apiMock((url) => url.includes("/approval-policies?") ? respond({ error: { code: "forbidden", message: "Policy access denied" } }, 403) : undefined);
  mountPolicies("viewer");
  await userEvent.click(screen.getByRole("button", { name: "Policies" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Permission required");
  expect(screen.queryByRole("button", { name: "Create approval policy" })).not.toBeInTheDocument();
});

it("prepopulates saved draft items and PATCHes the current version without client prices", async () => {
  const fetcher = apiMock((url, options) => {
    if (url.includes("/purchase-orders?")) return respond({ items: [{ ...order, status: "draft", version: 4 }], next_offset: null });
    if (options?.method === "PATCH") return respond({ error: { code: "conflict", message: "Draft has a newer version. Reload orders." } }, 409);
  });
  mount(<PurchaseRevisions />);
  await userEvent.click(await screen.findByRole("button", { name: "Edit North Foods" }));
  expect(screen.getByRole("dialog", { name: "Edit draft" })).toBeVisible();
  expect(active().getByLabelText("Revision expected date")).toHaveValue("2026-11-20");
  expect(await active().findByRole("option", { name: "Rice (RICE)" })).toBeInTheDocument();
  expect(active().getByLabelText("Product 1")).toHaveValue(productId);
  expect(active().getByLabelText("Quantity 1 (product units)")).toHaveValue("2");
  await userEvent.clear(active().getByLabelText("Quantity 1 (product units)"));
  await userEvent.type(active().getByLabelText("Quantity 1 (product units)"), "3");
  await userEvent.click(screen.getByRole("button", { name: "Save draft revision" }));
  expect(await screen.findByText("This record has changed. Refresh its saved state before trying again.")).toBeVisible();
  const request = fetcher.mock.calls.find(([, options]) => options?.method === "PATCH")!;
  expect(request[0]).toBe(`/api/v1/purchase-orders/${orderId}`);
  expect(JSON.parse(String(request[1]?.body))).toEqual({
    version: 4, supplier_id: supplierId, location_id: locationId, expected_date: "2026-11-20",
    items: [{ product_id: productId, quantity_milli: 3000 }],
  });
  expect(active().getByLabelText("Quantity 1 (product units)")).toHaveValue("3");
});

it("retains an unloaded saved product after removing an earlier draft line", async () => {
  apiMock((url) => {
    if (url.includes("/products?")) return respond({ items: [], next_offset: null });
    if (url.includes("/purchase-orders?")) return respond({ items: [{ ...order, status: "draft", items: [
      ...order.items, { product_id: supplierId, quantity_milli: 3000, unit_cost_minor: 250 },
    ] }], next_offset: null });
  });
  mount(<PurchaseRevisions />);
  await userEvent.click(await screen.findByRole("button", { name: "Edit North Foods" }));
  expect(active().getByLabelText("Product 1")).toHaveValue(productId);
  expect(active().getByLabelText("Product 2")).toHaveValue(supplierId);
  await userEvent.click(active().getByRole("button", { name: "Remove item 1" }));
  expect(active().getByLabelText("Product 1")).toHaveValue(supplierId);
  expect(within(active().getByLabelText("Product 1")).getByRole("option", { name: "Saved product (saved)" })).toHaveValue(supplierId);
  expect(active().getByLabelText("Quantity 1 (product units)")).toHaveValue("3");
});

it.each(["999999999999.99999", "1000000000001", "9007199254740993", "1e3", "", "0", "-1", "000000000000000000000000000000001"])("rejects raw draft revision quantity %s before PATCH", async (quantity) => {
  const fetcher = apiMock((url, options) => {
    if (url.includes("/purchase-orders?")) return respond({ items: [{ ...order, status: "draft", version: 4 }], next_offset: null });
    if (options?.method === "PATCH") return respond({ error: { code: "validation_error", message: "Fixture rejection; no persistence." } }, 422);
  });
  mount(<PurchaseRevisions />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit North Foods" }));
  const input = active().getByLabelText("Quantity 1 (product units)");
  fireEvent.change(input, { target: { value: quantity } });
  fireEvent.submit(input.closest("form")!);
  await screen.findByRole("alert");
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(0);
});

it.each([["0.001", 1], ["1000000000", 1000000000000], ["0001.250", 1250]])("preserves exact draft revision quantity %s with the expected version", async (quantity, expected) => {
  const fetcher = apiMock((url, options) => {
    if (url.includes("/purchase-orders?")) return respond({ items: [{ ...order, status: "draft", version: 4 }], next_offset: null });
    if (options?.method === "PATCH") return respond({ error: { code: "conflict", message: "Reload the changed draft." } }, 409);
  });
  mount(<PurchaseRevisions />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit North Foods" }));
  const input = active().getByLabelText("Quantity 1 (product units)");
  fireEvent.change(input, { target: { value: quantity } });
  fireEvent.submit(input.closest("form")!);
  await screen.findByText("This record has changed. Refresh its saved state before trying again.");
  const request = fetcher.mock.calls.find(([, options]) => options?.method === "PATCH")!;
  expect(JSON.parse(String(request[1]?.body))).toEqual({ version: 4, supplier_id: supplierId, location_id: locationId, expected_date: "2026-11-20", items: [{ product_id: productId, quantity_milli: expected }] });
  expect(new Headers(request[1]?.headers).get("X-Organization-ID")).toBe(organization);
});

it("validates added revision lines without truncating or renumbering their quantities", async () => {
  const fetcher = apiMock((url, options) => {
    if (url.includes("/purchase-orders?")) return respond({ items: [{ ...order, status: "draft", version: 4 }], next_offset: null });
    if (options?.method === "PATCH") return respond({ error: { code: "conflict", message: "Reload the changed draft." } }, 409);
  });
  mount(<PurchaseRevisions />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit North Foods" }));
  fireEvent.click(screen.getByRole("button", { name: "Add line item" }));
  expect(active().getByLabelText("Quantity 2 (product units)")).toHaveValue("1");
  await active().findAllByRole("option", { name: "Second product" });
  fireEvent.change(active().getByLabelText("Product 2"), { target: { value: supplierId } });
  const second = active().getByLabelText("Quantity 2 (product units)");
  const oversized = "000000000000000000000000000000001";
  fireEvent.change(second, { target: { value: oversized } });
  expect(second).toHaveValue(oversized);
  fireEvent.submit(second.closest("form")!);
  await screen.findByRole("alert");
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(0);
  fireEvent.change(second, { target: { value: "0001.250" } });
  fireEvent.click(screen.getByRole("button", { name: "Remove item 1" }));
  expect(active().getByLabelText("Quantity 1 (product units)")).toHaveValue("0001.250");
  fireEvent.submit(active().getByLabelText("Quantity 1 (product units)").closest("form")!);
  await screen.findByText("This record has changed. Refresh its saved state before trying again.");
  const request = fetcher.mock.calls.find(([, options]) => options?.method === "PATCH")!;
  expect(JSON.parse(String(request[1]?.body)).items).toEqual([{ product_id: supplierId, quantity_milli: 1250 }]);
});

it("requires a recall reason and returns rejected orders to a versioned draft", async () => {
  const fetcher = apiMock((url) => {
    if (url.includes("/purchase-orders?")) return respond({ items: [{ ...order, status: "rejected" }], next_offset: null });
    if (url.endsWith("/recall")) return respond({ ...order, status: "draft", version: 4 });
  });
  mount(<PurchaseRevisions />);
  await userEvent.click(await screen.findByRole("button", { name: "Recall North Foods" }));
  await userEvent.type(active().getByLabelText("Recall reason"), "Correct supplier before resubmission.");
  await userEvent.click(screen.getByRole("button", { name: "Recall to draft" }));
  expect(await screen.findByText("Order recalled. Review the new draft before submitting again.")).toBeVisible();
  const request = fetcher.mock.calls.find(([url]) => String(url).endsWith("/recall"))!;
  expect(JSON.parse(String(request[1]?.body))).toEqual({ version: 3, reason: "Correct supplier before resubmission." });
});

it("unmounts decision input and order data when the organization changes", async () => {
  const fetcher = apiMock((url, options) => {
    if (new Headers(options?.headers).get("X-Organization-ID")?.endsWith("0099") && url.includes("/purchase-orders?")) return respond({ items: [], next_offset: null });
  });
  mount();
  await userEvent.click(await screen.findByRole("button", { name: "Review North Foods" }));
  await userEvent.type(active().getByLabelText("Decision reason"), "Private tenant reason");
  await userEvent.click(screen.getByRole("button", { name: "Switch tenant" }));
  expect(await screen.findByText("No pending purchase orders.")).toBeVisible();
  expect(screen.queryByLabelText("Decision reason")).not.toBeInTheDocument();
  expect(screen.queryByText("North Foods")).not.toBeInTheDocument();
  await waitFor(() => expect(fetcher.mock.calls.some(([, options]) => new Headers(options?.headers).get("X-Organization-ID")?.endsWith("0099"))).toBe(true));
});

it("keeps mutation success separate from supplier release", async () => {
  let approved = false;
  const fetcher = apiMock((url) => {
    if (url.endsWith("/approve")) { approved = true; return respond({ ...order, status: "approved" }); }
    if (url.includes("/purchase-orders?")) return respond({ items: approved ? [] : [order], next_offset: null });
  });
  mount();
  await userEvent.click(await screen.findByRole("button", { name: "Review North Foods" }));
  await userEvent.click(screen.getByRole("button", { name: "Record decision" }));
  expect(await screen.findByText("Decision recorded. Supplier release remains a separate action.")).toBeVisible();
  expect(fetcher.mock.calls.some(([url]) => String(url).endsWith("/release"))).toBe(false);
  expect(await screen.findByText("No pending purchase orders.")).toBeVisible();
});
