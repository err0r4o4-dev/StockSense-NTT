import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { Approvals } from "./approvals";

function active() { const dialogs = screen.queryAllByRole("dialog"); return dialogs.length ? within(dialogs[dialogs.length - 1]) : screen; }

const organizationId = "00000000-0000-4000-8000-000000000001";
const policyId = "00000000-0000-4000-8000-000000000002";
const branchId = "00000000-0000-4000-8000-000000000003";
const policy = {
  id: policyId, name: "Regional review", version: 4, active: true,
  min_amount_minor: 1200, branch_id: branchId, expires_after_hours: 72,
  require_distinct_approvers: true, approver_role: "purchasing_manager", allow_self_approval: false,
  steps: [{ approver_role: "purchasing_manager", allow_self_approval: false }, { approver_role: "organization_admin", allow_self_approval: false }],
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function SwitchTenant() {
  const { setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId("00000000-0000-4000-8000-000000000099")}>Switch tenant</button>;
}

function mount(role = "organization_admin") {
  sessionStorage.setItem("stocksense.organizationId", organizationId);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: organizationId, name: "North", role, currency: "THB" }] });
  render(<QueryClientProvider client={client}><OrganizationContext><SwitchTenant /><Approvals /></OrganizationContext></QueryClientProvider>);
}

