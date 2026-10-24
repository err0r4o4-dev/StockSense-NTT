import { expect, test } from "@playwright/test";

const tasks = [
  ["/catalog/products", "Products"], ["/catalog/categories", "Product categories"], ["/catalog/suppliers", "Suppliers"], ["/catalog/supplier-terms", "Supplier catalog terms"],
  ["/locations/branches", "Branches"], ["/locations/storage", "Storage locations"],
  ["/inventory/balances", "Inventory balances"], ["/inventory/movements", "Stock movements"], ["/inventory/adjustments", "Adjust stock"], ["/inventory/counts", "Count stock"], ["/inventory/count-history", "Count history"],
  ["/sales/new", "Import sales data"], ["/sales/history", "Sales import history"], ["/intelligence/forecasts", "Demand forecasts"], ["/intelligence/risks", "Risks and recommendations"],
  ["/purchase-orders/list", "Purchase order list"], ["/purchase-orders/new", "Create purchase order"], ["/purchase-orders/receive", "Receive purchase order"], ["/purchase-orders/receipts", "Purchase receipt history"],
  ["/approvals/inbox", "Pending approvals"], ["/approvals/history", "Approval history"], ["/approvals/policies", "Approval policies"],
  ["/transfers/list", "Transfer list"], ["/transfers/new", "Create transfer"], ["/transfers/dispatch", "Dispatch transfers"], ["/transfers/receive", "Receive transfers"], ["/transfers/receipts", "Transfer receipt history"],
  ["/replenishments/list", "Replenishment list"], ["/replenishments/new", "Create replenishment"],
] as const;

