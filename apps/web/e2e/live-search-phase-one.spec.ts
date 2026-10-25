import { expect, test, type Page } from "@playwright/test";

const org = "00000000-0000-4000-8000-000000000001";
const branch = "00000000-0000-4000-8000-000000000002";
const location = "00000000-0000-4000-8000-000000000003";
const product = "00000000-0000-4000-8000-000000000004";
const supplier = "00000000-0000-4000-8000-000000000005";
const category = "00000000-0000-4000-8000-000000000006";
const created_at = "2026-10-25T06:00:00Z";
const productRow = { id: product, organization_id: org, name: "Rice / ข้าว", sku: "RICE-001", unit: "kg", safety_stock_milli: 0, category_id: null, created_at };
const supplierRow = { id: supplier, organization_id: org, name: "Rice supplier", lead_time_days: 2, created_at };

async function fixtures(page: Page, locale: string) {
  const reads: URL[] = [], writes: string[] = [], errors: string[] = [];
  await page.addInitScript(({ org, locale }) => { sessionStorage.setItem("stocksense.organizationId", org); localStorage.setItem("stocksense.locale", locale); }, { org, locale });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") writes.push(url.pathname);
    else reads.push(url);
    const membership = { id: org, organization_id: org, name: "Live search fixture organization", role: "organization_admin", branch_ids: [] };
    let body: unknown = { items: [], next_offset: null };
    if (url.pathname.endsWith("/me")) body = { subject: "live-search-fixture", memberships: [membership] };
    else if (url.pathname.endsWith("/organizations")) body = { items: [membership] };
    else if (url.pathname.endsWith("/branches")) body = { items: [{ id: branch, name: "Central branch", code: "C" }] };
    else if (url.pathname.endsWith("/locations")) body = { items: [{ id: location, organization_id: org, branch_id: branch, branch_name: "Central branch", name: "Main backroom", kind: "backroom" }] };
    else if (url.pathname.endsWith("/product-categories")) body = { items: [{ id: category, organization_id: org, name: "Food" }] };
    else if (url.pathname.endsWith("/products")) body = { items: [{ ...productRow, category_id: url.searchParams.get("category_id") || null, archived_at: url.searchParams.get("status") === "archived" ? created_at : null }] };
    else if (url.pathname.endsWith(`/products/${product}`)) body = productRow;
    else if (url.pathname.endsWith("/suppliers")) body = { items: [{ ...supplierRow, archived_at: url.searchParams.get("status") === "archived" ? created_at : null }] };
    else if (url.pathname.endsWith(`/suppliers/${supplier}`)) body = supplierRow;
    return route.fulfill({ json: body });
  });
  return { reads, writes, errors };
}

const surfaces = [
  { path: "/catalog/products", endpoint: "/products", control: "status" },
  { path: "/catalog/suppliers", endpoint: "/suppliers", control: "status" },
  { path: "/catalog/supplier-terms", endpoint: "/suppliers", control: "supplier" },
  { path: "/locations/storage", endpoint: "/locations", control: "kind" },
  { path: "/inventory/movements", endpoint: "/inventory/movements", control: "branch" },
  { path: "/inventory/count-history", endpoint: "/inventory/counts", control: "branch" },
] as const;

test.describe("phase one live search (intercepted APIs)", () => {
  test.skip(process.env.REAL_E2E === "1", "These fixtures do not verify Cognito or PostgreSQL.");
  for (const locale of ["en", "th"]) for (const width of [1440, 390]) for (const surface of surfaces) {
    test(`${locale} ${width}px ${surface.path}`, async ({ page }, info) => {
      const { reads, writes, errors } = await fixtures(page, locale);
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(surface.path);
      const form = page.locator("main form[data-navigation-safe]").first();
      await expect(form).toBeVisible();
      const clear = form.getByRole("button", { name: locale === "th" ? "ล้างตัวกรอง" : "Clear filters", exact: true });
      await expect(clear).toHaveCount(0);
      await expect(form.getByRole("button", { name: locale === "th" ? "ค้นหาและกรอง" : "Apply filters", exact: true })).toHaveCount(0);
      await page.clock.install();
      await page.clock.pauseAt(new Date(Date.now() + 1000));

      if (surface.control !== "branch") {
        const input = form.locator('input[type="search"]');
        await input.fill("old");
        await input.fill("ข้าว_%");
        await page.clock.runFor(349);
        expect(reads.some((url) => url.pathname.endsWith(surface.endpoint) && url.searchParams.has("search"))).toBe(false);
        const searched = page.waitForRequest((request) => {
          const url = new URL(request.url());
          return url.pathname.endsWith(surface.endpoint) && url.searchParams.get("search") === "ข้าว_%";
        });
        await page.clock.runFor(1);
        await searched;
        await expect(input).toBeFocused();
        await expect(clear).toBeVisible();
        const immediate = page.waitForRequest((request) => {
          const url = new URL(request.url());
          return url.pathname.endsWith(surface.endpoint) && url.searchParams.get("search") === "enter";
        });
        await input.fill("enter");
        await input.press("Enter");
        await immediate;
        if (surface.control !== "supplier") {
          const control = surface.control === "status" ? form.locator("select").first() : form.locator('select[name="kind"]');
          const key = surface.control;
          const value = key === "status" ? "archived" : "backroom";
          const selected = page.waitForRequest((request) => {
            const url = new URL(request.url());
            return url.pathname.endsWith(surface.endpoint) && url.searchParams.get(key) === value;
          });
          if (key === "kind") {
            await control.focus();
            await control.selectOption(value);
          } else {
            await control.click();
            const optionLabel = await control.locator(`option[value="${value}"]`).innerText();
            await page.locator(".ss-select-popup").getByRole("option", { name: optionLabel.trim(), exact: true }).click();
          }
          await selected;
          await expect(control).toBeFocused();
        }
        await input.fill("discarded");
        await clear.click();
        await page.clock.runFor(1000);
        await expect(input).toHaveValue("");
        expect(reads.some((url) => url.searchParams.get("search") === "discarded")).toBe(false);
      } else {
        const control = form.locator('select[name="branch_id"]');
        await expect(control).toBeEnabled();
        const selected = page.waitForRequest((request) => {
          const url = new URL(request.url());
          return url.pathname.endsWith(surface.endpoint) && url.searchParams.get("branch_id") === branch && url.searchParams.get("offset") === "0";
        });
        await control.click();
        await page.locator(".ss-select-popup").getByRole("option", { name: "Central branch (C)", exact: true }).click();
        await selected;
        await expect(control).toBeFocused();
        await expect(clear).toBeVisible();
        await clear.click();
        await expect(control).toHaveValue("");
      }
      expect(writes).toEqual([]);
      expect(errors).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      if (locale === "th" && surface.path === "/catalog/products") await page.screenshot({ path: info.outputPath(`products-${width}.png`), fullPage: true });
    });
  }
});