function response(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

function installApi(options: { active?: boolean; failWrite?: boolean; pendingWrite?: Promise<Response> } = {}) {
  let saved = { ...policy, active: options.active ?? true };
  const fetcher = vi.fn(async (input: string | URL | Request, request?: RequestInit) => {
    const url = String(input);
    if (url.includes("/approval-policies?")) return response({ items: [saved], next_offset: null });
    if (url.includes("/purchase-orders?")) return response({ items: [], next_offset: null });
    if (url.includes("/branches")) return response({ items: [] });
    if (url.includes("/product-categories")) return response({ items: [] });
    if (url.includes(`/approval-policies/${policyId}`)) {
      if (options.pendingWrite) return options.pendingWrite;
      if (options.failWrite) return response({ error: { code: "conflict", message: "Policy changed. Refresh policies before retrying." } }, 409);
      const body = JSON.parse(String(request?.body));
      saved = { ...saved, ...(request?.method === "PATCH" ? body : {}), version: saved.version + 1, active: url.endsWith("/deactivate") ? false : url.endsWith("/reactivate") ? true : saved.active };
      return response(saved);
    }
    throw new Error(`Unexpected request ${request?.method ?? "GET"} ${url}`);
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

async function openPolicies() {
  await userEvent.click(screen.getByRole("button", { name: "Policies" }));
  await screen.findByRole("heading", { name: "Regional review" });
}

it("retains exact policy edit text and reviewed version across a conflict", async () => {
  const fetcher = installApi({ failWrite: true });
  mount();
  await openPolicies();
  await userEvent.click(screen.getByRole("button", { name: "Edit Regional review" }));
  const form = screen.getByRole("heading", { name: "Edit Regional review" }).closest("form")!;
  fireEvent.change(active().getAllByLabelText("Minimum amount (THB)")[0], { target: { value: "90000000000000.01" } });
  await userEvent.click(screen.getByRole("button", { name: "Save policy changes" }));
  expect(await screen.findByText("Enter an exact amount within the supported range.")).toBeVisible();
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(0);
  fireEvent.change(form.querySelector('input[name="min_amount_minor"]')!, { target: { value: "00018.00" } });
  fireEvent.change(form.querySelector('input[name="expires_after_hours"]')!, { target: { value: "00072" } });
  await userEvent.click(screen.getByRole("button", { name: "Save policy changes" }));
  expect(await screen.findByText("This record has changed. Refresh its saved state before trying again.")).toBeVisible();
  const request = fetcher.mock.calls.find(([, options]) => options?.method === "PATCH")!;
  expect(JSON.parse(String(request[1]?.body))).toMatchObject({ version: 4, min_amount_minor: 1800, expires_after_hours: 72, branch_id: branchId, steps: policy.steps });
  expect(form.querySelector('input[name="min_amount_minor"]')).toHaveValue("00018.00");
  expect(form.querySelector('input[name="expires_after_hours"]')).toHaveValue("00072");
});

it("edits a reviewed policy with its version, ordered steps and saved branch", async () => {
  const fetcher = installApi();
  mount();
  await openPolicies();
  await userEvent.click(screen.getByRole("button", { name: "Edit Regional review" }));
  expect(active().getByLabelText("Policy name")).toHaveValue("Regional review");
  expect(active().getByLabelText("Branch (optional)")).toHaveValue(branchId);
  expect(active().getByLabelText("Minimum amount (THB)")).toHaveValue("12");
  expect(active().getByLabelText("Expires after (hours)")).toHaveValue("72");
  await userEvent.clear(active().getByLabelText("Policy name"));
  await userEvent.type(active().getByLabelText("Policy name"), "Warehouse review");
  await userEvent.click(screen.getByRole("button", { name: "Save policy changes" }));
  expect(await screen.findByText("Approval policy updated. Existing requests keep their approval snapshot.")).toBeVisible();
  const write = fetcher.mock.calls.find(([, request]) => request?.method === "PATCH")!;
  expect(write[0]).toBe(`/api/v1/approval-policies/${policyId}`);
  expect(new Headers(write[1]?.headers).get("X-Organization-ID")).toBe(organizationId);
  expect(JSON.parse(String(write[1]?.body))).toEqual({
    version: 4, name: "Warehouse review", min_amount_minor: 1200, branch_id: branchId,
    category_id: null, risk_level: null,
    expires_after_hours: 72, require_distinct_approvers: true, steps: policy.steps,
  });
});

it("retains a conflicted draft and never retries with an unseen version", async () => {
  const fetcher = installApi({ failWrite: true });
  mount();
  await openPolicies();
  await userEvent.click(screen.getByRole("button", { name: "Edit Regional review" }));
  await userEvent.clear(active().getByLabelText("Minimum amount (THB)"));
  await userEvent.type(active().getByLabelText("Minimum amount (THB)"), "18");
  await userEvent.click(screen.getByRole("button", { name: "Save policy changes" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This record has changed. Refresh its saved state before trying again.");
  expect(active().getByLabelText("Minimum amount (THB)")).toHaveValue("18");
  expect(fetcher.mock.calls.filter(([, request]) => request?.method === "PATCH")).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  await userEvent.click(screen.getByRole("button", { name: "Refresh policies" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Save policy changes" })).not.toBeInTheDocument());
});

it.each([
  { active: true, label: "Deactivate", confirm: "Confirm deactivation", path: "deactivate", message: "Policy deactivated. Existing requests keep their approval snapshot." },
  { active: false, label: "Reactivate", confirm: "Confirm reactivation", path: "reactivate", message: "Policy reactivated. Future submissions can match this policy." },
])("confirms $path with a reviewed version without deleting policy history", async ({ active, label, confirm, path, message }) => {
  const fetcher = installApi({ active });
  mount();
  await openPolicies();
  await userEvent.click(screen.getByRole("button", { name: `${label} Regional review` }));
  expect(fetcher.mock.calls.some(([, request]) => request?.method === "POST")).toBe(false);
  expect(screen.getByText(/Already-submitted requests keep their approval snapshot/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: confirm }));
  expect(await screen.findByText(message)).toBeVisible();
  const write = fetcher.mock.calls.find(([url]) => String(url).endsWith(`/${path}`))!;
  expect(JSON.parse(String(write[1]?.body))).toEqual({ version: 4 });
  expect(write[1]?.method).toBe("POST");
  expect(fetcher.mock.calls.some(([, request]) => request?.method === "DELETE")).toBe(false);
});

it("does not expose policy lifecycle mutations to viewers", async () => {
  installApi();
  mount("viewer");
  await openPolicies();
  expect(screen.queryByRole("button", { name: "Edit Regional review" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Deactivate Regional review" })).not.toBeInTheDocument();
});

it("drops old policy drafts and late errors when switching tenant", async () => {
  let finish: (value: Response) => void = () => undefined;
  const pendingWrite = new Promise<Response>((resolve) => { finish = resolve; });
  installApi({ pendingWrite });
  mount();
  await openPolicies();
  await userEvent.click(screen.getByRole("button", { name: "Edit Regional review" }));
  await userEvent.click(screen.getByRole("button", { name: "Save policy changes" }));
  expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Switch tenant" }));
  finish(response({ error: { code: "conflict", message: "Old tenant policy error" } }, 409));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Save policy changes" })).not.toBeInTheDocument());
  expect(screen.queryByText("Old tenant policy error")).not.toBeInTheDocument();
});

it("replays the original policy update after concealment and a newer list version", async () => {
  let version = policy.version;
  let writes = 0;
  const fetcher = vi.fn<typeof fetch>(async (input, options) => {
    const url = String(input);
    if (options?.method === "PATCH") {
      version = 5;
      if (++writes === 1) throw new TypeError("Response lost");
      return response({ ...policy, version, name: "Original edit" });
    }
    return response({ items: url.includes("/approval-policies?") ? [{ ...policy, version }] : [], next_offset: null });
  });
  vi.stubGlobal("fetch", fetcher);
  mount();
  await openPolicies();
  await userEvent.click(screen.getByRole("button", { name: "Edit Regional review" }));
  fireEvent.change(active().getByLabelText("Policy name"), { target: { value: "Original edit" } });
  await userEvent.click(screen.getByRole("button", { name: "Save policy changes" }));
  await screen.findByRole("button", { name: "Retry original request" });
  await userEvent.click(active().getByRole("button", { name: "Close" }));
  await userEvent.click(screen.getByRole("button", { name: "Refresh policies" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Regional review" })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name: "Edit Regional review" }));
  await userEvent.click(active().getByRole("button", { name: "Retry original request" }));
  await screen.findByText("Approval policy updated. Existing requests keep their approval snapshot.");
  const requests = fetcher.mock.calls.filter(([, options]) => options?.method === "PATCH");
  expect(requests).toHaveLength(2);
  expect(requests[1][1]?.body).toBe(requests[0][1]?.body);
  expect(JSON.parse(String(requests[1][1]?.body))).toMatchObject({ version: 4, name: "Original edit" });
  expect(new Headers(requests[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[0][1]?.headers).get("Idempotency-Key"));
});
