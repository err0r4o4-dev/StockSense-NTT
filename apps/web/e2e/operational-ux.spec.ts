import { expect, test, type Page } from "@playwright/test";

const org = "00000000-0000-4000-8000-000000000001";
const branch = "00000000-0000-4000-8000-000000000002";
const loc = "00000000-0000-4000-8000-000000000003";
const product = "00000000-0000-4000-8000-000000000004";
const supplier = "00000000-0000-4000-8000-000000000005";
const order = "00000000-0000-4000-8000-000000000006";
const balance = { organization_id: org, branch_id: branch, branch_name: "Central branch", location_id: loc, location_name: "Main backroom", kind: "backroom", product_id: product, product_name: "Rice / ข้าวหอมมะลิ", sku: "RICE-001", unit: "kg", on_hand_milli: 123456, reserved_milli: 1250, available_milli: 122206, updated_at: "2026-10-24T08:30:00Z" };

async function fixtures(page: Page, locale: string) {
  await page.addInitScript(({ org, locale }) => { sessionStorage.setItem("stocksense.organizationId", org); localStorage.setItem("stocksense.locale", locale); }, { org, locale });
  await page.route("**/api/v1/**", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const membership = { id: org, organization_id: org, name: "UX presentation organization", role: "organization_admin", branch_ids: [] };
    let body: unknown = { items: [], next_offset: null };
    if (path.endsWith("/me")) body = { subject: "ux-presentation-only", memberships: [membership] };
    else if (path.endsWith("/organizations")) body = { items: [membership] };
    else if (path.endsWith("/inventory")) body = { items: url.searchParams.has("search") ? [] : [balance] };
    else if (path.endsWith("/branches")) body = { items: [{ id: branch, organization_id: org, name: "Central branch", code: "C" }] };
    else if (path.endsWith("/locations")) body = { items: [{ id: loc, organization_id: org, name: "Main backroom", kind: "backroom", branch_id: branch }] };
    else if (path.endsWith("/suppliers")) body = { items: [{ id: supplier, organization_id: org, name: "Rice supplier", lead_time_days: 3 }] };
    else if (path.endsWith("/products")) body = { items: [{ id: product, organization_id: org, name: balance.product_name, sku: balance.sku, unit: "kg", safety_stock_milli: 1250, category_id: null }] };
    else if (path.endsWith("/purchase-orders")) body = { items: [{ id: order, organization_id: org, supplier_id: supplier, supplier_name: "Rice supplier", location_id: loc, location_name: "Main backroom", status: "released", version: 1, total_minor: 123450, currency: "THB", expected_date: "2026-10-26", items: [], approval_steps: [], approval_step_index: 0 }], next_offset: null };
    else if (path.endsWith("/transfers")) body = { items: [{ id: order, organization_id: org, source_name: "Central branch", destination_name: "Other branch", status: "in_transit", items: [{ product_id: product, quantity_milli: 1000 }] }], next_offset: null };
    return route.fulfill({ json: body });
  });
}

