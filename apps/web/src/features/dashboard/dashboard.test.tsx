import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { Dashboard, OrganizationContext, useOrganization } from "../../app";
import { I18nProvider } from "../../i18n/provider";
import { LanguageSelect } from "../../i18n/language-select";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

it("translates server dashboard metrics when switching to Thai and preserves their units", async () => {
  sessionStorage.setItem("stocksense.organizationId", "organization-a");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ total_on_hand_milli: 12000, open_purchase_orders: 0, movement_count: 3, sales_series: [] }), { status: 200 })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<I18nProvider initialLocale="en"><QueryClientProvider client={client}><OrganizationContext><LanguageSelect /><Dashboard /></OrganizationContext></QueryClientProvider></I18nProvider>);
  expect(await screen.findByText("total on hand milli")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "TH" }));
  expect(screen.getByText("สินค้าคงเหลือทั้งหมด (หน่วยย่อย 1/1000)")).toBeVisible();
  expect(screen.getByText("ใบสั่งซื้อที่ยังเปิดอยู่")).toBeVisible();
  expect(screen.getByText("จำนวนรายการเคลื่อนไหวสินค้า")).toBeVisible();
  expect(screen.getByText("12,000")).toBeVisible();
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
