import { openCreation } from "./navigation";
import { expect, test } from "@playwright/test";

test.describe("Thai/English presentation (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures do not establish real Cognito/Go/PostgreSQL acceptance.");
  for (const width of [1280, 390]) {
    test(`preserves draft, route and tenant through language changes at ${width}px`, async ({ page }) => {
      const org = "00000000-0000-4000-8000-000000000001";
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), org);
      let writes = 0;
      await page.route("**/api/v1/**", async (route) => {
        if (route.request().method() !== "GET") { writes++; await route.abort(); return; }
        const path = new URL(route.request().url()).pathname;
        const membership = { id: org, organization_id: org, name: "Inventory", role: "organization_admin", branch_ids: [] };
        await route.fulfill({ json: path.endsWith("/me") ? { subject: "test-subject", memberships: [membership] } : { items: path.endsWith("/organizations") ? [membership] : [] } });
      });
      await page.goto("/catalog/products");
      await expect(page.getByRole("heading", { name: "Products", exact: true, level: 1 })).toBeVisible();
      await expect(page.getByRole("button", { name: "EN", exact: true })).toHaveCSS("background-color", "rgb(0, 107, 84)");
      await expect(page.getByRole("button", { name: "TH", exact: true })).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const control = page.getByRole("group", { name: "Language", exact: true });
      const bounds = await control.boundingBox();
      expect(bounds!.x + bounds!.width).toBeGreaterThan(width - 65);
      await page.screenshot({ path: `../../.local/i18n/language-buttons-${width}.png` });
      await openCreation(page);
      await page.getByLabel("Product name", { exact: true }).fill("Dashboard");
      await page.getByLabel("Safety stock (thousandths)").fill("1.2");
      await page.getByRole("button", { name: "Create product", exact: true }).click();
      await expect(page.getByText("Enter a whole number from 0 to 1000000000000.")).toBeVisible();
      await page.getByRole("button", { name: "TH", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("lang", "th");
      await expect(page.getByRole("heading", { name: "สินค้า", exact: true, level: 1 })).toBeVisible();
      await expect(page.getByLabel("ชื่อสินค้า", { exact: true })).toHaveValue("Dashboard");
      await expect(page.getByText("กรอกจำนวนเต็มตั้งแต่ 0 ถึง 1000000000000", { exact: true })).toBeVisible();
      await expect(page.getByLabel("สต็อกสำรอง (หน่วยย่อย 1/1000)")).toHaveValue("1.2");
      await expect(page.getByLabel("องค์กร", { exact: true })).toHaveValue(org);
      await expect(page.getByLabel("องค์กร", { exact: true }).locator("option:checked")).toContainText("Inventory");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(page).toHaveURL(/\/catalog\/products$/);
      await page.getByRole("button", { name: "EN", exact: true }).click();
      await expect(page.getByLabel("Product name", { exact: true })).toHaveValue("Dashboard");
      await page.getByRole("button", { name: "TH", exact: true }).click();
      await page.reload();
      await expect(page.getByRole("heading", { name: "สินค้า", exact: true, level: 1 })).toBeVisible();
      await expect(page.getByRole("button", { name: "TH", exact: true })).toHaveAttribute("aria-pressed", "true");
      if (width === 390) await page.getByRole("button", { name: "เปิดเมนูนำทาง" }).click();
      await page.getByRole("link", { name: "บัญชีและสิทธิ์ของฉัน", exact: true }).click();
      await expect(page.getByRole("heading", { name: "การตั้งค่าบัญชี", exact: true })).toBeVisible();
      await expect(page.getByText("test-subject", { exact: true })).toBeVisible();
      expect(writes).toBe(0);
    });
  }
  test("browser Thai applies before sign-in and can be changed without authentication", async ({ browser }) => {
    const context = await browser.newContext({ locale: "th-TH" });
    const page = await context.newPage();
    await page.route("**/api/v1/me", (route) => route.fulfill({ status: 401, json: { error: { code: "unauthorized", message: "Private server diagnostic" } } }));
    await page.goto("/dashboard");
    await expect(page.getByRole("link", { name: "เข้าสู่ระบบอย่างปลอดภัย" })).toBeVisible();
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await expect(page.getByRole("link", { name: "Sign in securely" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await context.close();
  });
});

test("all operational routes render their Thai titles without changing server identifiers", async ({ page }) => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures do not establish real backend acceptance.");
  const org = "00000000-0000-4000-8000-000000000001";
  await page.addInitScript((id) => { localStorage.setItem("stocksense.locale", "th"); sessionStorage.setItem("stocksense.organizationId", id); }, org);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const membership = { id: org, organization_id: org, name: "Dashboard", role: "viewer", branch_ids: [] };
    await route.fulfill({ json: path.endsWith("/me") ? { subject: "literal-subject", memberships: [membership] } : path.endsWith("/organizations") ? { items: [membership] } : path.endsWith("/dashboard") ? { sales_series: [] } : { items: [], next_offset: null } });
  });
  for (const [route, title] of [
    ["dashboard", "แดชบอร์ด"], ["catalog", "สินค้า"], ["locations", "สาขา"],
    ["inventory", "ยอดคงเหลือ"], ["sales", "นำเข้าข้อมูล"], ["intelligence", "พยากรณ์ความต้องการ"],
    ["purchase-orders", "รายการใบสั่งซื้อ"], ["approvals", "รายการรออนุมัติ"], ["transfers", "รายการโอนสินค้า"],
    ["replenishments", "รายการเติมสินค้า"], ["audit", "ประวัติการตรวจสอบ"], ["settings", "การตั้งค่าบัญชี"],
  ]) {
    await page.goto(`/${route}`);
    await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
    await expect(page.getByLabel("องค์กร", { exact: true }).locator("option:checked")).toContainText("Dashboard");
    await expect(page.locator("html")).toHaveAttribute("lang", "th");
  }
  expect(pageErrors).toEqual([]);
});
