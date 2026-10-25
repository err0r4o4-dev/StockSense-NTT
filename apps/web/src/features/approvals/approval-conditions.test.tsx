import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { Approvals } from "./approvals";

function active() { const dialogs = screen.queryAllByRole("dialog"); return dialogs.length ? within(dialogs[dialogs.length - 1]) : screen; }

const organizationId = "00000000-0000-4000-8000-000000000001";
const categoryId = "00000000-0000-4000-8000-000000000010";
const policyId = "00000000-0000-4000-8000-000000000020";

const conditionedPolicy = {
  id: policyId,
  name: "Critical Produce Review",
  version: 2,
  active: true,
  min_amount_minor: 5000,
  branch_id: null,
  category_id: categoryId,
  risk_level: "critical" as const,
  expires_after_hours: 48,
  require_distinct_approvers: true,
  approver_role: "organization_admin" as const,
  allow_self_approval: false,
  steps: [{ approver_role: "organization_admin" as const, allow_self_approval: false }],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function SwitchTenant() {
  const { setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId("00000000-0000-4000-8000-000000000099")}>Switch tenant</button>;
}

function mount(role = "organization_admin") {
  sessionStorage.setItem("stocksense.organizationId", organizationId);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  client.setQueryData(["organizations"], { items: [{ id: organizationId, name: "North", role, currency: "THB" }] });
  render(
    <QueryClientProvider client={client}>
      <OrganizationContext>
        <SwitchTenant />
        <Approvals />
      </OrganizationContext>
    </QueryClientProvider>
  );
  return client;
}

function response(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

function installApi(savedPolicy = conditionedPolicy) {
  let saved = { ...savedPolicy };
  const fetcher = vi.fn(async (input: string | URL | Request, request?: RequestInit) => {
    const url = String(input);
    if (url.includes("/approval-policies?")) return response({ items: [saved], next_offset: null });
    if (url.includes("/purchase-orders?")) return response({ items: [], next_offset: null });
    if (url.includes("/branches")) return response({ items: [] });
    if (url.includes("/product-categories")) {
      return response({ items: [{ id: categoryId, name: "Fresh Produce" }] });
    }
    if (url.includes(`/approval-policies/${policyId}`)) {
      const body = JSON.parse(String(request?.body));
      saved = { ...saved, ...body, version: saved.version + 1 };
      return response(saved);
    }
    if (url.endsWith("/approval-policies") && request?.method === "POST") {
      const body = JSON.parse(String(request?.body));
      saved = { ...body, id: "new-policy-id", version: 1, active: true };
      return response(saved);
    }
    throw new Error(`Unexpected request ${request?.method ?? "GET"} ${url}`);
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

it("displays category and risk conditions in policy card and creates policy with conditions", async () => {
  const fetcher = installApi();
  mount();

  await userEvent.click(screen.getByRole("button", { name: "Policies" }));
  await screen.findByRole("heading", { name: "Critical Produce Review" });

  // Policy card shows conditions
  expect(screen.getByText(/Organization-wide · Category-specific · Critical \(projected stockout\)/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "View details" }));
  expect(await screen.findByRole("dialog", { name: "Technical details" })).toHaveTextContent(categoryId);
  await userEvent.click(screen.getByRole("button", { name: "Close" }));

  // Create a new conditioned policy
  await userEvent.click(screen.getByRole("button", { name: "Create approval policy" }));
  await userEvent.type(active().getByLabelText("Policy name"), "Bakery Warning Policy");
  await userEvent.clear(active().getByLabelText("Minimum amount (THB)"));
  await userEvent.type(active().getByLabelText("Minimum amount (THB)"), "25");

  // Select category
  const categorySelect = active().getByLabelText("Product category (optional)");
  await userEvent.selectOptions(categorySelect, categoryId);

  // Select risk condition
  const riskSelect = active().getByLabelText("Risk condition (optional)");
  await userEvent.selectOptions(riskSelect, "warning");

  await userEvent.click(screen.getByRole("button", { name: "Create approval policy" }));
  expect(await screen.findByText("Approval policy created.")).toBeVisible();

  const createCall = fetcher.mock.calls.find(([url, req]) => String(url).endsWith("/approval-policies") && req?.method === "POST");
  expect(createCall).toBeDefined();
  const sentBody = JSON.parse(String(createCall![1]?.body));
  expect(sentBody.name).toBe("Bakery Warning Policy");
  expect(sentBody.min_amount_minor).toBe(2500);
  expect(sentBody.category_id).toBe(categoryId);
  expect(sentBody.risk_level).toBe("warning");
});

it("prepopulates existing category and risk conditions when editing and saves updates", async () => {
  const fetcher = installApi();
  mount();

  await userEvent.click(screen.getByRole("button", { name: "Policies" }));
  await screen.findByRole("heading", { name: "Critical Produce Review" });

  await userEvent.click(screen.getByRole("button", { name: "Edit Critical Produce Review" }));
  await screen.findByRole("heading", { name: "Edit Critical Produce Review" });

  // Form prepopulates existing condition values
  expect(active().getByLabelText("Risk condition (optional)")).toHaveValue("critical");
  expect(active().getByLabelText("Product category (optional)")).toHaveValue(categoryId);

  // Modify risk condition from critical to healthy
  await userEvent.selectOptions(active().getByLabelText("Risk condition (optional)"), "healthy");
  await userEvent.click(screen.getByRole("button", { name: "Save policy changes" }));

  expect(await screen.findByText("Approval policy updated. Existing requests keep their approval snapshot.")).toBeVisible();

  const patchCall = fetcher.mock.calls.find(([url, req]) => String(url).includes(`/approval-policies/${policyId}`) && req?.method === "PATCH");
  expect(patchCall).toBeDefined();
  const sentPatch = JSON.parse(String(patchCall![1]?.body));
  expect(sentPatch.version).toBe(2);
  expect(sentPatch.category_id).toBe(categoryId);
  expect(sentPatch.risk_level).toBe("healthy");
});
