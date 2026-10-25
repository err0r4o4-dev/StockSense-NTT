import { expect, test } from "@playwright/test";

const org = "00000000-0000-4000-8000-000000000001";
const branch = "00000000-0000-4000-8000-000000000002";
const product = "00000000-0000-4000-8000-000000000003";
const otherProduct = "00000000-0000-4000-8000-000000000004";

// Intercepted local API fixtures; no signed-session or deployed acceptance claim.
for (const locale of ["en", "th"]) for (const width of [1440, 390]) {
  test(`forecast product filter ${locale} ${width}`, async ({ page }) => {
    const requests: string[] = [];
    await page.addInitScript(({ org, locale }) => {
      sessionStorage.setItem("stocksense.organizationId", org);
      localStorage.setItem("stocksense.locale", locale);
    }, { org, locale });
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const endpoint = url.pathname.replace("/api/v1", "");
      const member = { id: org, organization_id: org, name: "Forecast filter fixture", role: "organization_admin", branch_ids: [] };
      let body: unknown = { items: [] };
      if (endpoint === "/me") body = { subject: "forecast-filter-fixture", memberships: [member] };
      if (endpoint === "/organizations") body = { items: [member] };
      if (endpoint === "/realtime") {
        await route.fulfill({ contentType: "text/event-stream", body: `event: revision\ndata: ${JSON.stringify({ revision: "a".repeat(64), scope: "b".repeat(64) })}\n\n` });
        return;
      }
      if (endpoint === "/products") body = { items: [{ id: product, organization_id: org, name: "Rice", sku: "RICE" }, { id: otherProduct, organization_id: org, name: "Milk", sku: "MILK" }] };
      if (endpoint === "/forecasts") {
        requests.push(url.search);
        const row = (index: number, productId: string, name: string) => ({ id: `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`, organization_id: org, branch_id: branch, branch_name: "Central", product_id: productId, product_name: name, result: { model: "seasonal", points: [] } });
        body = { items: url.searchParams.has("product_id") ? [row(2, product, "Rice forecast")] : [row(1, otherProduct, "Milk forecast"), row(2, product, "Rice forecast")], next_offset: null };
      }
      await route.fulfill({ json: body });
    });
    await page.goto("/intelligence/forecasts");
    await expect(page.getByRole("heading", { name: "Milk forecast" })).toBeVisible();
    const select = page.locator('main form[data-navigation-safe] select[name="product_id"]');
    await expect(select).toBeEnabled();
    // Exercise the searchable custom dropdown with pointer/keyboard input.
    await select.click();
    await page.getByRole("option", { name: "Rice (RICE)", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Milk forecast" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Rice forecast" })).toBeVisible();
    expect(requests.at(-1)).toBe(`?limit=20&offset=0&product_id=${product}`);
    await page.getByRole("button", { name: locale === "en" ? "Clear filters" : "ล้างตัวกรอง", exact: true }).click();
    await expect(select).toHaveValue("");
    await expect(page.getByRole("heading", { name: "Milk forecast" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
