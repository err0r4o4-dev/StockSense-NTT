import { expect, test } from "@playwright/test";

test.describe("sales review feedback visibility (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures do not verify live authorization or persistence.");

  for (const locale of ["en", "th"] as const) for (const width of [1280, 390]) {
    test(`shows review feedback in ${locale} at ${width}px without importing`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const branch = "00000000-0000-4000-8000-000000000002";
      const products = [
        { id: "00000000-0000-4000-8000-000000000003", sku: "105574" },
        { id: "00000000-0000-4000-8000-000000000007", sku: "105575" },
        { id: "00000000-0000-4000-8000-000000000008", sku: "105857" },
      ];
      const copy = locale === "th" ? {
        branch: "สาขาสำหรับนำเข้า", reference: "ประเภทข้อมูลอ้างอิงสินค้า", source: "ป้ายชื่อแหล่งนำเข้า",
        file: "ไฟล์ CSV ยอดขาย", review: "ตรวจทานแถวยอดขาย", submit: "นำเข้าแถวที่ตรวจทานแล้ว",
        error: "แก้ไขปัญหาคุณภาพข้อมูลก่อนนำเข้า", result: "ยืนยัน 4000 แถวที่ตรวจทานแล้ว",
      } : {
        branch: "Import branch", reference: "Product reference type", source: "Import source label",
        file: "Sales CSV file", review: "Review sales rows", submit: "Import reviewed rows",
        error: "Resolve data quality issues before importing", result: "Confirm 4000 reviewed rows",
      };
      let submissions = 0;
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(({ id, language }) => {
        sessionStorage.setItem("stocksense.organizationId", id);
        localStorage.setItem("stocksense.locale", language);
      }, { id: organization, language: locale });
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() === "POST") {
          submissions++;
          await route.fulfill({ status: 422, json: { error: { code: "validation_error", message: "Review must not submit" } } });
          return;
        }
        let body: unknown = { items: [] };
        if (path.endsWith("/me")) body = { subject: "presentation-only", memberships: [{ organization_id: organization, name: "Review fixture", role: "inventory_operator", branch_ids: [] }] };
        if (path.endsWith("/organizations")) body = { items: [{ id: organization, name: "Review fixture", role: "inventory_operator" }] };
        if (path.endsWith("/branches")) body = { items: [{ id: branch, name: "Central" }] };
        if (path.endsWith("/products")) body = { items: products.map((product) => ({ ...product, organization_id: organization })) };
        await route.fulfill({ json: body });
      });
      await page.goto("/sales/new");
      await page.getByLabel(copy.branch, { exact: true }).selectOption(branch);
      await page.getByLabel(copy.reference, { exact: true }).selectOption("sku");
      const rows = Array.from({ length: 4000 }, (_, index) => `focus-${index},${products[index % 3].sku},2013-01-02,8000`);
      await page.getByLabel(copy.file, { exact: true }).setInputFiles({
        name: "review-fixture.csv", mimeType: "text/csv",
        buffer: Buffer.from(`source_id,sku,date,quantity_milli\n${rows.join("\n")}`),
      });
      await page.getByRole("button", { name: copy.review, exact: true }).click();
      const errorHeading = page.getByRole("heading", { name: copy.error, exact: true });
      await expect(errorHeading).toBeFocused();
      await expect(errorHeading).toBeInViewport();
      await expect(page.getByRole("button", { name: copy.submit, exact: true })).toHaveCount(0);
      expect(submissions).toBe(0);
      await page.screenshot({ path: testInfo.outputPath(`review-error-${locale}-${width}.png`) });

      await page.getByLabel(copy.source, { exact: true }).fill("Historical review fixture");
      await page.getByRole("button", { name: copy.review, exact: true }).click();
      const resultHeading = page.getByRole("heading", { name: copy.result, exact: true });
      await expect(resultHeading).toBeFocused();
      await expect(resultHeading).toBeInViewport();
      await expect(page.getByRole("button", { name: copy.submit, exact: true })).toBeEnabled();
      await expect(page.locator(".sales-import-review table")).toContainText(products[0].sku);
      expect(submissions).toBe(0);
      expect(errors).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`review-result-${locale}-${width}.png`) });
    });
  }
});
