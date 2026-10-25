import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { Catalog } from "./catalog-page";

const organizationID = "00000000-0000-4000-8000-000000000101";
const otherOrganizationID = "00000000-0000-4000-8000-000000000102";
const supplierID = "00000000-0000-4000-8000-000000000103";
const productID = "00000000-0000-4000-8000-000000000104";
const saved = { id: productID, organization_id: organizationID, supplier_id: supplierID, product_id: productID, supplier_name: "Farm", product_name: "Apples", sku: "APPLE", unit_cost_minor: 125, moq_milli: 2000, pack_milli: 1000 };

function SwitchOrganization() {
  const { setOrganizationId } = useOrganization();
  return <button onClick={() => setOrganizationId(otherOrganizationID)}>Switch catalog tenant</button>;
}

function mount(role: string | null = "organization_admin", failSave = false, secondPage = false, pendingSave?: Promise<Response>, currency = "THB") {
  sessionStorage.setItem("stocksense.organizationId", organizationID);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  if (role !== null) client.setQueryData(["organizations"], { items: [{ id: organizationID, role, currency }, { id: otherOrganizationID, role }] });
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    let body: unknown = { items: [] };
    let status = 200;
    if (url.pathname.endsWith("/organizations") && role === null) return new Promise<Response>(() => undefined);
    if (url.pathname.endsWith("/products")) body = { items: [{ id: productID, organization_id: organizationID, created_at: "2026-10-22T08:00:00Z", name: "Apples", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null }] };
    if (url.pathname.endsWith(`/products/${productID}`)) body = { id: productID, organization_id: organizationID, created_at: "2026-10-22T08:00:00Z", name: "Apples", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null };
    if (url.pathname.endsWith("/suppliers")) body = { items: [{ id: supplierID, organization_id: organizationID, name: "Farm", lead_time_days: 2, created_at: "2026-10-22T08:00:00Z" }] };
    if (url.pathname.endsWith(`/suppliers/${supplierID}`)) body = { id: supplierID, organization_id: organizationID, name: "Farm", lead_time_days: 2, created_at: "2026-10-22T08:00:00Z" };
    if (url.pathname.endsWith("/supplier-products")) {
      if (init?.method === "POST") {
        if (pendingSave) return pendingSave;
        body = failSave ? { error: { code: "conflict", message: "Catalog update needs review" } } : { ...saved, organization_id: organizationID, ...JSON.parse(String(init.body)) };
        status = failSave ? 409 : 200;
      } else {
        const terms = secondPage ? [saved, ...Array.from({ length: 19 }, (_, index) => { const id = `30000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`; return { ...saved, id, product_id: id, product_name: `Product ${index + 1}`, sku: `SKU-${index + 1}` }; })] : [saved];
        body = { items: url.searchParams.get("offset") === "20" ? [] : terms, next_offset: secondPage && url.searchParams.get("offset") !== "20" ? 20 : null };
      }
    }
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetch);
  render(<QueryClientProvider client={client}><OrganizationContext><SwitchOrganization /><Catalog /></OrganizationContext></QueryClientProvider>);
  return fetch;
}

async function openSupplier() {
  await screen.findByRole("option", { name: "Farm" });
  const panel = within(screen.getByRole("region", { name: "Supplier catalog terms" }));
  await userEvent.selectOptions(panel.getByLabelText("Catalog supplier"), supplierID);
  await panel.findByRole("cell", { name: "APPLE" });
  return panel;
}

