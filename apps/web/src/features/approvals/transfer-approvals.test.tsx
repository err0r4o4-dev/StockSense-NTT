import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
    const transferItem = screen.getByRole("dialog", { name: "Review transfer" }).querySelector("ul li");
    expect(transferItem).toHaveTextContent("5");
    expect(transferItem).not.toHaveTextContent("thousandths");

    // Submit approval decision
    const submitBtn = screen.getByRole("button", { name: "Record decision" });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("Transfer decision recorded.")).toBeInTheDocument();
    });

    // Check that approval POST was made
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining(`/transfers/${transferId}/approve`),
      expect.objectContaining({ method: "POST", body: JSON.stringify({ reason: "", version: 1, step_index: 0 }) })
    );
  });

  it("records rejection with the current document version and approval step", async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
      const url = String(input);
      if (url.includes("/purchase-orders?")) return respond({ items: [], next_offset: null });
      if (url.includes("/transfers?status=pending_approval")) return respond({ items: [pendingTransfer], next_offset: null });
      if (url.includes(`/transfers/${transferId}/reject`) && options?.method === "POST") return respond({ ...pendingTransfer, status: "rejected" });
      if (url.includes("/approvals?")) return respond({ items: [], next_offset: null });
      if (url.includes("/approval-policies?")) return respond({ items: [], next_offset: null });
      return respond({ items: [] });
    });
    vi.stubGlobal("fetch", fetcher);

    mount(<Approvals />);
    await user.click(await screen.findByRole("button", { name: "Transfers" }));
    await user.click(await screen.findByRole("button", { name: `Review transfer ${transferId}` }));
    await user.selectOptions(screen.getByLabelText("Decision"), "reject");
    await user.type(screen.getByLabelText("Decision reason"), "Destination is unavailable.");
    await user.click(screen.getByRole("button", { name: "Record decision" }));

    expect(await screen.findByText("Transfer decision recorded.")).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining(`/transfers/${transferId}/reject`),
      expect.objectContaining({ method: "POST", body: JSON.stringify({ reason: "Destination is unavailable.", version: 1, step_index: 0 }) })
    );
  });

  it("renders transfer cards with status pills and approval step badges in Transfers view", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (new URL(url, "http://localhost").pathname.endsWith("/locations")) return respond({ items: [] });
      if (new URL(url, "http://localhost").pathname.endsWith("/products")) return respond({ items: [] });
      if (url.includes("/receipts")) return respond({ items: [] });
      if (new URL(url, "http://localhost").pathname.endsWith("/transfers")) {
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

    const card = (await screen.findByText("Central Warehouse → Branch 1 Shelf")).closest(".receipt-card")! as HTMLElement;
    expect(within(card).getByText("Central Warehouse → Branch 1 Shelf")).toBeVisible();
    await userEvent.click(within(card).getByText("Technical details"));
    expect(within(card).getByText(transferId)).toBeVisible();
    expect(screen.getAllByText("Pending approval").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Step 1")).toBeInTheDocument();
    expect(screen.getAllByText("In transit").length).toBeGreaterThanOrEqual(1);
  });

  it("sends transfer decisions to the approval inbox instead of exposing raw approve or reject forms", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (new URL(url, "http://localhost").pathname.endsWith("/locations")) return respond({ items: [] });
      if (new URL(url, "http://localhost").pathname.endsWith("/products")) return respond({ items: [] });
      if (url.includes("/receipts") || url.endsWith("/transfers")) return respond({ items: [] });
      return respond({ items: [] });
    }));

    mount(<Transfers />);

    expect(await screen.findByRole("link", { name: "Open the approval inbox" })).toHaveAttribute("href", "/approvals");
    expect(screen.queryByRole("heading", { name: "Approve transfer" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Reject transfer" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Dispatch transfer" })).not.toBeInTheDocument();
  });

  it("saves a transfer draft without submitting it for approval or reserving stock", async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
      const url = String(input);
      if (new URL(url, "http://localhost").pathname.endsWith("/locations")) return respond({ items: [{ id: sourceId, name: "Central Warehouse" }, { id: destId, name: "Branch 1 Shelf" }] });
      if (new URL(url, "http://localhost").pathname.endsWith("/products")) return respond({ items: [{ id: productId, name: "Product A" }] });
      if (url.includes("/receipts") || url.endsWith("/transfers")) {
        if (options?.method === "POST") return respond({ id: transferId, status: "draft" });
        return respond({ items: [] });
      }
      return respond({ items: [] });
    });
    vi.stubGlobal("fetch", fetcher);

    mount(<Transfers />);

    await waitFor(() => expect(screen.getByLabelText("Source location")).not.toBeDisabled());
    await user.click(screen.getByRole("button", { name: "Create transfer" }));
    await user.selectOptions(screen.getByLabelText("Source location"), sourceId);
    await user.selectOptions(screen.getByLabelText("Destination location"), destId);
    await user.selectOptions(screen.getByLabelText("Product"), productId);
    await user.type(screen.getByLabelText("Quantity (product units)"), "5");
    await user.click(screen.getByLabelText("Save as draft"));
    await user.click(screen.getByRole("button", { name: "Save transfer draft" }));

    expect(fetcher).toHaveBeenCalledWith(
      "/api/v1/transfers",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ source_location_id: sourceId, destination_location_id: destId, items: [{ product_id: productId, quantity_milli: 5000 }], draft: true }),
      })
    );
  });
});
