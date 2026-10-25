import { expect, test } from "@playwright/test";

test.describe("organization dialog positioning (intercepted presentation)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures do not verify Cognito or business writes.");

  for (const locale of ["en", "th"]) for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 667 }]) {
    test(`centers the complete ${locale} organization form at ${viewport.width}px`, async ({ page }, info) => {
      await page.setViewportSize(viewport);
      await page.addInitScript((language) => {
        localStorage.setItem("stocksense.locale", language);
        sessionStorage.removeItem("stocksense.organizationId");
      }, locale);
      await page.route("**/api/v1/**", (route) => route.fulfill({ json: new URL(route.request().url()).pathname.endsWith("/me") ? { subject: "presentation-only", memberships: [] } : { items: [] } }));
      await page.goto("/catalog/products");
      const trigger = page.getByRole("button", { name: locale === "th" ? "องค์กรใหม่" : "New organization", exact: true });
      await trigger.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect.poll(async () => {
        const box = await dialog.boundingBox();
        return box ? Math.abs(box.y + box.height / 2 - viewport.height / 2) : Infinity;
      }).toBeLessThanOrEqual(2);
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(8);
      expect(box.y).toBeGreaterThanOrEqual(12);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - 8);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - 12);
      await expect(dialog.locator("input").first()).toBeFocused();
      await expect(dialog.locator(".action-dialog-footer button[type=submit]")).toBeInViewport();
      await page.screenshot({ path: info.outputPath("organization-dialog.png"), animations: "disabled" });
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await expect(trigger).toBeFocused();
    });
  }
});
