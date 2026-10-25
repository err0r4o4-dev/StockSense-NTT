import { expect, test } from "@playwright/test";

test.describe("workspace search layering (intercepted presentation)", () => {
  test.skip(process.env.REAL_E2E === "1", "UI fixtures do not establish signed-session or database acceptance.");

  test.beforeEach(async ({ page }) => {
    const id = "00000000-0000-4000-8000-000000000001";
    await page.addInitScript((organization) => {
      sessionStorage.setItem("stocksense.organizationId", organization);
      localStorage.setItem("stocksense.locale", "th");
    }, id);
    await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
    await page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const membership = { id, organization_id: id, name: "Presentation organization", role: "organization_admin", branch_ids: [] };
      return route.fulfill({ json: path.endsWith("/me") ? { subject: "search-presentation", memberships: [membership] } : { items: path.endsWith("/organizations") ? [membership] : [], next_offset: null } });
    });
  });

  for (const width of [1920, 1440, 1024, 961, 768, 390, 320]) {
    test(`keeps search results above navigation at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/catalog/products");
      for (const language of ["TH", "EN"]) {
        await page.getByRole("button", { name: language, exact: true }).click();
        const search = page.getByRole("search").getByRole("searchbox");
        await search.click();
        const results = page.locator(".workspace-search-results");
        await expect(results).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: testInfo.outputPath(`search-${width}-${language}.png`), animations: "disabled" });
        // Hit-test the entire panel, including the icon gutter and scrollbar area.
        // A child's large z-index cannot escape a header below the sidebar.
        const covered = await results.evaluate((panel) => {
          const rect = panel.getBoundingClientRect();
          const failures: { x: number; y: number; covering: string | undefined }[] = [];
          for (const x of [rect.left + 4, rect.left + 12, rect.left + 24, rect.right - 12]) {
            for (let y = rect.top + 16; y < Math.min(rect.bottom - 12, innerHeight); y += 24) {
              const top = document.elementFromPoint(x, y);
              if (!panel.contains(top)) failures.push({ x, y, covering: top?.className.toString() });
            }
          }
          return failures;
        });
        expect(covered, "Search panel must receive pointer events across its visible surface").toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.keyboard.press("Escape");
        await expect(results).toBeHidden();
        await page.keyboard.press("Control+k");
        await expect(search).toBeFocused();
        await expect(results).toBeVisible();
        await page.keyboard.press("Tab");
        await expect(results.locator("a").first()).toBeFocused();
        await results.locator('a[href="/catalog/categories"]').click();
        await expect(page).toHaveURL(/\/catalog\/categories$/);
        await expect(results).toBeHidden();
      }
      if (width <= 960) {
        await page.getByRole("button", { name: "Open navigation", exact: true }).click();
        await expect(page.locator(".workspace-header")).toHaveAttribute("inert", "");
        const close = page.locator(".sidebar .close");
        await expect(close).toBeFocused();
        await expect(close).toBeInViewport();
        await close.click();
        await expect(page.locator(".sidebar")).toHaveAttribute("inert", "");
      }
    });
  }
});
