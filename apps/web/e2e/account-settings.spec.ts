import { expect, test } from "@playwright/test";

test.describe("read-only account settings presentation (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures are not real Cognito/Go/PostgreSQL acceptance.");

  for (const width of [1280, 390]) {
    test(`inspects only the active membership and hides denied details at ${width}px`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const other = "00000000-0000-4000-8000-000000000002";
      const branch = "00000000-0000-4000-8000-000000000003";
      let denied = false;
      let writes = 0;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() !== "GET") { writes++; await route.abort(); return; }
        const memberships = [
          { id: organization, organization_id: organization, name: "Presentation organization", role: "viewer", branch_ids: [branch] },
          { id: other, organization_id: other, name: "Other presentation organization", role: "inventory_operator", branch_ids: [] },
        ];
        if (path === "/api/v1/me") {
          await route.fulfill({ status: denied ? 403 : 200, json: denied ? { error: { code: "forbidden", message: "Private diagnostic must stay hidden" } } : { subject: "presentation-subject-".repeat(8), memberships } });
        } else if (path === "/api/v1/organizations") {
          await route.fulfill({ json: { items: memberships } });
        } else if (path === "/api/v1/dashboard") {
          await route.fulfill({ json: {} });
        } else { await route.fulfill({ status: 404, json: { error: { code: "unexpected_request", message: "Unexpected presentation route" } } }); }
      });
      await page.goto("/dashboard");
      await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
      if (width === 390) await page.getByRole("button", { name: "Open navigation" }).click();
      await page.getByRole("link", { name: "My account and access", exact: true }).click();
      await expect(page).toHaveURL(/\/settings$/);
      await expect(page.getByRole("heading", { name: "Account settings" })).toBeVisible();
      const details = page.getByRole("region", { name: "Saved account details" });
      await expect(details.getByText("viewer", { exact: true })).toBeVisible();
      await expect(details.getByText(branch, { exact: true })).toBeVisible();
      await expect(details.getByText("Other presentation organization", { exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`account-settings-${width}.png`), fullPage: true });
      denied = true;
      await details.getByRole("button", { name: "Refresh account details" }).click();
      await expect(details.getByRole("alert")).toContainText("not permitted");
      await expect(details.getByText("viewer", { exact: true })).toHaveCount(0);
      await expect(details).not.toContainText("Private diagnostic");
      denied = false;
      await details.getByRole("button", { name: "Retry account details" }).click();
      await expect(details.getByText(branch, { exact: true })).toBeVisible();
      await page.getByLabel("Organization", { exact: true }).selectOption(other);
      await expect(details.getByText("inventory_operator", { exact: true })).toBeVisible();
      await expect(details.getByText(branch, { exact: true })).toHaveCount(0);
      await expect(details).toContainText("No branch restriction recorded");
      expect(writes).toBe(0);
    });
  }
});
