import { expect, test } from "@playwright/test";

test("shows an actionable login state when no BFF session exists", async ({ page }) => {
  test.skip(process.env.REAL_E2E === "1", "This test intercepts /me and is not part of the real API suite.");
  await page.route("**/api/v1/me", (route) => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { code: "unauthenticated", message: "Sign in required." } }) }));
  await page.goto("/");
  await expect(page.getByRole("link", { name: /sign in securely/i })).toHaveAttribute("href", "/auth/login");
  await expect(page.getByRole("status")).toContainText("If sign-in is unavailable, contact an administrator.");
});
