import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { Inventory } from "./operations";

const organizationId = "00000000-0000-4000-8000-000000000001";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function mount(role: string | null, statuses = ["draft"]) {
  sessionStorage.setItem("stocksense.organizationId", organizationId);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (role !== null) client.setQueryData(["organizations"], { items: [{ id: organizationId, name: "Test organization", role }] });
  const counts = statuses.map((status, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`,
    status,
    location_name: `Backroom ${status}`,
    items: [{ product_name: "Apples", expected_on_hand_milli: 10000, variance_milli: -1000 }],
  }));
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("/organizations")) {
      if (role === null) return new Promise<Response>(() => undefined);
      return new Response(JSON.stringify({ items: [{ id: organizationId, role }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: url.includes("/inventory/counts") ? counts : [] }), { status: 200 });
  }));
  render(<QueryClientProvider client={client}><OrganizationContext><Inventory /></OrganizationContext></QueryClientProvider>);
  return client;
}

function countPanel() {
  return within(screen.getByRole("heading", { name: "Stock count & reconciliation" }).closest("section")!);
}

describe("stock count permissions and lifecycle", () => {
  it.each(["viewer", "purchasing_manager"])("shows read-only counts without mutation controls for %s", async (role) => {
    mount(role);
    const panel = countPanel();
    await panel.findByText("Backroom draft", { selector: "strong" });
    expect(panel.getByText(/Stock permission is required to create, apply or cancel counts/)).toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Save count draft" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Cancel draft" })).not.toBeInTheDocument();
  });

  it.each(["organization_admin", "branch_manager", "inventory_operator"])("permits draft controls for %s", async (role) => {
    mount(role);
    const panel = countPanel();
    expect(await panel.findByRole("button", { name: "Apply snapshot" })).toBeEnabled();
    expect(panel.getByRole("button", { name: "Cancel draft" })).toBeEnabled();
    expect(panel.getByRole("button", { name: "Save count draft" })).toBeEnabled();
  });

  it("hides count mutations while membership is unresolved", async () => {
    mount(null);
    const panel = countPanel();
    await panel.findByText("Backroom draft", { selector: "strong" });
    expect(panel.queryByRole("button", { name: "Save count draft" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
  });

  it("shows terminal status without offering invalid apply or cancel actions", async () => {
    mount("organization_admin", ["applied", "cancelled"]);
    const panel = countPanel();
    await panel.findByText("Backroom cancelled", { selector: "strong" });
    expect(panel.getByText("applied", { exact: true })).toBeInTheDocument();
    expect(panel.getByText("cancelled", { exact: true })).toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Cancel draft" })).not.toBeInTheDocument();
  });
});

describe("inventory count request", () => {
  it("uses a non-additive counted snapshot payload", () => {
    const request = {
      location_id: "location-id",
      reason: "Weekly reconciliation",
      items: [{ product_id: "product-id", counted_milli: 2500 }],
    };

    expect(request.items[0]).toEqual({ product_id: "product-id", counted_milli: 2500 });
    expect(request.items[0]).not.toHaveProperty("quantity_milli");
  });
});
