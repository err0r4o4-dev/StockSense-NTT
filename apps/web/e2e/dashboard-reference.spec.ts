import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const organization = "00000000-0000-4000-8000-000000000001";
const snapshot = { product_count: 1248, branch_count: 12, total_on_hand_milli: 12001, open_purchase_orders: 0, movement_count: 342, evaluated_at: "2026-10-25T00:00:00Z" };

// Explicit presentation fixtures only; these do not verify live aggregate calculations.
async function fixture(page: Page, locale: string, series?: Array<{ date: string; quantity_milli: number }>) {
  const writes: string[] = [];
  await page.addInitScript(({ organization, locale }) => {
    sessionStorage.setItem("stocksense.organizationId", organization);
    localStorage.setItem("stocksense.locale", locale);
  }, { organization, locale });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") writes.push(path);
    const membership = { id: organization, organization_id: organization, name: "StockSense reference workspace", role: "viewer", branch_ids: [] };
    if (path.endsWith("/realtime")) return route.fulfill({ contentType: "text/event-stream", body: `event: revision\ndata: ${JSON.stringify({ revision: "a".repeat(64), scope: "b".repeat(64) })}\n\n` });
    let body: unknown = { items: [], next_offset: null };
    if (path.endsWith("/me")) body = { subject: "dashboard-presentation", memberships: [membership] };
    if (path.endsWith("/organizations")) body = { items: [membership] };
    if (path.endsWith("/dashboard")) {
      expect(request.headers()["x-organization-id"]).toBe(organization);
      body = { ...snapshot, ...(series ? { sales_series: series } : {}) };
    }
    await route.fulfill({ json: body });
  });
  return writes;
}

test.describe("reference dashboard (intercepted presentation)", () => {
  test.skip(process.env.REAL_E2E === "1", "These fixtures do not verify Cognito, PostgreSQL or monetary sales aggregates.");

  for (const locale of ["en", "th"]) for (const width of [1836, 390]) {
    test(`${locale} ${width}px layout, truthful empty panels and keyboard CSV export`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      const writes = await fixture(page, locale);
      await page.goto("/dashboard");
      await expect(page.getByRole("heading", { name: locale === "th" ? "แดชบอร์ด" : "Dashboard", exact: true })).toBeVisible();
      await expect(page.locator(".dashboard-metrics > article")).toHaveCount(5);
      await expect(page.getByRole("article", { name: locale === "th" ? "จำนวนสินค้า" : "product count", exact: true })).toContainText("1,248");
      await expect(page.getByRole("article", { name: locale === "th" ? "ยอดขายทั้งหมด" : "Total sales", exact: true })).toContainText("—");
      await expect(page.locator(".dashboard-charts > .panel")).toHaveCount(2);
      await expect(page.locator(".dashboard-details > .panel")).toHaveCount(3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width > 960) {
        const boxes = await page.locator(".dashboard-metrics > article").evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().top));
        expect(new Set(boxes).size).toBe(1);
      }
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: info.outputPath(`dashboard-${locale}-${width}.png`), fullPage: true, animations: "disabled" });
      const exportButton = page.getByRole("button", { name: locale === "th" ? "ส่งออกรายงาน" : "Export report", exact: true });
      await exportButton.focus();
      await expect(exportButton).toBeFocused();
      const downloadEvent = page.waitForEvent("download");
      await page.keyboard.press("Enter");
      const download = await downloadEvent;
      expect(download.suggestedFilename()).toBe("stocksense-dashboard.csv");
      const report = await readFile((await download.path())!, "utf8");
      expect(report).toContain('"12001"');
      expect(report).toContain('"0"');
      expect(report).not.toContain(locale === "th" ? "ยอดขายทั้งหมด" : "Total sales");
      expect(writes).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test("quantity chart intervals preserve the raw observations and remain usable on mobile", async ({ page }, info) => {
    await page.setViewportSize({ width: 1836, height: 1000 });
    await fixture(page, "th", Array.from({ length: 24 }, (_, index) => ({ date: `2026-10-${String(index + 1).padStart(2, "0")}`, quantity_milli: 1000 + index * 100 })));
    await page.goto("/dashboard");
    await expect(page.locator(".recharts-surface")).toBeVisible();
    await page.getByRole("button", { name: "รายสัปดาห์", exact: true }).click();
    await expect(page.getByRole("button", { name: "รายสัปดาห์", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByText("ดูข้อมูลการขาย", { exact: true }).click();
    await expect(page.getByRole("table", { name: "ข้อมูลแนวโน้มยอดขาย" })).toContainText("1,000");
    await expect(page.getByRole("table", { name: "ข้อมูลแนวโน้มยอดขาย" }).locator("tbody tr")).toHaveCount(24);
    await page.getByText("ดูข้อมูลการขาย", { exact: true }).click();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("dashboard-quantity-chart-desktop.png"), fullPage: true, animations: "disabled" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "รายเดือน", exact: true }).click();
    await expect(page.getByRole("button", { name: "รายเดือน", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".recharts-surface")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: info.outputPath("dashboard-quantity-chart-mobile.png"), fullPage: true, animations: "disabled" });
  });

  test("a denied dashboard exposes retry without exporting stale data", async ({ page }) => {
    await fixture(page, "en");
    await page.route("**/api/v1/dashboard", (route) => route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "private server detail" } } }));
    await page.goto("/dashboard");
    await expect(page.getByRole("alert")).toContainText("Permission required");
    await expect(page.getByRole("button", { name: "Export report", exact: true })).toHaveCount(0);
    await expect(page.getByText("private server detail")).toHaveCount(0);
    await page.route("**/api/v1/dashboard", (route) => route.fulfill({ json: snapshot }));
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(page.getByRole("button", { name: "Export report", exact: true })).toBeVisible();
  });
});
