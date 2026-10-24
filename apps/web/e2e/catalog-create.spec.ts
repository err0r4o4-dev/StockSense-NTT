import { openCreation } from "./navigation";
import { expect, test } from "@playwright/test";

const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const savedId = "10000000-0000-4000-8000-000000000001";

test.describe("catalog creation presentation and recovery (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Intercepted presentation does not accept Cognito, PostgreSQL or server authorization.");

  for (const width of [1280, 390]) {
    test(`reconciles an uncertain supplier creation and preserves tenant separation at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => {
        sessionStorage.setItem("stocksense.organizationId", id);
        localStorage.setItem("stocksense.locale", "en");
      }, organization);
      const writes: Array<{ body: unknown; key: string; organization: string }> = [];
      let saved = false;
      await page.route("**/api/v1/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path.endsWith("/suppliers") && request.method() === "POST") {
          writes.push({ body: request.postDataJSON(), key: request.headers()["idempotency-key"], organization: request.headers()["x-organization-id"] });
          if (writes.length === 1) { await route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "Private fixture diagnostic" } } }); return; }
          saved = true;
          await route.fulfill({ json: { id: savedId, organization_id: organization, name: "Catalog supplier ไทย", lead_time_days: 0, created_at: "2026-10-22T08:00:00Z" } }); return;
        }
        let body: unknown = { items: [] };
        if (path.endsWith("/me")) body = { subject: "presentation-only" };
        if (path.endsWith("/organizations")) body = { items: [{ id: organization, name: "Catalog fixture", role: "purchasing_manager" }, { id: otherOrganization, name: "Other fixture", role: "purchasing_manager" }] };
        if (path.endsWith("/suppliers") && saved) body = { items: [{ id: savedId, name: "Catalog supplier ไทย", lead_time_days: 0 }] };
        await route.fulfill({ json: body });
      });
      await page.goto("/catalog/suppliers");
      await openCreation(page);
      const form = page.getByRole("form", { name: "Create supplier" });
      await form.getByLabel("Supplier name").fill("Catalog supplier ไทย");
      await form.getByLabel("Lead time (days)").fill("0");
      await form.getByRole("button", { name: "Create supplier" }).click();
      await expect(form.getByRole("button", { name: "Retry same creation" })).toBeVisible();
      await expect(form.getByLabel("Supplier name")).toBeDisabled();
      await expect(page.getByText("Private fixture diagnostic")).toHaveCount(0);
      expect(writes).toHaveLength(1);

      await page.getByLabel("Organization", { exact: true }).selectOption(otherOrganization);
      await openCreation(page);
      await expect(form.getByLabel("Supplier name")).toHaveValue("");
      await expect(form.getByRole("button", { name: "Retry same creation" })).toHaveCount(0);
      await page.getByLabel("Organization", { exact: true }).selectOption(organization);
      await openCreation(page);
      await expect(form.getByRole("button", { name: "Retry same creation" })).toBeVisible();
      await page.getByRole("button", { name: "TH", exact: true }).click();
      const thaiForm = page.getByRole("form", { name: "สร้างผู้จำหน่าย" });
      await expect(thaiForm.getByLabel("ชื่อผู้จำหน่าย")).toHaveValue("Catalog supplier ไทย");
      await expect(thaiForm.getByRole("alert")).toContainText("ยังยืนยันผลการสร้างไม่ได้");
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`catalog-recovery-${width}.png`), fullPage: true });
      await thaiForm.getByRole("button", { name: "ลองสร้างรายการเดิมอีกครั้ง" }).focus();
      await page.keyboard.press("Enter");
      await expect(thaiForm.getByRole("status")).toHaveText("เซิร์ฟเวอร์ยืนยันการสร้างแล้ว");
      await expect(thaiForm.getByLabel("ระยะเวลารอสินค้า (วัน)")).toHaveValue("");
      expect(writes).toHaveLength(2);
      expect(writes[0].body).toEqual({ name: "Catalog supplier ไทย", lead_time_days: 0 });
      expect(writes[0].key).toMatch(/^[\da-f-]{36}$/);
      expect(writes[0].organization).toBe(organization);
      expect(writes[1]).toEqual(writes[0]);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
});