async function fillTerms(panel: ReturnType<typeof within>, cost = "1.75") {
  const editor = panel.getByLabelText("Catalog product").closest("dialog");
  if (editor && !editor.hasAttribute("open")) {
    const trigger = panel.getAllByRole("button").find((button: HTMLElement) => button.getAttribute("aria-haspopup") === "dialog");
    if (trigger) await userEvent.click(trigger);
  }
  await userEvent.selectOptions(panel.getByLabelText("Catalog product"), productID);
  for (const [label, value] of [["Unit cost (THB per product unit)", cost], ["Minimum order (product units)", "2"], ["Pack multiple (product units)", "1"]]) {
    await userEvent.clear(panel.getByLabelText(label));
    if (value) await userEvent.type(panel.getByLabelText(label), value);
  }
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

describe("supplier catalog workspace", () => {
  it("treats malformed organization currency as unavailable and blocks new term saves", async () => {
    mount("organization_admin", false, false, undefined, "NOT_A_CURRENCY");
    await screen.findByRole("option", { name: "Farm" });
    const panel = within(screen.getByRole("region", { name: "Supplier catalog terms" }));
    await userEvent.selectOptions(panel.getByLabelText("Catalog supplier"), supplierID);
    expect(panel.getByRole("alert")).toHaveTextContent("Set an organization currency before saving supplier terms.");
    await userEvent.click(panel.getByRole("button", { name: "Add supplier terms" }));
    expect(await screen.findAllByRole("alert")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Save supplier terms" })).toBeDisabled();
  });

  it("saves exact persisted terms through the tenant API", async () => {
    const fetch = mount();
    const panel = await openSupplier();
    await fillTerms(panel);
    await userEvent.click(panel.getByRole("button", { name: "Save supplier terms" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/v1/supplier-products", expect.objectContaining({ method: "POST", body: JSON.stringify({ supplier_id: supplierID, product_id: productID, unit_cost_minor: 175, moq_milli: 2000, pack_milli: 1000 }) })));
    const request = fetch.mock.calls.find(([url, init]) => String(url).endsWith("/supplier-products") && init?.method === "POST");
    expect((request?.[1]?.headers as Headers).get("X-Organization-ID")).toBe(organizationID);
    await panel.findByText("Supplier terms saved.");
  });

  it("prefills saved values and preserves edits after a server conflict", async () => {
    mount("purchasing_manager", true);
    const panel = await openSupplier();
    await userEvent.click(panel.getByRole("button", { name: "Edit terms for Apples" }));
    expect(panel.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("1.25");
    await fillTerms(panel, "1.90");
    await userEvent.click(panel.getByRole("button", { name: "Save supplier terms" }));
    await panel.findByText("This record has changed. Refresh its saved state before trying again.");
    expect(panel.getByLabelText("Unit cost (THB per product unit)")).toHaveValue("1.90");
  });

  it.each(["", "1.001", "10000001"])("rejects invalid exact cost %s before mutation", async (cost) => {
    const fetch = mount();
    const panel = await openSupplier();
    await fillTerms(panel, cost);
    await userEvent.click(panel.getByRole("button", { name: "Save supplier terms" }));
    await waitFor(() => expect(panel.getByLabelText("Unit cost (THB per product unit)")).toHaveAttribute("aria-invalid", "true"));
    expect(fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it.each(["viewer", "inventory_operator", "branch_manager"])("keeps %s read-only", async (role) => {
    mount(role);
    const panel = await openSupplier();
    expect(panel.queryByRole("button", { name: "Save supplier terms" })).not.toBeInTheDocument();
    expect(panel.queryByRole("button", { name: "Edit terms for Apples" })).not.toBeInTheDocument();
    expect(panel.getByText(/Catalog permission is required/)).toBeInTheDocument();
  });

  it.each(["Unit cost (THB per product unit)", "Minimum order (product units)", "Pack multiple (product units)"])("retains and bounds raw %s text", async (label) => {
    const fetch = mount();
    const panel = await openSupplier();
    await fillTerms(panel);
    const input = panel.getByLabelText(label);
    for (const value of ["1e", "000000000000000000000000000000001"]) {
      fireEvent.change(input, { target: { value } });
      await userEvent.click(panel.getByRole("button", { name: "Save supplier terms" }));
      await waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
      expect(input).toHaveValue(value);
      expect(fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    }
  });

  it.each([["0", "0.001", "0.001", 0, 1, 1], ["10000000", "1000000000", "1000000000", 1000000000, 1000000000000, 1000000000000], ["0001.75", "0002", "0001", 175, 2000, 1000]])("sends exact supplier term bounds %s/%s/%s", async (cost, minimum, pack, expectedCost, expectedMOQ, expectedPack) => {
    const fetch = mount("purchasing_manager", true);
    const panel = await openSupplier();
    await fillTerms(panel);
    for (const [label, value] of [["Unit cost (THB per product unit)", cost], ["Minimum order (product units)", minimum], ["Pack multiple (product units)", pack]]) fireEvent.change(panel.getByLabelText(label), { target: { value } });
    await userEvent.click(panel.getByRole("button", { name: "Save supplier terms" }));
    await panel.findByText("This record has changed. Refresh its saved state before trying again.");
    const request = fetch.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(JSON.parse(String(request[1]?.body))).toEqual({ supplier_id: supplierID, product_id: productID, unit_cost_minor: expectedCost, moq_milli: expectedMOQ, pack_milli: expectedPack });
    expect(panel.getByLabelText("Unit cost (THB per product unit)")).toHaveValue(cost);
    expect(panel.getByLabelText("Minimum order (product units)")).toHaveValue(minimum);
    expect(panel.getByLabelText("Pack multiple (product units)")).toHaveValue(pack);
  });

  it("fails closed while membership is unresolved", async () => {
    mount(null);
    const panel = await openSupplier();
    expect(panel.queryByRole("button", { name: "Save supplier terms" })).not.toBeInTheDocument();
  });

  it("uses server paging and discards supplier selection across tenants", async () => {
    const fetch = mount("organization_admin", false, true);
    const panel = await openSupplier();
    await userEvent.click(panel.getByRole("button", { name: "Next terms page" }));
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => String(url).includes("supplier-products?") && String(url).includes("offset=20"))).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: "Switch catalog tenant" }));
    expect(panel.queryByRole("button", { name: "Save supplier terms" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Catalog supplier")).toHaveValue("");
  });

  it("locks same-supplier draft navigation while saving and isolates late tenant responses", async () => {
    let finishSave!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { finishSave = resolve; });
    mount("organization_admin", false, true, pending);
    const panel = await openSupplier();
    await fillTerms(panel);
    await userEvent.click(panel.getByRole("button", { name: "Save supplier terms" }));
    await waitFor(() => expect(panel.getByRole("button", { name: "Edit terms for Apples" })).toBeDisabled());
    expect(panel.getByRole("button", { name: "Next terms page" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Switch catalog tenant" }));
    await act(async () => { finishSave(new Response(JSON.stringify(saved), { status: 200 })); });
    const currentPanel = within(screen.getByRole("region", { name: "Supplier catalog terms" }));
    expect(currentPanel.queryByText("Supplier terms saved.")).not.toBeInTheDocument();
    expect(currentPanel.getByLabelText("Catalog supplier")).toHaveValue("");
  });
});
