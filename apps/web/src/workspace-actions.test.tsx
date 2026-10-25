import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "./app";
import { Catalog } from "./features/products/catalog-page";
import { Inventory, Intelligence } from "./features/operations";
import { SalesImport } from "./features/imports/sales-import";
import { PurchaseOrders, Transfers, Replenishments } from "./features/workflows";
import { Approvals } from "./features/approvals/approvals";
import { I18nProvider } from "./i18n/provider";

const organization = "00000000-0000-4000-8000-000000000001";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

it.each([
  [Catalog, "categories", "Add category"],
  [Inventory, "counts", "Save count draft"],
  [Inventory, "adjustments", "Record inventory adjustment"],
  [Intelligence, "forecasts", "Request forecast"],
  [SalesImport, "history", "Import sales data"],
  [Approvals, "policies", "Create approval policy"],
] as const)("places %s / %s launcher beside the heading and opening makes no writes", async (Component, view, label) => {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ items: [] })));
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "organization_admin" }] });
  client.setQueryData(["me"], { subject: "workspace-fixture", memberships: [{ organization_id: organization, role: "organization_admin", branch_ids: [] }] });
  render(<I18nProvider initialLocale="en"><QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Component view={view} /></OrganizationContext></MemoryRouter></QueryClientProvider></I18nProvider>);
  const launcher = await screen.findByRole("button", { name: label, expanded: false });
  expect(screen.getByRole("heading", { level: 1 }).closest(".page-title")).toContainElement(launcher);
  await userEvent.click(launcher);
  expect(await screen.findByRole("dialog", { name: label })).toBeVisible();
  expect(fetcher.mock.calls.every((call) => !((call as unknown[])[1] as RequestInit | undefined)?.method || ((call as unknown[])[1] as RequestInit).method === "GET")).toBe(true);
});

it.each([
  [PurchaseOrders, "Create purchase order", "/purchase-orders/new"],
  [Transfers, "Create transfer", "/transfers/new"],
  [Replenishments, "Create replenishment", "/replenishments/new"],
] as const)("provides a heading link to the existing creation route for %s", (Component, label, href) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [] }))));
  render(<I18nProvider initialLocale="en"><QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Component view="list" /></OrganizationContext></MemoryRouter></QueryClientProvider></I18nProvider>);
  const title = screen.getByRole("heading", { level: 1 }).closest(".page-title")! as HTMLElement;
  expect(within(title).getByRole("link", { name: label })).toHaveAttribute("href", href);
});
