import { navigationContext } from "../src/navigation";
import { expect, type Page } from "@playwright/test";

// Navigate within the SPA so session-only recovery attempts survive route changes.
export async function openTask(page: Page, path: string, discard = false) {
  const sidebar = page.locator(".sidebar");
  if (await sidebar.getAttribute("inert") !== null) await page.locator('button[aria-controls="primary-sidebar"]').click();
  const link = sidebar.locator('a[href="' + path + '"]');
  const group = link.locator('xpath=ancestor::div[contains(@class,"navigation-group")]');
  if (await group.count()) {
    const toggle = group.locator("button.navigation-toggle");
    if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  }
  await link.click();
  if (discard) {
    await expect(page.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
    await page.getByRole("button", { name: "Leave page", exact: true }).click();
  }
  await expect(page).toHaveURL(new RegExp(path + "$"));
  const task = navigationContext(path).task;
  if (task) await expect(page.getByRole("heading", { level: 1, name: task.label, exact: true })).toBeVisible();
  else await expect(page.locator("main h1")).toBeVisible();
}

export async function openCreation(page: Page) {
  const trigger = page.locator(".page-actions .task-create-trigger");
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  await expect(page.locator(".task-create")).toBeVisible();
}
