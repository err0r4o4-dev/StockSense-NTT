import { expect, test } from "@playwright/test";

const organization = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";

test.describe("catalog edit recovery presentation (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Does not accept Cognito, PostgreSQL, server authorization or audit/outbox persistence.");

  for (const noun of ["product", "supplier"] as const) for (const width of [1280, 390]) {
    test(`reconciles lost ${noun} edit response across route and language changes at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((org) => { sessionStorage.setItem("stocksense.organizationId", org); localStorage.setItem("stocksense.locale", "en"); }, organization);
      const original = { id, organization_id: organization, created_at: "2026-10-22T08:00:00Z", name: "Original", ...(noun === "product" ? { sku: "OLD", unit: "each", safety_stock_milli: 1000, category_id: null } : { lead_time_days: 2 }) };
      const updated = { ...original, name: "Revised ไทย", ...(noun === "product" ? { sku: "NEW", safety_stock_milli: 2500 } : { lead_time_days: 4 }) };
      let committed = false;
      const writes: Array<{ path: string; body: unknown; key: string; org: string }> = [];
      await page.route("**/api/v1/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (request.method() === "PATCH" && path === `/api/v1/${noun}s/${id}`) {
          writes.push({ path, body: request.postDataJSON(), key: request.headers()["idempotency-key"], org: request.headers()["x-organization-id"] });
          committed = true;
          if (writes.length === 1) { await route.abort("failed"); return; }
          await route.fulfill({ json: updated }); return;
        }
        let body: unknown = { items: [], next_offset: null };
        if (path.endsWith("/me")) body = { subject: "presentation-only" };
        if (path.endsWith("/organizations")) body = { items: [{ id: organization, name: "Isolated catalog fixture", role: "organization_admin" }] };
        if (path === `/api/v1/${noun}s`) body = { items: [committed ? updated : original] };
        if (path === `/api/v1/${noun}s/${id}`) body = committed ? updated : original;
        await route.fulfill({ json: body });
      });
      const select = async () => { await page.getByLabel(noun === "product" ? "Product" : "Catalog supplier", { exact: true }).selectOption(id); };
      const titleCase = noun === "product" ? "Product" : "Supplier";
      await page.goto("/catalog"); await select();
      await page.getByRole("button", { name: `Edit ${noun} details`, exact: true }).click();
      await page.getByLabel(`${titleCase} display name`).fill("Revised ไทย");
      if (noun === "product") await page.getByLabel("Product SKU").fill("NEW");
      await page.getByLabel(noun === "product" ? "Product safety stock (thousandths)" : "Supplier lead time (days)").fill(noun === "product" ? "0002500" : "0004");
      await page.getByRole("button", { name: `Save ${noun} details`, exact: true }).click();
      await expect(page.getByRole("button", { name: "Retry same detail update" })).toBeVisible();
      await expect(page.getByRole("button", { name: `Discard ${noun} detail edits` })).toBeDisabled();
      expect(writes).toHaveLength(1);
      await page.getByRole("button", { name: "TH", exact: true }).click();
      await expect(page.getByRole("button", { name: "ลองบันทึกการแก้ไขเดิมอีกครั้ง" })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`catalog-edit-${noun}-${width}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.getByRole("button", { name: "EN", exact: true }).click();
      // Client navigation keeps only the application session memory; a hard reload has no durable guarantee.
      if (width === 390) await page.getByRole("button", { name: "Open navigation" }).click();
      await page.getByRole("link", { name: "Locations", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Branches & locations" })).toBeVisible();
      if (width === 390) await page.getByRole("button", { name: "Open navigation" }).click();
      await page.getByRole("link", { name: "Catalog", exact: true }).click();
      await select();
      await expect(page.getByLabel(`${titleCase} display name`)).toHaveValue("Revised ไทย");
      await expect(page.getByRole("button", { name: "Retry same detail update" })).toBeVisible();
      await page.getByRole("button", { name: "Retry same detail update" }).focus(); await page.keyboard.press("Enter");
      await expect(page.getByRole("button", { name: `Edit ${noun} details`, exact: true })).toBeVisible();
      expect(writes).toHaveLength(2);
      expect(writes[0].body).toEqual(noun === "product" ? { sku: "NEW", name: "Revised ไทย", safety_stock_milli: 2500, expected_sku: "OLD", expected_name: "Original", expected_safety_stock_milli: 1000 } : { name: "Revised ไทย", lead_time_days: 4, expected_name: "Original", expected_lead_time_days: 2 });
      expect(writes[0].key).toMatch(/^[\da-f-]{36}$/); expect(writes[0].org).toBe(organization); expect(writes[1]).toEqual(writes[0]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
});
