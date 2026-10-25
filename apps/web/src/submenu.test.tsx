import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, Shell, useOrganization } from "./app";
import { OperationalRoutes } from "./routes";
import { I18nProvider } from "./i18n/provider";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

function SwitchOrganization() { const { setOrganizationId } = useOrganization(); return <button onClick={() => setOrganizationId("00000000-0000-4000-8000-000000000002")}>Switch organization fixture</button>; }

function mount(path: string, locale: "en" | "th" = "en") {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [] }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [] });
  return render(<I18nProvider initialLocale={locale}><QueryClientProvider client={client}><OrganizationContext><MemoryRouter initialEntries={[path]}><Shell><SwitchOrganization /><OperationalRoutes /></Shell></MemoryRouter></OrganizationContext></QueryClientProvider></I18nProvider>);
}

it.each(["en", "th"] as const)("keeps forecasts available without offering plan simulations in %s", async (locale) => {
  mount("/intelligence/forecasts", locale);
  expect(await screen.findByRole("heading", { level: 1, name: locale === "th" ? "พยากรณ์ความต้องการ" : "Demand forecasts" })).toBeVisible();
  expect(screen.queryByRole("link", { name: /Simulate a plan|จำลองแผน/ })).not.toBeInTheDocument();
});

it("returns a retired simulation bookmark to the dashboard", async () => {
  mount("/intelligence/simulations");
  expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Run simulation" })).not.toBeInTheDocument();
});

it("opens purchase receiving directly, expands its parent and excludes creation/history workspaces", async () => {
  mount("/purchase-orders/receive");
  expect(await screen.findByRole("heading", { level: 1, name: "Receive purchase order" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Purchase orders", expanded: true })).toBeVisible();
  expect(screen.getByRole("link", { name: "Receive purchase order" })).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("heading", { name: "Create purchase order" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Goods receipts history" })).not.toBeInTheDocument();
});

it("opens submenu tasks with keyboard and retains active selection after switching groups", async () => {
  mount("/dashboard");
  const parent = screen.getByRole("button", { name: "Purchase orders" });
  parent.focus();
  await userEvent.keyboard("{Enter}");
  expect(parent).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{Enter}");
  await userEvent.click(screen.getByRole("link", { name: "Purchase order list" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Purchase order list" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Inventory" }));
  expect(screen.getByRole("link", { name: "Purchase order list" })).toHaveAttribute("aria-current", "page");
});

it("does not expose create shortcuts that are already available as list page actions", async () => {
  mount("/dashboard");

  for (const createLabel of ["Create purchase order", "Create transfer", "Create replenishment", "Import sales data"] as const) {
    expect(screen.queryByRole("link", { name: createLabel })).not.toBeInTheDocument();
  }
});

it("opens sales import history from the sales area entry after hiding the import shortcut", async () => {
  mount("/sales");
  expect(await screen.findByRole("heading", { level: 1, name: "Sales import history" })).toBeVisible();
});

it.each([
  ["/catalog/products", "Products"], ["/catalog/categories", "Product categories"],
  ["/catalog/suppliers", "Suppliers"], ["/catalog/supplier-terms", "Supplier catalog terms"],
  ["/locations/branches", "Branches"], ["/locations/storage", "Storage locations"],
  ["/inventory/balances", "Inventory balances"], ["/inventory/movements", "Stock movements"],
  ["/inventory/adjustments", "Adjust stock"], ["/inventory/counts", "Count stock"],
  ["/inventory/count-history", "Count history"], ["/sales/new", "Import sales data"],
  ["/sales/history", "Sales import history"], ["/intelligence/forecasts", "Demand forecasts"],
  ["/intelligence/risks", "Risks and recommendations"],
  ["/purchase-orders/list", "Purchase order list"], ["/purchase-orders/receipts", "Purchase receipt history"],
  ["/approvals/inbox", "Pending approvals"], ["/approvals/history", "Approval history"],
  ["/approvals/policies", "Approval policies"], ["/transfers/list", "Transfer list"],
  ["/transfers/new", "Create transfer"], ["/transfers/dispatch", "Dispatch transfers"],
  ["/transfers/receive", "Receive transfers"], ["/transfers/receipts", "Transfer receipt history"],
  ["/replenishments/list", "Replenishment list"], ["/replenishments/new", "Create replenishment"],
])("opens task %s without falling back to dashboard", async (path, title) => {
  mount(path);
  expect(await screen.findByRole("heading", { level: 1, name: title })).toBeVisible();
  expect(within(screen.getByRole("main")).getAllByRole("heading", { level: 1 })).toHaveLength(1);
});

it("preserves old purchase links and translates the new navigation into Thai", async () => {
  mount("/purchase-orders", "th");
  expect(await screen.findByRole("heading", { level: 1, name: "รายการใบสั่งซื้อ" })).toBeVisible();
  expect(screen.getByRole("link", { name: "รับสินค้าตามใบสั่งซื้อ" })).toHaveAttribute("href", "/purchase-orders/receive");
});


it.each([
  ["/transfers/new", "Quantity (product units)"],
  ["/replenishments/new", "Quantity (product units)"],
])("conceals the previous organization's draft on %s", async (path, field) => {
  sessionStorage.setItem("stocksense.organizationId", "00000000-0000-4000-8000-000000000001");
  mount(path);
  const input = await screen.findByLabelText(field);
  await userEvent.type(input, "12345");
  await userEvent.click(screen.getByRole("button", { name: "Switch organization fixture" }));
  expect(screen.getByLabelText(field)).toHaveValue("");
});
