import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { Approvals } from "./approvals";
import { Transfers } from "../workflows";

const organization = "00000000-0000-4000-8000-000000000001";
const transferId = "00000000-0000-4000-8000-000000000010";
const sourceId = "00000000-0000-4000-8000-000000000020";
const destId = "00000000-0000-4000-8000-000000000030";
const productId = "00000000-0000-4000-8000-000000000040";

const pendingTransfer = {
  id: transferId,
  source_location_id: sourceId,
  destination_location_id: destId,
  source_name: "Central Warehouse",
  destination_name: "Branch 1 Shelf",
  status: "pending_approval",
  version: 1,
  expected_date: "2026-10-25",
  approval_step_index: 0,
  approval_steps: [{ approver_role: "branch_manager", allow_self_approval: false }],
  approval_expires_at: "2099-10-25T12:00:00Z",
  items: [{ product_id: productId, quantity_milli: 5000 }],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function mount(ui: React.ReactNode, role = "organization_admin") {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, name: "StockSense Test", role }] });
  render(
    <BrowserRouter>
      <QueryClientProvider client={client}>
        <OrganizationContext>{ui}</OrganizationContext>
      </QueryClientProvider>
    </BrowserRouter>
  );
  return client;
}

function respond(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

describe("transfer approvals UI", () => {
  it("switches to Transfers inbox and reviews pending transfers", async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
      const url = String(input);
      if (url.includes("/purchase-orders?")) return respond({ items: [], next_offset: null });
      if (url.includes("/transfers?status=pending_approval")) return respond({ items: [pendingTransfer], next_offset: null });
      if (url.includes("/transfers/")) {
        if (options?.method === "POST") return respond({ ...pendingTransfer, status: "approved" });
      }
      if (url.includes("/approvals?")) return respond({ items: [], next_offset: null });
      if (url.includes("/approval-policies?")) return respond({ items: [], next_offset: null });
      return respond({ items: [] });
    });
    vi.stubGlobal("fetch", fetcher);

    mount(<Approvals />);

    // Click "Transfers" tab in inbox
    const transfersTab = await screen.findByRole("button", { name: "Transfers" });
    await user.click(transfersTab);

    // Should display pending transfers heading and the transfer
    expect(await screen.findByRole("heading", { name: "Pending transfers" })).toBeInTheDocument();
    expect(screen.getByText("Central Warehouse → Branch 1 Shelf")).toBeInTheDocument();

    // Click "Review transfer"
    const reviewBtn = screen.getByRole("button", { name: `Review transfer ${transferId}` });
    await user.click(reviewBtn);

    // Review panel should display details
    expect(await screen.findByRole("heading", { name: "Review transfer" })).toBeInTheDocument();
    expect(screen.getByText(/5,000 thousandths/)).toBeInTheDocument();

    // Submit approval decision
    const submitBtn = screen.getByRole("button", { name: "Record decision" });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("Transfer decision recorded. Approved transfers may now be dispatched.")).toBeInTheDocument();
    });

    // Check that approval POST was made
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining(`/transfers/${transferId}/approve`),
      expect.objectContaining({ method: "POST" })
    );
  });

  it("renders transfer cards with status pills and approval step badges in Transfers view", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/locations")) return respond({ items: [] });
      if (url.endsWith("/products")) return respond({ items: [] });
      if (url.includes("/receipts")) return respond({ items: [] });
      if (url.endsWith("/transfers")) {
        return respond({
          items: [
            pendingTransfer,
            { id: "00000000-0000-4000-8000-000000000099", source_name: "Wh A", destination_name: "Wh B", status: "in_transit", items: [] },
          ],
        });
      }
      return respond({ items: [] });
    }));

    mount(<Transfers />);

    expect(await screen.findByText(`Transfer ${transferId}`)).toBeInTheDocument();
    expect(screen.getAllByText("pending_approval").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Step 1")).toBeInTheDocument();
    expect(screen.getByText("in_transit")).toBeInTheDocument();
  });
});
