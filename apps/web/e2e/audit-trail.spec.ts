import { expect, test } from "@playwright/test";

test.describe("saved audit presentation (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures do not prove Go authorization or PostgreSQL persistence.");
  for (const width of [1280, 390]) {
    test(`browses server pages and hides forbidden events at ${width}px`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const saved = (number: number) => ({ id: `00000000-0000-4000-8000-${String(number + 10).padStart(12, "0")}`, organization_id: organization, actor: "presentation-actor", action: "POST /inventory/adjustments", resource_id: `/inventory/adjustments/${number}`, created_at: "2026-10-20T15:00:00Z" });
      let denied = false;
      let writes = 0;
      const requestedOffsets: string[] = [];
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        if (route.request().method() !== "GET") { writes++; await route.abort(); return; }
        if (url.pathname === "/api/v1/me") await route.fulfill({ json: { subject: "presentation-admin", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "organization_admin", branch_ids: [] }] } });
        else if (url.pathname === "/api/v1/organizations") await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "organization_admin" }] } });
        else if (url.pathname === "/api/v1/audit") {
          expect(route.request().headers()["x-organization-id"]).toBe(organization);
          expect(url.searchParams.get("limit")).toBe("21");
          const offset = url.searchParams.get("offset") ?? "";
          requestedOffsets.push(offset);
          await route.fulfill({ status: denied ? 403 : 200, json: denied ? { error: { message: "Private audit diagnostic" } } : { items: offset === "20" ? [saved(21)] : Array.from({ length: 21 }, (_, index) => saved(index + 1)) } });
        } else await route.fulfill({ status: 404, json: { error: { message: "Unexpected presentation request" } } });
      });
      await page.goto("/audit");
      await expect(page.getByRole("heading", { name: "Audit trail", exact: true })).toBeVisible();
      await expect(page.getByRole("cell", { name: "/inventory/adjustments/1", exact: true })).toBeVisible();
      await expect(page.getByRole("cell", { name: "/inventory/adjustments/21", exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Older audit events" }).click();
      await expect(page.getByRole("cell", { name: "/inventory/adjustments/21", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Older audit events" })).toBeDisabled();
      await page.getByRole("button", { name: "Newer audit events" }).click();
      await expect(page.getByRole("cell", { name: "/inventory/adjustments/1", exact: true })).toBeVisible();
      if (width === 390) {
        const region = page.getByRole("region", { name: "Scroll saved audit events" });
        await region.focus();
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`audit-trail-${width}.png`), fullPage: true });
      denied = true;
      await page.getByRole("button", { name: "Refresh latest audit events" }).click();
      await expect(page.getByRole("alert")).toContainText("not permitted");
      await expect(page.getByRole("table", { name: "Saved audit events" })).toHaveCount(0);
      await expect(page.getByRole("alert")).not.toContainText("Private audit diagnostic");
      denied = false;
      await page.getByRole("button", { name: "Retry audit events" }).click();
      await expect(page.getByRole("table", { name: "Saved audit events" })).toBeVisible();
      expect(requestedOffsets).toContain("20");
      expect(writes).toBe(0);
    });
  }
});
