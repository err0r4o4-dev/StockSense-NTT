import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, Shell } from "../app";
import { Catalog } from "../features/products/catalog-page";
import { I18nProvider } from "./provider";
import { detectLocale, createTranslator, formatDate, formatNumber, formatMoney } from "./core";
import { LanguageSelect } from "./language-select";

// These catch wrong locale priority, remounting forms, untranslated errors, or rounded quantities.
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); vi.unstubAllGlobals(); });

it("prefers a supported saved locale, then browser languages, then English", () => {
  expect(detectLocale("th", ["en-US"])).toBe("th");
  expect(detectLocale("xx", ["fr", "th-TH"])).toBe("th");
  expect(detectLocale(null, ["en-GB", "th"])).toBe("en");
  expect(detectLocale(null, ["fr-FR"])).toBe("en");
});

it("interpolates without HTML, preserves missing text and formats without changing units", () => {
  const t = createTranslator("th");
  expect(t("Enter a whole number from 0 to {p0}.", { p0: 89 })).toBe("กรอกจำนวนเต็มตั้งแต่ 0 ถึง 89");
  expect(formatNumber(1250, "th")).toBe("1,250");
  expect(formatNumber(1.125, "en")).toBe("1.125");
  expect(formatMoney(1250, "THB", "en")).toContain("12.50");
  expect(formatDate("2026-10-22", "th")).toContain("2026");
  expect(formatDate("not-a-date", "th")).toBe("not-a-date");
});

it("switches shell and validation immediately while preserving draft and organization", async () => {
  const org = "00000000-0000-4000-8000-000000000001";
  sessionStorage.setItem("stocksense.organizationId", org);
  vi.stubGlobal("fetch", vi.fn(async (input) => new Response(JSON.stringify({ items: String(input).endsWith("/organizations") ? [{ id: org, name: "Original organization", role: "organization_admin" }] : [] }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<I18nProvider initialLocale="en"><QueryClientProvider client={client}><OrganizationContext><MemoryRouter initialEntries={["/catalog"]}><Shell><Catalog /></Shell></MemoryRouter></OrganizationContext></QueryClientProvider></I18nProvider>);
  await screen.findByRole("option", { name: /Original organization/ });
  await userEvent.click(await screen.findByRole("button", { name: "Add product" }));
  await userEvent.type(screen.getByLabelText("Product name"), "Original product ไทย");
  const safety = screen.getByLabelText("Safety stock (product units)");
  await userEvent.type(safety, "1.0001");
  await userEvent.click(screen.getByRole("button", { name: "Create product" }));
  expect(await screen.findByText("Enter an exact amount within the supported range.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "TH" }));
  expect(screen.getByRole("button", { name: "แค็ตตาล็อก" })).toBeVisible();
  expect(screen.getByLabelText("ชื่อสินค้า")).toHaveValue("Original product ไทย");
  expect(screen.getByText("กรอกจำนวนที่แน่นอนภายในช่วงที่รองรับ โดยใช้ทศนิยมไม่เกินที่กำหนด")).toBeVisible();
  expect(screen.getByLabelText("องค์กร", { exact: true })).toHaveValue(org);
  expect(document.documentElement.lang).toBe("th");
  expect(localStorage.getItem("stocksense.locale")).toBe("th");
  expect(screen.getByLabelText("สต็อกสำรอง (หน่วยสินค้า)")).toHaveValue("1.0001");
});

it("restores the saved language on a fresh mount and works when storage is blocked", async () => {
  localStorage.setItem("stocksense.locale", "th");
  const view = render(<I18nProvider><LanguageSelect /></I18nProvider>);
  expect(screen.getByRole("button", { name: "TH" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "EN" })).toHaveAttribute("aria-pressed", "false");
  view.unmount();
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  render(<I18nProvider initialLocale="en"><LanguageSelect /></I18nProvider>);
  await userEvent.click(screen.getByRole("button", { name: "TH" }));
  expect(screen.getByRole("button", { name: "TH" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "EN" })).toHaveAttribute("aria-pressed", "false");
  vi.restoreAllMocks();
});
it("keeps invalid calendar dates literal instead of silently changing the saved date", () => {
  expect(formatDate("2026-02-30", "th")).toBe("2026-02-30");
  expect(createTranslator("th")("A future untranslated label")).toBe("A future untranslated label");
});

it("formats large minor-unit amounts without rounding their exact cents", () => {
  expect(formatMoney(8999999999999999, "THB", "en")).toBe("THB 89,999,999,999,999.99");
  expect(formatMoney(-1, "EUR", "en")).toBe("-€0.01");
});
