import { test, expect, type Page } from "@playwright/test";

const org = "00000000-0000-4000-8000-000000000001";
const product = "00000000-0000-4000-8000-000000000004";

// Browser presentation fixtures only; these do not prove Cognito or database acceptance.
async function fixture(page: Page, locale: string, polling = false) {
  const state = { revision: "a", scope: "b", name: "Rice", category: "Staples", reads: 0, held: false, waiting: false, denied: false, release: () => undefined as void };
  await page.addInitScript(({ org, locale }) => {
    sessionStorage.setItem("stocksense.organizationId", org);
    localStorage.setItem("stocksense.locale", locale);
  }, { org, locale });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(); const endpoint = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
    if (request.method() !== "GET") { await route.fulfill({ status: 422, json: { error: { code: "fixture_write", message: "Unexpected write" } } }); return; }
    if (endpoint === "/realtime") {
      if (polling && request.headers().accept === "text/event-stream") { await route.fulfill({ status: 501 }); return; }
      const sample = { revision: state.revision.repeat(64), scope: state.scope.repeat(64) };
      await route.fulfill(request.headers().accept === "text/event-stream"
        ? { contentType: "text/event-stream", body: `event: revision\ndata: ${JSON.stringify(sample)}\n\n` }
        : { json: sample }); return;
    }
    if (endpoint === "/me") {
      if (state.held) { state.waiting = true; await new Promise<void>((resolve) => { state.release = resolve; }); state.waiting = false; }
      if (state.denied) { await route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "Access revoked" } } }); return; }
      await route.fulfill({ json: { subject: "realtime-browser-fixture", memberships: [{ organization_id: org, role: "organization_admin", branch_ids: [] }] } }); return;
    }
    if (endpoint === "/organizations") { await route.fulfill({ json: { items: [{ id: org, name: "Realtime fixture", role: "organization_admin" }] } }); return; }
    if (endpoint === "/product-categories") { await route.fulfill({ json: { items: [{ id: "00000000-0000-4000-8000-000000000006", organization_id: org, name: state.category }], next_offset: null } }); return; }
    if (endpoint === "/products") {
      state.reads++;
      await route.fulfill({ json: { items: [{ id: product, organization_id: org, sku: "RICE-1", name: state.name, unit: "each", safety_stock_milli: 0, lifecycle_version: 1, archived_at: null, created_at: "2026-10-25T00:00:00Z" }], next_offset: null } }); return;
    }
    await route.fulfill({ json: { items: [], next_offset: null } });
  });
  return state;
}

for (const locale of ["en", "th"]) for (const width of [1440, 390]) {
  test(`live data and native dialog concealment ${locale} ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await fixture(page, locale);
    await page.goto("/catalog/products");
    await expect(page.locator('.live-data-status[data-state="live"]')).toBeVisible();
    await expect(page.getByRole("cell", { name: "Rice", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Refresh|Reload)\b|รีเฟรช/i })).toHaveCount(0);
    await expect(page.getByRole("option", { name: "Staples", exact: true })).toHaveCount(1);
    state.name = "Rice updated"; state.category = "Dry goods"; state.revision = "c";
    await expect(page.getByRole("cell", { name: "Rice updated", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: "Dry goods", exact: true })).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `../../.local/verify/realtime/${locale}-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: locale === "en" ? "Add product" : "เพิ่มสินค้า", exact: true }).click();
    const dialog = page.locator(".page-title dialog.action-dialog");
    await expect(dialog).toBeVisible();
    const draft = dialog.locator('input:not([type="hidden"])').first();
    await draft.fill("RETAIN-MY-DRAFT");
    state.name = "Rice newer"; state.revision = "d";
    await expect(page.locator(".live-data-status")).toContainText(locale === "en" ? "New data available" : "มีข้อมูลใหม่");
    await expect(draft).toHaveValue("RETAIN-MY-DRAFT");
    await expect(page.getByRole("cell", { name: "Rice updated", exact: true })).toBeVisible();
    state.held = true; state.scope = "e";
    await expect(page.locator(".live-data-content")).toBeHidden();
    await expect(dialog).toBeHidden();
    expect(await draft.inputValue()).toBe("RETAIN-MY-DRAFT");
    await expect.poll(() => state.waiting).toBe(true);
    state.held = false; state.release();
    await expect(dialog).toBeVisible();
    await expect(draft).toHaveValue("RETAIN-MY-DRAFT");
    state.held = true; state.scope = "f"; state.denied = true;
    await expect(page.locator(".live-data-content")).toBeHidden();
    await expect(dialog).toBeHidden();
    await expect.poll(() => state.waiting).toBe(true);
    state.held = false; state.release();
    await expect(page.locator('.live-data-status[data-state="denied"]')).toBeVisible();
    await expect(dialog).toBeHidden();
  });
}

test("buffered delivery is labelled as polling and reconnects after offline", async ({ page, context }) => {
  const state = await fixture(page, "en", true);
  await page.goto("/catalog/products");
  await expect(page.locator(".live-data-status")).toContainText("Updates every 5 seconds");
  await expect(page.getByRole("cell", { name: "Rice", exact: true })).toBeVisible();
  await context.setOffline(true);
  await expect(page.locator('.live-data-status[data-state="offline"]')).toBeVisible();
  state.name = "Rice after reconnect"; state.revision = "c";
  await context.setOffline(false);
  await expect(page.getByRole("cell", { name: "Rice after reconnect", exact: true })).toBeVisible();
  await expect(page.locator(".live-data-status")).toContainText("Updates every 5 seconds");
});

for (const area of ["orders", "dispatch", "references"]) {
  test(`routine refresh controls are absent from ${area}`, async ({ page }) => {
    await fixture(page, "en");
    await page.goto(area === "orders" ? "/purchase-orders/list" : area === "dispatch" ? "/transfers/dispatch" : "/sales/new");
    await expect(page.locator('.live-data-status[data-state="live"]')).toBeVisible();
    if (area === "orders") await expect(page.getByText("No saved purchase orders.", { exact: true })).toBeVisible();
    if (area === "dispatch") {
      await page.getByRole("button", { name: "Dispatch transfer", exact: true }).click();
      await expect(page.getByText("No approved transfers on this page.", { exact: true })).toBeVisible();
    }
    if (area === "references") {
      await page.getByRole("combobox", { name: "Product reference type", exact: true }).selectOption("sku");
      await expect(page.getByText("saved product references loaded.", { exact: false })).toBeVisible();
    }
    await expect(page.getByRole("button", { name: /^(Refresh|Reload)\b|รีเฟรช/i })).toHaveCount(0);
  });
}