test.describe("operational UX (intercepted presentation)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures do not verify Cognito or real business writes.");
  for (const locale of ["en", "th"]) for (const width of [1440, 768, 390, 320]) {
    test(`${locale} readable stock, search and account at ${width}px`, async ({ page }, info) => {
      await fixtures(page, locale);
      await page.setViewportSize({ width, height: 1000 });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("/inventory/balances");
      const table = page.locator(".inventory-table");
      await expect(table).toContainText("122.206");
      await expect(table).toContainText("Central branch");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const scroller = page.locator(".inventory-table-wrap");
      await scroller.focus();
      await expect(scroller).toBeFocused();
      await page.screenshot({ path: info.outputPath(`stock-${locale}-${width}.png`), fullPage: true, animations: "disabled" });
      if (width <= 640) {
        await table.getByText(locale === "th" ? "ดูรายละเอียด" : "View details", { exact: true }).click();
        await expect(table.getByText(product, { exact: true })).toBeVisible();
        await table.getByText(locale === "th" ? "ดูรายละเอียด" : "View details", { exact: true }).click();
      }
      const request = page.waitForRequest((req) => new URL(req.url()).pathname.endsWith("/inventory") && new URL(req.url()).searchParams.get("search") === "ข้าว_%");
      const search = page.getByRole("searchbox", { name: locale === "th" ? "ค้นหาสินค้าในสต็อก" : "Search stock" });
      await search.fill("ข้าว_%");
      await request;
      await expect(page.getByText(locale === "th" ? "ไม่พบสินค้าที่ตรงกับตัวกรอง" : "No stock matches these filters.", { exact: true })).toBeVisible();
      await expect(search).toBeFocused();
      await page.getByRole("button", { name: locale === "th" ? "ล้างตัวกรอง" : "Clear filters", exact: true }).click();
      await expect(table).toBeVisible();
      await page.getByRole("button", { name: locale === "th" ? "เมนูบัญชี" : "Account menu", exact: true }).click();
      const signOut = page.getByRole("button", { name: locale === "th" ? "ออกจากระบบ" : "Sign out", exact: true });
      await expect(signOut).toHaveCSS("color", "rgb(180, 35, 24)");
      await signOut.focus();
      await page.screenshot({ path: info.outputPath(`account-${locale}-${width}.png`), fullPage: true, animations: "disabled" });
      await page.keyboard.press("Escape");
      await expect(page.locator(".account-link")).toBeFocused();
      expect(errors).toEqual([]);
    });
  }

  for (const locale of ["en", "th"]) {
    test(`${locale} live stock filters, Enter and clear preserve keyboard focus`, async ({ page }) => {
      await fixtures(page, locale);
      await page.setViewportSize({ width: locale === "th" ? 390 : 1440, height: 1000 });
      await page.goto("/inventory/balances");
      const workspace = page.locator(".inventory-workspace");
      await expect(workspace.getByRole("table")).toBeVisible();
      const search = workspace.getByRole("searchbox");
      const clear = workspace.getByRole("button", { name: locale === "th" ? "ล้างตัวกรอง" : "Clear filters", exact: true });
      const searches: Array<string | null> = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname.endsWith("/inventory")) searches.push(url.searchParams.get("search"));
      });
      // Freeze timers to prove dropdown commits and Enter do not wait for debounce.
      await page.clock.install();
      for (const [name, value] of [["branch_id", branch], ["location_id", loc], ["sort", "available_asc"]]) {
        const control = workspace.locator(`select[name="${name}"]`);
        const request = page.waitForRequest((req) => {
          const url = new URL(req.url());
          return url.pathname.endsWith("/inventory") && url.searchParams.get(name) === value;
        });
        await control.click();
        const label = name === "branch_id" ? "Central branch (C)" : name === "location_id" ? "Main backroom" : locale === "th" ? "พร้อมใช้: น้อยไปมาก" : "Available: low to high";
        await page.locator(".ss-select-popup").getByRole("option", { name: label, exact: true }).click();
        await request;
        await expect(control).toBeFocused();
      }
      const enterRequest = page.waitForRequest((req) => {
        const url = new URL(req.url());
        return url.pathname.endsWith("/inventory") && url.searchParams.get("search") === "ข้าว_%"
          && url.searchParams.get("branch_id") === branch && url.searchParams.get("location_id") === loc
          && url.searchParams.get("sort") === "available_asc" && url.searchParams.get("offset") === "0";
      });
      await search.fill("ข้าว_%");
      await search.press("Enter");
      await enterRequest;
      await expect(search).toBeFocused();
      await search.fill("pending");
      await clear.click();
      await page.clock.runFor(1000);
      await expect(search).toHaveValue("");
      await expect(workspace.locator('select[name="branch_id"]')).toHaveValue("");
      await expect(workspace.locator('select[name="location_id"]')).toHaveValue("");
      await expect(workspace.locator('select[name="sort"]')).toHaveValue("sku");
      await expect(workspace.getByRole("table")).toBeVisible();
      expect(searches).not.toContain("pending");
    });
  }

  test("dirty sign-out retains the draft; failed logout retains the session", async ({ page }) => {
    await fixtures(page, "en");
    let logout = 0;
    await page.route("**/auth/logout", (route) => { logout++; return route.fulfill({ status: 503 }); });
    await page.goto("/purchase-orders/new");
    await page.getByLabel("Expected date", { exact: true }).fill("2026-11-01");
    await page.getByRole("button", { name: "Account menu", exact: true }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Sign out with unsaved changes?" });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep editing", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeFocused();
    expect(logout).toBe(0);
    await expect(page.getByLabel("Expected date", { exact: true })).toHaveValue("2026-11-01");
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.getByRole("button", { name: "Discard changes and sign out", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Unable to sign out");
    expect(logout).toBe(1);
    await expect(page.getByLabel("Expected date", { exact: true })).toHaveValue("2026-11-01");
    expect(await page.evaluate(() => sessionStorage.getItem("stocksense.organizationId"))).toBe(org);
  });

  test("purchase and transfer documents show persisted progress and ordinary currency", async ({ page }, info) => {
    await fixtures(page, "en");
    await page.goto("/purchase-orders/list");
    await page.getByRole("button", { name: "Open document Rice supplier", exact: true }).click();
    await expect(page.locator('.document-progress [aria-current="step"]')).toContainText("Release order");
    await expect(page.getByText(/1,234.50/)).toBeVisible();
    await page.screenshot({ path: info.outputPath("purchase-progress.png"), fullPage: true });
    await page.goto("/transfers/list");
    await page.getByRole("button", { name: "Open document", exact: true }).click();
    await expect(page.locator('.document-progress [aria-current="step"]')).toContainText("Dispatch");
    await expect(page.locator('.document-current-status [data-tone="info"]')).toHaveText("In transit");
  });
});
