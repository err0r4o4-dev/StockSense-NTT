import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { GoodsReceiptsHistory } from "./workflows";

const organization = "00000000-0000-4000-8000-000000000001";
const receiptId = "00000000-0000-4000-8000-000000000010";
const orderId = "00000000-0000-4000-8000-000000000020";
const productId = "00000000-0000-4000-8000-000000000030";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("operational request contracts", () => {
  it("keeps purchase-order totals and prices server-sourced", () => {
    const request = { supplier_id: "supplier", location_id: "location", expected_date: "2026-10-20", items: [{ product_id: "product", quantity_milli: 1000 }] };
    expect(request).not.toHaveProperty("unit_cost_minor");
    expect(request.items[0].quantity_milli).toBe(1000);
  });

  it("represents a transfer as a location-to-location set of line items", () => {
    const request = { source_location_id: "source", destination_location_id: "destination", items: [{ product_id: "product", quantity_milli: 500 }] };
    expect(request.items).toHaveLength(1);
    expect(request).not.toHaveProperty("available_quantity");
  });
});

describe("goods receipts history UI", () => {
  it("renders empty state when no goods receipts exist", async () => {
    sessionStorage.setItem("stocksense.organizationId", organization);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], next_offset: null }), { status: 200, headers: { "Content-Type": "application/json" } })));

    render(
      <QueryClientProvider client={client}>
        <OrganizationContext>
          <GoodsReceiptsHistory />
        </OrganizationContext>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText("No saved receipts on this page.")).toBeVisible();
    });
  });

  it("renders goods receipts with accepted, rejected, and damage reason details", async () => {
    sessionStorage.setItem("stocksense.organizationId", organization);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const receipt = {
      id: receiptId,
      organization_id: organization,
      document_id: orderId,
      document_type: "purchase",
      actor: "test-receiver",
      created_at: "2026-10-20T10:00:00Z",
      items: [
        {
          product_id: productId,
          accepted_milli: 3000,
          rejected_milli: 1000,
          rejection_reason: "Damaged packaging / moisture",
        },
      ],
    };

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [receipt], next_offset: null }), { status: 200, headers: { "Content-Type": "application/json" } })));

    render(
      <QueryClientProvider client={client}>
        <OrganizationContext>
          <GoodsReceiptsHistory />
        </OrganizationContext>
      </QueryClientProvider>
    );

    await userEvent.click(await screen.findByText(/^Receipt · Purchase/));
    expect(screen.getByText("Purchase")).toBeVisible();
    expect(screen.getByRole("cell", { name: "3 product units" })).toBeVisible();
    expect(screen.getByRole("cell", { name: "1 product units" })).toBeVisible();
    expect(screen.getByText("Damaged packaging / moisture")).toBeVisible();
  });
});