test.describe("task submenus (intercepted presentation)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures do not establish real signed-session or database acceptance.");
  test.beforeEach(async ({ page }) => {
    const id = "00000000-0000-4000-8000-000000000001";
    await page.addInitScript((organization) => { sessionStorage.setItem("stocksense.organizationId", organization); if (!localStorage.getItem("stocksense.locale")) localStorage.setItem("stocksense.locale", "en"); }, id);
    await page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const membership = { id, organization_id: id, name: "Presentation organization", role: "organization_admin", branch_ids: [] };
      return route.fulfill({ json: path.endsWith("/me") ? { subject: "submenu-presentation", memberships: [membership] } : { items: path.endsWith("/organizations") ? [membership] : [], next_offset: null } });
    });
  });

  for (const width of [1440, 390, 320]) {
    test(`retired simulation bookmarks and search stay unavailable at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const locale of ["en", "th"]) {
        await page.goto("/dashboard");
        await page.evaluate((value) => localStorage.setItem("stocksense.locale", value), locale);
        await page.goto("/intelligence/simulations");
        await expect(page).toHaveURL(/\/dashboard$/);
        await expect(page.locator('a[href="/intelligence/simulations"]')).toHaveCount(0);
        await page.goto("/intelligence/forecasts");
        await expect(page.getByRole("heading", { level: 1, name: locale === "th" ? "พยากรณ์ความต้องการ" : "Demand forecasts", exact: true })).toBeVisible();
        const search = page.getByRole("searchbox");
        await search.fill(locale === "th" ? "จำลองแผน" : "Simulate a plan");
        await expect(page.locator('.workspace-search-results a[href="/intelligence/simulations"]')).toHaveCount(0);
        await search.clear();
        await page.goto("/intelligence/risks");
        await expect(page.getByRole("heading", { level: 1, name: locale === "th" ? "ความเสี่ยงและคำแนะนำ" : "Risks and recommendations", exact: true })).toBeVisible();
      }
    });

    test(`remembers each submenu choice after reload at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/catalog/products");
      const openDrawer = async () => {
        if (width <= 960) await page.getByRole("button", { name: /Open navigation|เปิดเมนูนำทาง/, exact: true }).click();
      };
      await openDrawer();
      const groups = page.locator(".task-navigation .navigation-toggle");
      await expect(groups).toHaveCount(9);
      await expect(page.locator('.task-navigation .navigation-toggle[aria-expanded="true"]')).toHaveCount(9);
      await page.screenshot({ path: testInfo.outputPath(`all-submenus-${width}.png`), fullPage: true, animations: "disabled" });
      const catalog = page.locator('[aria-controls="navigation-catalog"]');
      const inventory = page.locator('[aria-controls="navigation-inventory"]');
      const transfers = page.locator('[aria-controls="navigation-transfers"]');
      await catalog.click();
      await inventory.click();
      await transfers.click();
      await transfers.click();
      await page.reload();
      await openDrawer();
      await expect(catalog).toHaveAttribute("aria-expanded", "false");
      await expect(catalog).toHaveClass(/current/);
      await expect(inventory).toHaveAttribute("aria-expanded", "false");
      await expect(transfers).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator('.task-navigation .navigation-toggle[aria-expanded="true"]')).toHaveCount(7);
      await catalog.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator('.sidebar a[href="/catalog/products"]')).toHaveAttribute("aria-current", "page");
      if (width <= 960) await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "TH", exact: true }).click();
      await page.reload();
      await openDrawer();
      await expect(catalog).toHaveText("แค็ตตาล็อก");
      await expect(catalog).toHaveAttribute("aria-expanded", "true");
      await expect(inventory).toHaveAttribute("aria-expanded", "false");
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("stocksense.navigation.expanded.v1")!))).toMatchObject({ "/catalog": true, "/inventory": false, "/transfers": true });
    });

    test(`opens every task directly and operates the drawer at ${width}px`, async ({ page }, testInfo) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: 900 });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      for (const [path, title] of tasks) {
        await page.goto(path);
        await expect(page.getByRole("heading", { name: title, level: 1, exact: true })).toBeVisible();
        await expect(page.locator("main h1")).toHaveCount(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
      }
      await page.goto("/purchase-orders/receive");
      await expect(page.getByRole("heading", { level: 1, name: "Receive purchase order", exact: true })).toBeVisible();
      if (width <= 960) await page.getByRole("button", { name: "Open navigation" }).click();
      await expect(page.getByRole("button", { name: "Purchase orders", exact: true })).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByRole("link", { name: "Receive purchase order", exact: true })).toHaveAttribute("aria-current", "page");
      if (width <= 960) await expect.poll(async () => (await page.locator(".sidebar").boundingBox())?.x).toBe(0);
      await page.screenshot({ path: testInfo.outputPath(`submenus-${width}.png`), fullPage: true });
      await page.getByRole("button", { name: "Purchase orders", exact: true }).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("link", { name: "Receive purchase order", exact: true })).toBeHidden();
      await page.keyboard.press("Enter");
      await page.getByRole("link", { name: "Create purchase order", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Create purchase order", exact: true })).toBeVisible();
      if (width <= 960) await expect(page.locator(".sidebar")).toHaveAttribute("inert", "");
      await page.getByRole("button", { name: "TH", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "สร้างใบสั่งซื้อ", exact: true })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: "สร้างใบสั่งซื้อ", exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test("protects an unsaved purchase draft and supports browser Back", async ({ page }) => {
    await page.goto("/purchase-orders/new");
    await page.getByLabel("Expected date", { exact: true }).fill("2026-11-01");
    await page.getByRole("link", { name: "Purchase order list", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
    await page.getByRole("button", { name: "Stay on page" }).click();
    await expect(page.getByLabel("Expected date", { exact: true })).toHaveValue("2026-11-01");
    await page.getByRole("link", { name: "Purchase order list", exact: true }).click();
    await page.getByRole("button", { name: "Leave page" }).click();
    await expect(page).toHaveURL(/\/purchase-orders\/list$/);
    await expect(page.getByRole("heading", { level: 1, name: "Purchase order list", exact: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "Create purchase order", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create purchase order", exact: true })).toHaveAttribute("aria-current", "page");
  });
});
