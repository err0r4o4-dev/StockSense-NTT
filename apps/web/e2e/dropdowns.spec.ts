import { expect, test, type Locator, type Page } from "@playwright/test";

const organizationId = "00000000-0000-4000-8000-000000000001";
const organizations = Array.from({ length: 10 }, (_, index) => ({
  id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  name: index === 0 ? `StockSense คลังสำนักงานใหญ่ · ${organizationId} · Distribution headquarters` : index === 1 ? "Bangkok distribution" : `StockSense branch ${index + 1}`,
  role: index === 1 ? "viewer" : "organization_admin", branch_ids: [],
}));
const branches = Array.from({ length: 22 }, (_, index) => ({ id: `00000000-0000-4000-9000-${String(index + 1).padStart(12, "0")}`, organization_id: organizationId, name: `Branch ${index + 1}` }));

async function expectVisiblePopup(page: Page, popup: Locator) {
  await expect(popup).toBeVisible();
  const result = await popup.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { inViewport: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight, portal: element.parentElement === document.body,
      covered: [rect.left + 12, rect.right - 12].some((x) => !element.contains(document.elementFromPoint(x, rect.top + 24))) };
  });
  expect(result).toEqual({ inViewport: true, portal: true, covered: false });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test.describe("StockSense dropdown presentation", () => {
  test.skip(process.env.REAL_E2E === "1", "Intercepted presentation fixtures do not establish signed-session or database acceptance.");
  test.use({ hasTouch: true });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((id) => { sessionStorage.setItem("stocksense.organizationId", id); localStorage.setItem("stocksense.locale", "th"); }, organizationId);
    await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
    await page.route("**/api/v1/**", (route) => {
      const url = new URL(route.request().url());
      const selectedOrganization = route.request().headers()["x-organization-id"] ?? organizationId;
      const items = url.pathname.endsWith("/organizations") ? organizations : url.pathname.endsWith("/branches") ? branches.slice(Number(url.searchParams.get("offset") ?? 0), Number(url.searchParams.get("offset") ?? 0) + 21).map((branch) => ({ ...branch, organization_id: selectedOrganization })) : [];
      return route.fulfill({ json: url.pathname.endsWith("/me") ? { subject: "dropdown-presentation", memberships: organizations.map((org) => ({ ...org, organization_id: org.id })) } : { items } });
    });
  });

  for (const width of [1440, 768, 390, 320]) {
    test(`supports EN/TH, keyboard, touch and long names at ${width}px`, async ({ page }, testInfo) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/inventory/balances");
      await expect(page.locator(".inventory-filter-form")).toBeVisible();
      for (const language of ["TH", "EN"]) {
        await page.getByRole("button", { name: language, exact: true }).click();
        const control = page.locator("#organization");
        const previous = await control.inputValue();
        await control.click();
        expect(await control.evaluate((element) => getComputedStyle(element).backgroundImage)).toBe("none");
        const popup = page.locator(".ss-select-popup");
        await expectVisiblePopup(page, popup);
        await expect(popup.getByText(organizations[0].name, { exact: true })).toBeVisible();
        await expect(popup.getByText(language === "TH" ? "ผู้ดูแลระบบองค์กร" : "Organization admin", { exact: true }).first()).toBeVisible();
        await expect(popup.locator(".lucide-building2").first()).toBeVisible();
        await expect(popup.locator('[aria-selected="true"] .lucide-check')).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath(`organizations-${width}-${language}.png`), animations: "disabled" });
        await page.keyboard.press("ArrowDown");
        await expect(control).toHaveValue(previous);
        await page.keyboard.press("Escape");
        await expect(control).toBeFocused();
        await expect(popup).toBeHidden();
        if (width <= 390) await control.tap(); else await control.click();
        const search = popup.getByRole("searchbox");
        await search.fill("no-such-organization");
        await expect(popup.getByRole("status")).toBeVisible();
        await expect(control).toHaveValue(previous);
        await search.fill("Bangkok");
        const choice = popup.getByRole("option", { name: /Bangkok/ });
        const rect = await choice.boundingBox();
        expect(rect!.height).toBeGreaterThanOrEqual(44);
        await page.touchscreen.tap(rect!.x + rect!.width / 2, rect!.y + rect!.height / 2);
        await expect(control).toHaveValue(organizations[1].id);
        await expect(popup).toBeHidden();
        await expect(control).toBeFocused();
        await control.click();
        await page.keyboard.press("Tab");
        await expect(page.getByRole("button", { name: language === "TH" ? "องค์กรใหม่" : "New organization", exact: true })).toBeFocused();
        await expect(popup).toBeHidden();
      }
      expect(errors).toEqual([]);
    });
  }

  test("keeps form reset, local search scope, reference paging and popup containment", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/inventory/balances");
    await page.getByRole("button", { name: "EN", exact: true }).click();
    const sort = page.getByRole("combobox", { name: "Sort stock" });
    await sort.scrollIntoViewIfNeeded();
    await page.locator(".inventory-workspace").evaluate((element) => { element.style.overflow = "hidden"; });
    await sort.click();
    await expectVisiblePopup(page, page.locator(".ss-select-popup"));
    await expect(page.locator(".ss-select-popup").getByRole("searchbox")).toHaveCount(0);
    await page.keyboard.press("End");
    await expect(sort).toHaveValue("sku");
    await page.screenshot({ path: testInfo.outputPath("form-select-390-EN.png"), animations: "disabled" });
    await page.keyboard.press("Enter");
    await expect(sort).toHaveValue("updated_desc");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(sort).toHaveValue("sku");
    const branch = page.getByRole("combobox", { name: "Branch (all by default)", exact: true });
    await expect(branch).toBeEnabled();
    await branch.click();
    const popup = page.locator(".ss-select-popup");
    await popup.getByRole("searchbox").fill("Branch 22");
    await expect(popup.getByRole("status")).toHaveText("No loaded choices match.");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Load more branches", exact: true }).click();
    await expect(branch).toBeEnabled();
    await branch.click();
    await popup.getByRole("searchbox").fill("Branch 22");
    await popup.getByRole("option", { name: "Branch 22", exact: true }).click();
    await expect(branch).toHaveValue(branches[21].id);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await branch.click();
    expect(await popup.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
    await page.keyboard.press("Escape");
  });
});
