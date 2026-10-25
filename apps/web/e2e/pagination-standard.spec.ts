import { expect, test } from "@playwright/test";

const organization = "00000000-0000-4000-8000-000000000001";

test.describe("shared pagination (intercepted presentation)", () => {
  test.skip(process.env.REAL_E2E === "1", "Uses intercepted API responses.");
  for (const locale of ["en", "th"]) for (const width of [1440, 768, 320]) {
    test(`${locale} centered pagination and keyboard navigation at ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.addInitScript(({ organization, locale }) => {
        sessionStorage.setItem("stocksense.organizationId", organization);
        localStorage.setItem("stocksense.locale", locale);
      }, { organization, locale });
      await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        const membership = { id: organization, organization_id: organization, name: "Pagination fixture", role: "viewer", branch_ids: [] };
        let body: unknown = { items: [], next_offset: null };
        if (url.pathname.endsWith("/me")) body = { subject: "pagination-presentation", memberships: [membership] };
        else if (url.pathname.endsWith("/organizations")) body = { items: [membership] };
        else if (url.pathname.endsWith("/product-categories")) body = { items: Array.from({ length: 21 }, (_, index) => ({ id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, organization_id: organization, name: `Category ${index + 1}` })) };
        else if (url.pathname.endsWith("/products")) {
          const offset = Number(url.searchParams.get("offset") ?? 0);
          body = { items: Array.from({ length: offset ? 1 : 21 }, (_, index) => ({
            id: `10000000-0000-4000-8000-${String(offset + index + 1).padStart(12, "0")}`,
            organization_id: organization, name: `Product ${offset + index + 1}`, sku: `SKU-${offset + index + 1}`,
            unit: "each", safety_stock_milli: 0, category_id: null,
          })) };
        }
        await route.fulfill({ json: body });
      });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("/catalog/products");
      const nav = page.locator('.catalog-directory > .pagination-bar');
      const previous = nav.getByRole("button", { name: locale === "th" ? "ย้อนกลับ" : "Previous page", exact: true });
      const next = nav.getByRole("button", { name: locale === "th" ? "ถัดไป" : "Next page", exact: true });
      await expect(next).toBeEnabled();
      await expect(previous).toBeDisabled();
      await next.focus();
      await page.keyboard.press("Enter");
      await expect(nav).toHaveAttribute("data-live-page", "2");
      await expect(next).toBeDisabled();
      await expect(nav.locator("span")).toHaveText(locale === "th" ? "หน้า 2" : "Page 2");
      await previous.focus();
      await page.keyboard.press("Enter");
      await expect(nav).toHaveAttribute("data-live-page", "1");
      // Check the main pager and the narrower category-choice pager together.
      for (const pager of await page.locator(".pagination-bar").all()) {
        const box = await pager.boundingBox();
        const number = await pager.locator(":scope > span").boundingBox();
        const buttons = await pager.getByRole("button").all();
        const left = await buttons[0].boundingBox();
        const right = await buttons[1].boundingBox();
        expect(box && number && left && right).toBeTruthy();
        expect(Math.abs(number!.x + number!.width / 2 - box!.x - box!.width / 2)).toBeLessThan(1);
        expect(left!.x + left!.width).toBeLessThanOrEqual(number!.x);
        expect(number!.x + number!.width).toBeLessThanOrEqual(right!.x);
        expect(left!.height).toBeGreaterThanOrEqual(43.99);
        expect(right!.height).toBeGreaterThanOrEqual(43.99);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
      await page.screenshot({ path: info.outputPath(`pagination-${locale}-${width}.png`), fullPage: true });
    });
  }
});
