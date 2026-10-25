import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { Dashboard, OrganizationContext, useOrganization } from "../../app";
import { I18nProvider } from "../../i18n/provider";
import { LanguageSelect } from "../../i18n/language-select";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

it("renders server product rankings, branch totals and category shares in product units", async () => {
  sessionStorage.setItem("stocksense.organizationId", "organization-a");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
    sales_total_milli: 10000, sales_series: [],
    best_selling_products: [{ product_id: "product-a", sku: "DEMO-TEA", name: "Demo tea", quantity_milli: 6500, share_bps: 6500 }],
    sales_by_branch: [{ branch_id: "branch-a", name: "Bangkok demo", quantity_milli: 10000, share_bps: 10000 }],
    sales_by_category: [{ category_id: "category-a", name: "Beverages demo", quantity_milli: 7500, share_bps: 7500 }, { category_id: null, name: null, quantity_milli: 2500, share_bps: 2500 }],
  }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><OrganizationContext><Dashboard /></OrganizationContext></QueryClientProvider>);
  expect(await screen.findByText("Demo tea")).toBeVisible();
  expect(screen.getByText("DEMO-TEA")).toBeVisible();
  expect(screen.getByText("Bangkok demo")).toBeVisible();
  expect(screen.getByText("Beverages demo")).toBeVisible();
  expect(screen.getByText("Uncategorized")).toBeVisible();
  expect(screen.getByText("75%")).toBeVisible();
  expect(screen.getByText("6.5")).toBeVisible();
  expect(screen.queryByText("No category breakdown yet")).not.toBeInTheDocument();
  expect(screen.queryByText("Product sales rankings are not available yet.")).not.toBeInTheDocument();
});

it("translates server dashboard metrics when switching to Thai and preserves their units", async () => {
  sessionStorage.setItem("stocksense.organizationId", "organization-a");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ total_on_hand_milli: 12000, open_purchase_orders: 0, movement_count: 3, sales_series: [] }), { status: 200 })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<I18nProvider initialLocale="en"><QueryClientProvider client={client}><OrganizationContext><LanguageSelect /><Dashboard /></OrganizationContext></QueryClientProvider></I18nProvider>);
  expect(await screen.findByText("On hand (product units)")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "TH" }));
  expect(screen.getByText("สินค้าคงเหลือทั้งหมด (หน่วยสินค้า)")).toBeVisible();
  expect(screen.getByText("ใบสั่งซื้อที่ยังเปิดอยู่")).toBeVisible();
  expect(screen.getByText("จำนวนรายการเคลื่อนไหวสินค้า")).toBeVisible();
  expect(screen.getByText("12")).toBeVisible();
  expect(screen.getByText("0")).toBeVisible();
  expect(screen.getByText("3")).toBeVisible();
  expect(screen.queryByText("total on hand milli")).not.toBeInTheDocument();
});

function Selection() {
  const { setOrganizationId } = useOrganization();
  return <><button onClick={() => setOrganizationId("organization-a")}>Select organization</button><button onClick={() => setOrganizationId("")}>Clear selection</button></>;
}

it("asks for an organization without fetching or showing endless loading, and hides metrics after clearing selection", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ product_count: 2, sales_series: [] }), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><OrganizationContext><Selection /><Dashboard /></OrganizationContext></QueryClientProvider>);
  expect(screen.getByText(/select an organization/i)).toBeVisible();
  expect(screen.queryByText(/loading dashboard/i)).not.toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Select organization" }));
  expect(await screen.findByText("product count")).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(new Headers(fetcher.mock.calls[0][1].headers).get("X-Organization-ID")).toBe("organization-a");
  await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));
  expect(screen.getByText(/select an organization/i)).toBeVisible();
  expect(screen.queryByText("product count")).not.toBeInTheDocument();
});

it("distinguishes unavailable sales and profit from actual zero counts and offers a report only after data loads", async () => {
  sessionStorage.setItem("stocksense.organizationId", "organization-a");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ product_count: 0, branch_count: 0, total_on_hand_milli: 0, open_purchase_orders: 0, movement_count: 0, sales_total_milli: 12000, sales_series: [{ date: "2026-10-25", quantity_milli: 12000 }], evaluated_at: "2026-10-25T00:00:00Z" }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><OrganizationContext><Dashboard /></OrganizationContext></QueryClientProvider>);
  const sales = await screen.findByRole("article", { name: "Total sales" });
  expect(within(sales).getByText("12")).toBeVisible();
  expect(within(sales).queryByText("0")).not.toBeInTheDocument();
  expect(within(screen.getByRole("article", { name: "Gross profit (estimated)" })).getByText("—")).toBeVisible();
  expect(within(screen.getByRole("article", { name: "product count" })).getByText("0")).toBeVisible();
  expect(screen.getByRole("button", { name: "Export report" })).toBeEnabled();
  expect(screen.getByRole("heading", { name: "Sales by category" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Best-selling products" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Sales by branch" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Inventory status" })).toBeVisible();
});

it("keeps total sales unavailable when the server has no sales observations", async () => {
  sessionStorage.setItem("stocksense.organizationId", "organization-a");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ sales_total_milli: 0, sales_series: [] }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><OrganizationContext><Dashboard /></OrganizationContext></QueryClientProvider>);
  const sales = await screen.findByRole("article", { name: "Total sales" });
  expect(within(sales).getByText("—")).toBeVisible();
});

it("shows server-evaluated stock health counts and low-stock total", async () => {
  sessionStorage.setItem("stocksense.organizationId", "organization-a");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ product_count: 5, branch_count: 1, total_on_hand_milli: 12000, open_purchase_orders: 1, movement_count: 3, low_stock_count: 3, healthy_stock_count: 2, warning_stock_count: 2, critical_stock_count: 1, evaluated_at: "2026-10-25T00:00:00Z" }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><OrganizationContext><Dashboard /></OrganizationContext></QueryClientProvider>);
  expect(await screen.findByRole("article", { name: "Low-stock product-branch pairs" })).toHaveTextContent("3");
  expect(screen.getByText("Critical")).toBeVisible();
  expect(screen.getByText("Warning")).toBeVisible();
  expect(screen.getByText("Healthy")).toBeVisible();
});

it("conceals the previous organization's report and metrics while the next organization loads", async () => {
  sessionStorage.setItem("stocksense.organizationId", "organization-a");
  const first = { product_count: 7, sales_series: [] };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(first))).mockImplementation(() => new Promise(() => {})));
  function Switch() { const { setOrganizationId } = useOrganization(); return <button onClick={() => setOrganizationId("organization-b")}>Switch organization</button>; }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><OrganizationContext><Switch /><Dashboard /></OrganizationContext></QueryClientProvider>);
  expect(await screen.findByRole("button", { name: "Export report" })).toBeEnabled();
  await userEvent.click(screen.getByRole("button", { name: "Switch organization" }));
  expect(screen.queryByText("7")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Export report" })).not.toBeInTheDocument();
  expect(screen.getByText("Loading dashboard…")).toBeVisible();
});
