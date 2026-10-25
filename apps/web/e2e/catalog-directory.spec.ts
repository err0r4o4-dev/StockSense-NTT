import { openTask } from "./navigation";
import { expect, test } from "@playwright/test";

const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const category = (index: number, org: string) => ({ id: `20000000-0000-4000-8000-${String(index).padStart(12, "0")}`, organization_id: org, name: `Saved category ${index} ไทย` });
type Resource = "products" | "suppliers";
const title = { products: "Products", suppliers: "Suppliers" };
const saved = (resource: Resource, index: number, org: string) => ({
  id: `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`, organization_id: org,
  name: `${org === organization ? "Saved" : "Other"} ${resource} ${index} ไทย`, created_at: "2026-10-22T08:00:00Z",
  ...(resource === "products" ? { sku: `SKU-${index}`, unit: "each", safety_stock_milli: 1250, category_id: null } : { lead_time_days: 2 }),
});

test.describe("catalog directories presentation (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Does not accept Go/PostgreSQL, Cognito, RLS or real signed-session RBAC.");
  for (const width of [1280, 390]) {
    test(`browses independent directories by keyboard, locale and tenant at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((org) => { sessionStorage.setItem("stocksense.organizationId", org); localStorage.setItem("stocksense.locale", "en"); }, organization);
      const reads: Array<{ resource: Resource; tenant: string; offset: number; limit: number; search: string; category: string }> = [];
      let denied = false;
      let malformed = false;
      await page.route("**/api/v1/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const resource = url.pathname === "/api/v1/products" ? "products" : url.pathname === "/api/v1/suppliers" ? "suppliers" : null;
        let body: unknown = { items: [], next_offset: null };
        if (url.pathname.endsWith("/me")) body = { subject: "presentation-only" };
        if (url.pathname.endsWith("/organizations")) body = { items: [{ id: organization, name: "Directory A", role: "viewer" }, { id: otherOrganization, name: "Directory B", role: "viewer" }] };
        if (url.pathname.endsWith("/product-categories")) {
          const tenant = request.headers()["x-organization-id"];
          body = { items: Number(url.searchParams.get("offset")) ? [category(21, tenant)] : Array.from({ length: 21 }, (_, index) => category(index + 1, tenant)) };
        }
        if (resource) {
          const tenant = request.headers()["x-organization-id"];
          const offset = Number(url.searchParams.get("offset") ?? 0);
          const limit = Number(url.searchParams.get("limit") ?? 100);
          const search = url.searchParams.get("search") ?? "";
          const selectedCategory = url.searchParams.get("category_id") ?? "";
          reads.push({ resource, tenant, offset, limit, search, category: selectedCategory });
          if (denied && resource === "products") { await route.fulfill({ status: 403, json: { error: { message: "Private fixture diagnostic" } } }); return; }
          if (malformed && resource === "products") { await route.fulfill({ json: {} }); return; }
          body = { items: offset ? [saved(resource, 21, tenant)] : Array.from({ length: Math.min(limit, 21) }, (_, index) => saved(resource, index + 1, tenant)) };
          if (search && resource === "suppliers") body = { items: [{ ...saved(resource, 99, tenant), name: `Search ${search}` }] };
          if (search && resource === "products") body = { items: [{ ...saved(resource, 99, tenant), name: `Product search ${search}` }] };
          if (selectedCategory && resource === "products") body = { items: [{ ...saved(resource, 99, tenant), ...(search ? { name: `Product search ${search}` } : {}), category_id: selectedCategory === "none" ? null : selectedCategory }] };
        }
        await route.fulfill({ json: body });
      });
      await page.goto("/catalog/products");
      for (const resource of ["products", "suppliers"] as const) {
        await openTask(page, `/catalog/${resource}`);
        const directory = page.getByRole("region", { name: `${title[resource]} directory`, exact: true });
        await expect(directory.getByRole("row")).toHaveCount(21);
        await expect(directory.getByText(`${title[resource]} 1–20`, { exact: true })).toBeVisible();
        await expect(directory.getByText(`Saved ${resource} 21 ไทย`, { exact: true })).toHaveCount(0);
        const next = directory.getByRole("navigation", { name: /directory/ }).getByRole("button", { name: "Next page", exact: true });
        await next.focus(); await page.keyboard.press("Enter");
        await expect(directory.getByText(`${title[resource]} 21–21`, { exact: true })).toBeVisible();
        await expect(next).toBeDisabled();
        await expect(page.getByRole("region", { name: `${resource === "products" ? "Suppliers" : "Products"} directory`, exact: true })).toHaveCount(0);
        const previous = directory.getByRole("navigation", { name: /directory/ }).getByRole("button", { name: "Previous page", exact: true });
        await previous.focus(); await page.keyboard.press("Enter");
        await expect(directory.getByText(`${title[resource]} 1–20`, { exact: true })).toBeVisible();
        const scroll = directory.getByRole("region", { name: `Scroll ${resource} directory`, exact: true });
        await scroll.focus();
        if (width === 390) {
          await page.keyboard.press("ArrowRight");
          await expect.poll(async () => scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
        }
      }
      await openTask(page, "/catalog/products");
      const productDirectory = page.getByRole("region", { name: "Products directory", exact: true });
      await productDirectory.getByRole("navigation", { name: /directory/ }).getByRole("button", { name: "Next page", exact: true }).click();
      await expect(productDirectory.getByText("Products 21–21", { exact: true })).toBeVisible();
      await productDirectory.getByRole("navigation", { name: "Category choices" }).getByRole("button", { name: "Next page", exact: true }).click();
      const filter = productDirectory.getByLabel("Filter products by category", { exact: true });
      await expect(filter.getByRole("option", { name: "Saved category 21 ไทย", exact: true })).toHaveCount(1);
      await filter.selectOption(category(21, organization).id);
      await expect(productDirectory.getByText("Saved products 99 ไทย", { exact: true })).toBeVisible();
      await expect(productDirectory.getByText("Products 1–1", { exact: true })).toBeVisible();
      await productDirectory.getByRole("button", { name: "Refresh products directory", exact: true }).click();
      await expect(productDirectory.getByText("Products 1–1", { exact: true })).toBeVisible();
      const productSearch = productDirectory.getByLabel("Search product SKU or name", { exact: true });
      await productSearch.fill("ไทย %_ & SKU"); await productSearch.press("Enter");
      await expect(productDirectory.getByText("Product search ไทย %_ & SKU", { exact: true })).toBeVisible();
      expect(reads.some((read) => read.resource === "products" && read.search === "ไทย %_ & SKU" && read.category === category(21, organization).id && read.offset === 0)).toBe(true);
      await page.getByRole("button", { name: "TH", exact: true }).click();
      await expect(page.getByLabel("กรองสินค้าตามหมวดหมู่", { exact: true })).toHaveValue(category(21, organization).id);
      await expect(page.getByLabel("ค้นหา SKU หรือชื่อสินค้า", { exact: true })).toHaveValue("ไทย %_ & SKU");
      await page.getByRole("region", { name: "รายการสินค้า", exact: true }).scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const categoryScreenshot = testInfo.outputPath("category-filter.png");
      await page.screenshot({ path: categoryScreenshot });
      await testInfo.attach("category-filter.png", { path: categoryScreenshot, contentType: "image/png" });
      await page.getByRole("button", { name: "EN", exact: true }).click();
      await productSearch.fill("");
      await expect(productSearch).toHaveValue("");
      await expect(filter).toHaveValue(category(21, organization).id);
      await filter.selectOption("none");
      await expect(filter).toHaveValue("none");
      await expect.poll(() => reads.some((read) => read.resource === "products" && read.category === "none" && read.offset === 0)).toBe(true);
      await filter.selectOption("");
      await expect(productDirectory.getByText("Products 1–20", { exact: true })).toBeVisible();
      await openTask(page, "/catalog/suppliers");
      const suppliers = page.getByRole("region", { name: "Suppliers directory", exact: true });
      await suppliers.getByRole("navigation", { name: /directory/ }).getByRole("button", { name: "Next page", exact: true }).click();
      await expect(suppliers.getByText("Suppliers 21–21", { exact: true })).toBeVisible();
      const search = suppliers.getByLabel("Search supplier names", { exact: true });
      await search.fill("  ไทย %_ & Vendor  ");
      await search.press("Enter");
      await expect(suppliers.getByText("Search ไทย %_ & Vendor", { exact: true })).toBeVisible();
      await expect(suppliers.getByText("Suppliers 1–1", { exact: true })).toBeVisible();
      expect(reads.some((read) => read.resource === "suppliers" && read.search === "ไทย %_ & Vendor" && read.offset === 0)).toBe(true);
      await suppliers.getByRole("button", { name: "Refresh suppliers directory", exact: true }).click();
      await expect(suppliers.getByText("Search ไทย %_ & Vendor", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "TH", exact: true }).click();
      await expect(page.getByLabel("ค้นหาชื่อผู้จำหน่าย", { exact: true })).toHaveValue("  ไทย %_ & Vendor  ");
      await page.getByRole("region", { name: "รายการผู้จำหน่าย", exact: true }).scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const searchScreenshot = testInfo.outputPath("supplier-search.png");
      await page.screenshot({ path: searchScreenshot });
      await testInfo.attach("supplier-search.png", { path: searchScreenshot, contentType: "image/png" });
      await page.getByRole("button", { name: "EN", exact: true }).click();
      await search.fill("");
      await expect(suppliers.getByText("Suppliers 1–20", { exact: true })).toBeVisible();
      await expect(search).toHaveValue("");
      await search.fill("ไทย"); await search.press("Enter");
      await expect(suppliers.getByText("Search ไทย", { exact: true })).toBeVisible();
      await openTask(page, "/catalog/products");
      const products = page.getByRole("region", { name: "Products directory", exact: true });
      denied = true;
      await products.getByRole("button", { name: "Refresh products directory", exact: true }).click();
      await expect(products.getByRole("alert")).toHaveText(/Permission required/);
      await expect(products.getByRole("table")).toHaveCount(0);
      await expect(products.getByText("Private fixture diagnostic")).toHaveCount(0);
      denied = false;
      await products.getByRole("button", { name: "Retry products directory", exact: true }).click();
      await expect(products.getByText("Products 1–20", { exact: true })).toBeVisible();
      malformed = true;
      await page.reload();
      await expect(products.getByRole("alert")).toHaveText(/Unable to load this data/);
      await expect(page.getByRole("button", { name: "Retry products", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Products", exact: true, level: 1 })).toBeVisible();
      malformed = false;
      await page.getByRole("button", { name: "Retry products", exact: true }).click();
      await products.getByRole("button", { name: "Retry products directory", exact: true }).click();
      await expect(products.getByText("Products 1–20", { exact: true })).toBeVisible();
      await products.getByRole("navigation", { name: /directory/ }).getByRole("button", { name: "Next page", exact: true }).click();
      await expect(products.getByText("Products 21–21", { exact: true })).toBeVisible();
      await productSearch.fill("SKU_"); await productSearch.press("Enter");
      await expect(products.getByText("Product search SKU_", { exact: true })).toBeVisible();
      await page.getByLabel("Organization", { exact: true }).selectOption(otherOrganization);
      await expect(productSearch).toHaveValue("");
      await expect(products.getByText("Products 1–20", { exact: true })).toBeVisible();
      await expect(products.getByText("Other products 1 ไทย", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "TH", exact: true }).click();
      const thai = page.getByRole("region", { name: "รายการสินค้า", exact: true });
      await expect(thai.getByText("สินค้า 1–20", { exact: true })).toBeVisible();
      await expect(thai.locator(":scope > .pagination-bar").getByRole("button", { name: "ถัดไป", exact: true })).toBeEnabled();
      await thai.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const screenshot = testInfo.outputPath("directory-presentation.png");
      await page.screenshot({ path: screenshot });
      await testInfo.attach("directory-presentation.png", { path: screenshot, contentType: "image/png" });
      await testInfo.attach("directory-requests.json", { body: JSON.stringify(reads, null, 2), contentType: "application/json" });
      expect(reads.some((read) => read.limit === 21 && read.offset === 20 && read.tenant === organization)).toBe(true);
      expect(reads.filter((read) => read.tenant === otherOrganization).every((read) => read.offset === 0)).toBe(true);
    });
  }
});
