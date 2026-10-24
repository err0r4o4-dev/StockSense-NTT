import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { I18nProvider } from "./provider";
import { InventoryBalances } from "../features/inventory-balances";

const organization = "00000000-0000-4000-8000-000000000001";
const location = "00000000-0000-4000-8000-000000000002";
const product = "00000000-0000-4000-8000-000000000003";
const branch = "00000000-0000-4000-8000-000000000004";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("formats persisted balance values and timestamps in Thai while preserving identities and exact units", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [{
    organization_id: organization, location_id: location, product_id: product, branch_id: branch,
    on_hand_milli: 123456, reserved_milli: 1250, available_milli: 122206,
    updated_at: "2026-10-20T15:00:00Z", sku: "00001", product_name: "Saved rice",
    location_name: "Saved backroom", kind: "backroom",
  }] }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<I18nProvider initialLocale="th"><QueryClientProvider client={client}><InventoryBalances organizationId={organization} /></QueryClientProvider></I18nProvider>);

  const table = await screen.findByRole("table", { name: "รายการสินค้าคงเหลือ" });
  expect(table).toHaveTextContent("123.456");
  expect(table).toHaveTextContent("1.25");
  expect(table).toHaveTextContent("122.206");
  expect(table).toHaveTextContent("20 ต.ค. 2026");
  expect(table).not.toHaveTextContent("2026-10-20T15:00:00Z");
  expect(table).toHaveTextContent("Saved rice");
  expect(table).toHaveTextContent("00001");
  expect(table).toHaveTextContent(product);
  expect(table).toHaveTextContent(location);
  expect(table).toHaveTextContent(branch);
  expect(table).toHaveTextContent("ห้องเก็บสินค้า");
  expect(within(table).getByRole("cell", { name: "1.25" })).toBeVisible();
});
