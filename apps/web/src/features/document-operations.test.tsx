import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { PurchaseRelease } from "./purchase-release";
import { WorkflowSubmit } from "./workflow-submit";
import { WorkflowCancel } from "./workflow-cancel";

const organization = "00000000-0000-4000-8000-000000000001";
const original = "10000000-0000-4000-8000-000000000001";
const selected = "10000000-0000-4000-8000-000000000002";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

it.each(["submit", "cancel", "release"] as const)("reconciles an earlier %s before restoring the selected document identity", async (operation) => {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "purchasing_manager" }] });
  const key = crypto.randomUUID();
  client.setQueryData(operation === "release" ? ["purchase-release-attempt", organization] : [`workflow-${operation}-attempt`, organization, "purchase-orders"], { input: { id: original }, key, uncertain: true });
  const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ id: original, organization_id: organization, status: operation === "submit" ? "pending_approval" : operation === "cancel" ? "cancelled" : "released", created_at: "2026-10-20T15:00:00Z" })));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext>{operation === "release" ? <PurchaseRelease documentId={selected} /> : operation === "submit" ? <WorkflowSubmit noun="purchase-orders" documentId={selected} /> : <WorkflowCancel noun="purchase-orders" documentId={selected} />}</OrganizationContext></QueryClientProvider>);
  await userEvent.click(await screen.findByRole("button", { name: operation === "submit" ? "Submit order" : operation === "cancel" ? "Cancel order" : "Release order" }));
  expect(await screen.findByLabelText("Purchase order ID")).toHaveValue(original);
  expect(screen.getByText("An earlier operation for another document must be reconciled first.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: operation === "submit" ? "Retry same submission" : operation === "cancel" ? "Retry same cancellation" : "Retry same release" }));
  await waitFor(() => expect(screen.getByLabelText("Purchase order ID")).toHaveValue(selected));
  expect(fetcher.mock.calls).toHaveLength(1);
  expect(fetcher.mock.calls[0][0]).toBe(`/api/v1/purchase-orders/${original}/${operation}`);
  expect(new Headers(fetcher.mock.calls[0][1]?.headers).get("Idempotency-Key")).toBe(key);
});
