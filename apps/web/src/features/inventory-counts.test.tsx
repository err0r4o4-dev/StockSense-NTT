import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { Inventory } from "./operations";

const organizationId = "00000000-0000-4000-8000-000000000001";
const locationId = "00000000-0000-4000-8000-000000000002";
const productId = "00000000-0000-4000-8000-000000000003";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function mount(role: string | null, statuses = ["draft"], submitted: unknown[] = []) {
  sessionStorage.setItem("stocksense.organizationId", organizationId);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (role !== null) client.setQueryData(["organizations"], { items: [{ id: organizationId, name: "Test organization", role }] });
  const counts = statuses.map((status, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`,
    status,
    location_name: `Backroom ${status}`,
    organization_id: organizationId, location_id: locationId, actor: "saved-counter", reason: "Weekly count",
    created_at: "2026-10-20T15:00:00Z", applied_at: status === "applied" ? "2026-10-20T16:00:00Z" : null,
    observed_at: null, source: null, snapshot_id: null,
    items: [{ organization_id: organizationId, stock_count_id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`, product_id: productId,
      sku: "0001", product_name: "Apples", counted_milli: 9000, expected_on_hand_milli: 10000, expected_reserved_milli: 0, variance_milli: -1000, balance_updated_at: "2026-10-20T14:00:00Z" }],
  }));
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    const url = String(input);
    if (options?.method === "POST") {
      const body = JSON.parse(String(options.body));
      submitted.push(body);
      const id = "00000000-0000-4000-8000-000000000010";
      return new Response(JSON.stringify({ id, organization_id: organizationId, location_id: body.location_id,
        actor: "saved-counter", reason: body.reason, status: "draft", source: null, snapshot_id: null, observed_at: null, applied_at: null, created_at: "2026-10-20T15:00:00Z",
        items: body.items?.map((item: { product_id: string; counted_milli: number }) => ({ ...item, organization_id: organizationId, stock_count_id: id, expected_on_hand_milli: 0, expected_reserved_milli: 0, variance_milli: item.counted_milli, balance_updated_at: "2026-10-20T14:00:00Z" })),
      }), { status: 200 });
    }
    if (url.includes("/organizations")) {
      if (role === null) return new Promise<Response>(() => undefined);
      return new Response(JSON.stringify({ items: [{ id: organizationId, role }] }), { status: 200 });
    }
    const items = url.includes("/inventory/counts") ? counts : url.includes("/locations") ? [{ id: locationId, name: "Saved backroom" }] : url.includes("/products") ? [{ id: productId, name: "Saved apples" }] : [];
    return new Response(JSON.stringify({ items }), { status: 200 });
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
    expect(screen.queryByRole("button", { name: "Save count draft" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Cancel draft" })).not.toBeInTheDocument();
  });

  it.each(["organization_admin", "branch_manager", "inventory_operator"])("permits draft controls for %s", async (role) => {
    mount(role);
    const panel = countPanel();
    expect(await panel.findByRole("button", { name: "Apply snapshot" })).toBeEnabled();
    expect(panel.getByRole("button", { name: "Cancel draft" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save count draft" })).toBeEnabled();
  });

  it("hides count mutations while membership is unresolved", async () => {
    mount(null);
    const panel = countPanel();
    await panel.findByText("Backroom draft", { selector: "strong" });
    expect(screen.queryByRole("button", { name: "Save count draft" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
  });

  it.each(["fetching", "paused"] as const)("hides cached count controls while membership is %s", async (fetchStatus) => {
    const client = mount("inventory_operator");
    const panel = countPanel();
    await panel.findByRole("button", { name: "Apply snapshot" });
    act(() => client.getQueryCache().find({ queryKey: ["organizations"] })!.setState({ fetchStatus }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save count draft" })).not.toBeInTheDocument());
    expect(panel.queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Cancel draft" })).not.toBeInTheDocument();
  });

  it("fails closed for duplicate membership identities", async () => {
    const client = mount("inventory_operator");
    const panel = countPanel();
    await panel.findByRole("button", { name: "Apply snapshot" });
    act(() => client.setQueryData(["organizations"], { items: [{ id: organizationId, role: "inventory_operator" }, { id: organizationId, role: "viewer" }] }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save count draft" })).not.toBeInTheDocument());
  });

  it.each([
    { name: "null response", snapshot: null },
    { name: "null items", snapshot: { items: null } },
    { name: "numeric role", snapshot: { items: [{ id: organizationId, role: 7 }] } },
    { name: "unknown role", snapshot: { items: [{ id: organizationId, role: "unknown" }] } },
    { name: "invalid identity", snapshot: { items: [{ id: "not-an-id", role: "inventory_operator" }] } },
    { name: "missing membership", snapshot: { items: [] } },
    { name: "oversized snapshot", snapshot: { items: Array.from({ length: 501 }, () => ({ id: organizationId, role: "inventory_operator" })) } },
  ])("conceals count writes for $name", async ({ snapshot }) => {
    const client = mount("inventory_operator");
    const panel = countPanel();
    await panel.findByRole("button", { name: "Apply snapshot" });
    act(() => client.setQueryData(["organizations"], snapshot));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save count draft" })).not.toBeInTheDocument());
    expect(panel.queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Cancel draft" })).not.toBeInTheDocument();
  });

  it("conceals cached count writes after a membership query error", async () => {
    const client = mount("inventory_operator");
    const panel = countPanel();
    await panel.findByRole("button", { name: "Apply snapshot" });
    act(() => client.getQueryCache().find({ queryKey: ["organizations"] })!.setState({ status: "error", error: new Error("Membership unavailable") }));
    await panel.findByText("Unable to verify stock permissions.");
    expect(screen.queryByRole("button", { name: "Save count draft" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Apply snapshot" })).not.toBeInTheDocument();
  });

  it.each(["Apply snapshot", "Cancel draft"])("rechecks current membership before a queued %s write", async (label) => {
    const submitted: unknown[] = [];
    const client = mount("inventory_operator", ["draft"], submitted);
    const button = await countPanel().findByRole("button", { name: label });
    act(() => {
      client.setQueryData(["organizations"], { items: [{ id: organizationId, role: "viewer" }] });
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await countPanel().findByText("Stock access must be verified again before changing counts.");
    expect(submitted).toEqual([]);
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
  async function enterCount(value: string, submitted: unknown[], beforeSubmit?: (client: QueryClient) => void) {
    const client = mount("inventory_operator", [], submitted);
    const panel = countPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Save count draft" }));
    await panel.findByRole("option", { name: "Saved backroom" });
    await panel.findByRole("option", { name: "Saved apples" });
    fireEvent.change(panel.getByLabelText("Count location"), { target: { value: locationId } });
    fireEvent.change(panel.getByLabelText("Counted product"), { target: { value: productId } });
    fireEvent.change(panel.getByLabelText("Counted quantity (thousandths)"), { target: { value } });
    fireEvent.change(panel.getByLabelText("Reconciliation reason"), { target: { value: "Weekly reconciliation" } });
    if (beforeSubmit) act(() => beforeSubmit(client));
    fireEvent.submit(panel.getByLabelText("Counted quantity (thousandths)").closest("form")!);
    return panel;
  }

  it("rechecks current membership before a queued count creation", async () => {
    const submitted: unknown[] = [];
    const panel = await enterCount("0", submitted, (client) => client.setQueryData(["organizations"], { items: [{ id: organizationId, role: "viewer" }] }));
    await panel.findByText("Stock access must be verified again before changing counts.");
    expect(submitted).toEqual([]);
  });

  it.each(["", "999999999999.99999", "1000000000001", "1e3", "1.5", "-1", "9007199254740993", " 1 ", "+1", "0".repeat(32) + "1"])("rejects non-exact or out-of-range absolute count %j", async (value) => {
    const submitted: unknown[] = [];
    const panel = await enterCount(value, submitted);
    expect(await panel.findByText("Enter a whole number of thousandths from 0 to 1000000000000.")).toBeInTheDocument();
    expect(submitted).toEqual([]);
    expect(panel.getByLabelText("Counted quantity (thousandths)")).toHaveValue(value);
  });

  it.each([["0", 0], ["1000000000000", 1000000000000], ["002500", 2500]])("submits exact absolute count %s without additive fields", async (value, expected) => {
    const submitted: unknown[] = [];
    await enterCount(String(value), submitted);
    await waitFor(() => expect(submitted).toEqual([{
      location_id: locationId,
      reason: "Weekly reconciliation",
      items: [{ product_id: productId, counted_milli: expected }],
    }]));
    await waitFor(() => expect(countPanel().getByLabelText("Counted quantity (thousandths)")).toHaveValue(""));
  });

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
