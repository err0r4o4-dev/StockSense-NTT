import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { ApprovalPolicies } from "./approval-policies";

const organizationId = "00000000-0000-4000-8000-000000000001";
const policy = { id: "00000000-0000-4000-8000-000000000002", name: "Amount review", version: 3, active: true, min_amount_minor: 1234, branch_id: null, category_id: null, risk_level: null, expires_after_hours: 24, require_distinct_approvers: true, approver_role: "branch_manager", allow_self_approval: false, steps: [{ approver_role: "branch_manager", allow_self_approval: false }] };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function mount(currency?: string, failFirstWrite = false) {
  sessionStorage.setItem("stocksense.organizationId", organizationId);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: organizationId, role: "organization_admin", ...(currency ? { currency } : {}) }] });
  let writes = 0;
  const fetcher = vi.fn(async (input: string | URL | Request, request?: RequestInit) => {
    const url = String(input);
    if (url.includes("/approval-policies?")) return new Response(JSON.stringify({ items: [policy], next_offset: null }));
    if (url.endsWith("/approval-policies") && request?.method === "POST") return new Response(JSON.stringify({ ...policy, ...JSON.parse(String(request.body)), id: policy.id }));
    if (url.includes(`/approval-policies/${policy.id}`) && request?.method === "PATCH") {
      if (failFirstWrite && ++writes === 1) return new Response(JSON.stringify({ error: { code: "unavailable", message: "Temporary failure" } }), { status: 503 });
      return new Response(JSON.stringify({ ...policy, ...JSON.parse(String(request.body)), min_amount_minor: 2575, version: 4 }));
    }
    if (url.includes("/branches") || url.includes("/product-categories")) return new Response(JSON.stringify({ items: [] }));
    if (url.includes("/purchase-orders?") || url.includes("/transfers?") || url.includes("/approvals?") || url.includes("/audit?")) return new Response(JSON.stringify({ items: [], next_offset: null }));
    throw new Error(`Unexpected request ${request?.method ?? "GET"} ${url}`);
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><ApprovalPolicies canManage /></OrganizationContext></QueryClientProvider>);
  return { fetcher, client };
}

for (const [currency, entry, next] of [["THB", "12.34", "25.75"], ["EUR", "12.34", "25.75"], ["JPY", "1234", "2575"]] as const) {
  it(`edits ${currency} policy thresholds in currency units and sends exact minor units`, async () => {
    const { fetcher } = mount(currency);
    await screen.findByRole("heading", { name: "Amount review" });
    await userEvent.click(screen.getByRole("button", { name: "Edit Amount review" }));
    const form = screen.getByRole("heading", { name: "Edit Amount review" }).closest("form")!;
    const amount = within(form).getByLabelText(`Minimum amount (${currency})`);
    expect(amount).toHaveValue(entry);
    await userEvent.clear(amount);
    await userEvent.type(amount, next);
    await userEvent.click(screen.getByRole("button", { name: "Save policy changes" }));
    const patch = fetcher.mock.calls.find(([, request]) => request?.method === "PATCH");
    expect(patch).toBeDefined();
    expect(JSON.parse(String(patch![1]?.body))).toMatchObject({ min_amount_minor: 2575, version: 3 });
  });
}

it("blocks policy creation until organization currency is available", async () => {
  const { fetcher } = mount();
  await userEvent.click(screen.getByRole("button", { name: "Create approval policy" }));
  const form = screen.getByRole("button", { name: "Create approval policy" }).closest("dialog")!;
  expect(within(form).getByRole("alert")).toHaveTextContent(/currency.*unavailable/i);
  await userEvent.type(within(form).getByLabelText("Policy name"), "Missing currency");
  expect(within(form).getByRole("button", { name: "Create approval policy" })).toBeDisabled();
  expect(fetcher.mock.calls.some(([, request]) => request?.method === "POST")).toBe(false);
});

it("retries the identical retained policy payload if currency becomes unavailable", async () => {
  const { client, fetcher } = mount("THB", true);
  await screen.findByRole("heading", { name: "Amount review" });
  await userEvent.click(screen.getByRole("button", { name: "Edit Amount review" }));
  const form = screen.getByRole("heading", { name: "Edit Amount review" }).closest("form")!;
  const amount = within(form).getByLabelText("Minimum amount (THB)");
  await userEvent.clear(amount);
  await userEvent.type(amount, "25.75");
  await userEvent.click(screen.getByRole("button", { name: "Save policy changes" }));
  await screen.findByRole("button", { name: "Retry original request" });
  await act(async () => { client.setQueryData(["organizations"], { items: [{ id: organizationId, role: "organization_admin" }] }); });
  await userEvent.click(screen.getByRole("button", { name: "Retry original request" }));
  const writes = fetcher.mock.calls.filter(([, request]) => request?.method === "PATCH");
  expect(writes).toHaveLength(2);
  expect(writes[1][1]?.body).toBe(writes[0][1]?.body);
  expect(new Headers(writes[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(writes[0][1]?.headers).get("Idempotency-Key"));
});
