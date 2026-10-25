import { expect, test, type Page } from "@playwright/test";

test.describe("optional dashboard chart presentation (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation stubs do not verify dashboard aggregate calculations.");

  async function fixture(page: Page, series: Array<{ date: string; quantity_milli: number }>, extra: Record<string, unknown> = {}) {
    const organization = "00000000-0000-4000-8000-000000000001";
    await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
    await page.route("**/api/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      let body: unknown = { items: [] };
      if (path.endsWith("/me")) body = { subject: "presentation-only" };
      if (path.endsWith("/organizations")) body = { items: [{ id: organization, name: "Presentation fixture", role: "viewer" }] };
      if (path.endsWith("/dashboard")) body = { product_count: 2, sales_series: series, ...extra };
      await route.fulfill({ json: body });
    });
  }

  for (const locale of ["en", "th"]) for (const width of [1440, 390]) {
    test(`server sales breakdowns ${locale} ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.addInitScript((locale) => localStorage.setItem("stocksense.locale", locale), locale);
      await fixture(page, [], {
        sales_total_milli: 10000,
        best_selling_products: [{ product_id: "p", name: "Demo tea", sku: "DEMO-TEA", quantity_milli: 6500, share_bps: 6500 }],
        sales_by_branch: [{ branch_id: "b", name: "Bangkok demo", quantity_milli: 10000, share_bps: 10000 }],
        sales_by_category: [{ category_id: "c", name: "Demo beverages", quantity_milli: 7500, share_bps: 7500 }, { category_id: null, name: null, quantity_milli: 2500, share_bps: 2500 }],
      });
      await page.goto("/dashboard");
      await expect(page.getByText("Demo tea", { exact: true })).toBeVisible();
      await expect(page.getByText("Bangkok demo", { exact: true })).toBeVisible();
      await expect(page.getByText("Demo beverages", { exact: true })).toBeVisible();
      await expect(page.getByText("75%", { exact: true })).toBeVisible();
      await expect(page.getByText(locale === "th" ? "ยังไม่จัดหมวดหมู่" : "Uncategorized", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      for (const table of await page.locator(".dashboard-table-wrap").all()) {
        expect(await table.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      }
      await page.screenshot({ path: info.outputPath(`sales-breakdowns-${locale}-${width}.png`), fullPage: true });
    });
  }

  test("does not request chart code without server history", async ({ page }) => {
    const chartRequests: string[] = [];
    const routeRequests: string[] = [];
    page.on("request", (request) => { if (request.url().includes("sales-trend-chart")) chartRequests.push(request.url()); });
    page.on("request", (request) => { if (/features\/(operations|workflows|approvals\/approvals|imports\/sales-import)\./.test(request.url())) routeRequests.push(request.url()); });
    await fixture(page, []);
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    await expect(page.getByText("product count", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Sales history" })).toHaveCount(0);
    expect(chartRequests).toEqual([]);
    expect(routeRequests).toEqual([]);
  });

  test("loads the optional chart only with supplied observations", async ({ page }) => {
    await fixture(page, [{ date: "2026-10-19", quantity_milli: 1200 }, { date: "2026-10-20", quantity_milli: 0 }]);
    const chartModule = page.waitForResponse((response) => response.url().includes("sales-trend-chart") && response.status() === 200);
    await page.goto("/dashboard");
    await chartModule;
    await expect(page.locator(".recharts-surface")).toBeVisible();
    const disclosure = page.getByText("View sales observations", { exact: true });
    await disclosure.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("table", { name: "Sales trend observations" }).getByRole("cell", { name: "1.2", exact: true })).toBeVisible();
    await expect(page.getByRole("table", { name: "Sales trend observations" })).toContainText("Oct 20, 2026");
    await page.keyboard.press("Space");
    await expect(page.getByRole("table", { name: "Sales trend observations" })).toBeHidden();
  });

  test("keeps server data usable when the optional chart module fails", async ({ page }) => {
    await fixture(page, [{ date: "2026-10-19", quantity_milli: 1200 }]);
    await page.route("**/sales-trend-chart*", (route) => route.abort());
    await page.goto("/dashboard");
    await expect(page.getByRole("alert")).toContainText("Sales chart could not load");
    await page.getByText("View sales observations", { exact: true }).click();
    await expect(page.getByRole("table", { name: "Sales trend observations" }).getByRole("cell", { name: "1.2", exact: true })).toBeVisible();
    await expect(page.getByText("product count", { exact: true })).toBeVisible();
  });

  test("preserves navigation and sign-out after an operational route module fails", async ({ page }) => {
    await fixture(page, []);
    await page.route("**/features/approvals/approvals*", (route) => route.abort());
    await page.goto("/dashboard");
    await page.goto("/approvals/inbox");
    await expect(page.getByRole("alert")).toContainText("This page could not load");
    await expect(page.getByRole("button", { name: "Reload page" })).toBeEnabled();
    await page.getByRole("button", { name: "Account menu", exact: true }).click();
    await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Account menu", exact: true }).click();
    await page.getByRole("link", { name: "Dashboard", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await page.route("**/auth/logout", (route) => {
      expect(route.request().method()).toBe("POST");
      return route.fulfill({ status: 204 });
    });
    await page.goto("/approvals/inbox");
    await expect(page.getByRole("alert")).toContainText("This page could not load");
    await page.getByRole("button", { name: "Account menu", exact: true }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.getByRole("link", { name: "Sign in securely" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary navigation" })).toHaveCount(0);
  });
});
