import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { I18nProvider } from "../../i18n/provider";
import { Approvals } from "./approvals";

const organization = "00000000-0000-4000-8000-000000000001";
const transferId = "00000000-0000-4000-8000-000000000002";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

it("localizes approval enums and numbers while preserving server-provided names", async () => {
  sessionStorage.setItem("stocksense.organizationId", organization);
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    const body = url.endsWith("/organizations")
      ? { items: [{ id: organization, role: "organization_admin" }] }
      : url.includes("/purchase-orders?") ? { items: [], next_offset: null }
      : url.includes("/transfers?") ? { items: [{
        id: transferId, source_location_id: "src", destination_location_id: "dst",
        source_name: "Original North Depot", destination_name: "Original South Shop", status: "pending_approval", version: 2,
        approval_step_index: 0, approval_steps: [{ approver_role: "branch_manager", allow_self_approval: false }],
        approval_expires_at: "2099-11-20T12:00:00Z", items: [{ product_id: "original-product", quantity_milli: 2000 }],
      }], next_offset: null }
      : { items: [], next_offset: null };
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<I18nProvider initialLocale="th"><QueryClientProvider client={client}><OrganizationContext><Approvals /></OrganizationContext></QueryClientProvider></I18nProvider>);
  const transferTab = await screen.findByRole("button", { name: "การโอนสินค้า" });
  transferTab.click();
  await screen.findByText("Original North Depot → Original South Shop");
  expect(screen.getByText("Original North Depot → Original South Shop")).toBeVisible();
  await screen.getByRole("button", { name: /ตรวจสอบรายการโอน/ }).click();
  expect(screen.getByText("รออนุมัติ")).toBeVisible();
  expect(screen.getByText("ผู้จัดการสาขา")).toBeVisible();
  const transferItem = screen.getByRole("dialog", { name: "ตรวจสอบรายการโอน" }).querySelector("ul li");
  expect(transferItem).toHaveTextContent("2");
  expect(transferItem).not.toHaveTextContent("thousandths");
  expect(screen.getByText(/20 พ.ย. 2099/)).toBeVisible();
  expect(screen.getByText("Original North Depot → Original South Shop")).toBeVisible();
});





