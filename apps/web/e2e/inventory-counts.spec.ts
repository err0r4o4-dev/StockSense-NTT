import { openTask } from "./navigation";
import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse, type Locator } from "@playwright/test";

interface StockBalance {
  location_id: string;
  product_id: string;
  on_hand_milli: number;
  reserved_milli: number;
}

test.describe("real stock count safeguards", () => {
  test.skip(process.env.REAL_E2E !== "1", "Requires the opt-in Cognito fixture and migrated PostgreSQL.");

  test("cancels drafts and rejects stale snapshots without changing stock or ledger", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const run = randomUUID();
    const checked = async (response: APIResponse, status = 200) => {
      expect(response.status(), await response.text()).toBe(status);
      return response.json();
    };
    await page.goto("/");
    await page.getByRole("link", { name: /sign in securely/i }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const origin = "http://127.0.0.1:4175";
    const organization = await checked(await page.request.post("/api/v1/organizations", {
      headers: { Origin: origin, "Idempotency-Key": randomUUID() },
      data: { name: `Count safeguards ${run}`, currency: "THB" },
    }), 201);
    const headers = { Origin: origin, "X-Organization-ID": organization.id };
    const post = async (path: string, data: unknown) => checked(await page.request.post(`/api/v1${path}`, {
      headers: { ...headers, "Idempotency-Key": randomUUID() }, data,
    }));
    const get = async (path: string) => checked(await page.request.get(`/api/v1${path}`, { headers }));
    const branch = await post("/branches", { name: `Count branch ${run}`, code: `C${run.slice(0, 8)}` });
    const location = await post("/locations", { branch_id: branch.id, name: `Count backroom ${run}`, kind: "backroom" });
    const product = await post("/products", { sku: `COUNT-${run}`, name: "Count safeguard item", unit: "each" });
    const adjust = async (quantity: number) => post("/inventory/adjustments", {
      location_id: location.id, product_id: product.id, quantity_milli: quantity, reason: "Count safeguard fixture",
    });
    await adjust(10000);
    await page.reload();
    await page.getByLabel("Organization", { exact: true }).selectOption(organization.id);
    await openTask(page, "/inventory/counts");
    const panel = page.locator("section").filter({ has: page.getByRole("heading", { name: "Stock count & reconciliation", exact: true }) });
    const mutate = async (button: Locator, path: string, status = 200) => {
      const response = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/v1${path}` && response.request().method() === "POST");
      await button.click();
      return checked(await response, status);
    };
    const saveCount = async (quantity: string) => {
      await openTask(page, "/inventory/counts");
      await panel.getByLabel("Count location", { exact: true }).selectOption(location.id);
      await panel.getByLabel("Counted product", { exact: true }).selectOption(product.id);
      await panel.getByLabel("Counted quantity (thousandths)", { exact: true }).fill(quantity);
      await panel.getByLabel("Reconciliation reason", { exact: true }).fill("Browser safeguard reconciliation");
      return mutate(panel.getByRole("button", { name: "Save count draft" }), "/inventory/counts");
    };
    const stockState = async () => {
      const balance = (await get("/inventory")).items.find((item: StockBalance) => item.location_id === location.id && item.product_id === product.id);
      expect(balance).toBeTruthy();
      return { balance, movements: (await get("/inventory/movements")).items };
    };
    const initial = await stockState();
    const cancelled = await saveCount("9000");
    await openTask(page, "/inventory/count-history");
    const cancelRow = panel.locator("article.count-row").filter({ hasText: cancelled.id });
    expect((await mutate(cancelRow.getByRole("button", { name: "Cancel draft" }), `/inventory/counts/${cancelled.id}/cancel`)).status).toBe("cancelled");
    expect((await get("/inventory/counts")).items.find((item: { id: string }) => item.id === cancelled.id).status).toBe("cancelled");
    expect(await stockState()).toEqual(initial);

    const stale = await saveCount("8000");
    await openTask(page, "/inventory/count-history");
    const staleRow = panel.locator("article.count-row").filter({ hasText: stale.id });
    await adjust(1000);
    const changed = await stockState();
    expect(changed.balance.on_hand_milli).toBe(11000);
    const rejected = await mutate(staleRow.getByRole("button", { name: "Apply snapshot" }), `/inventory/counts/${stale.id}/apply`, 409);
    expect(rejected.error.code).toBe("conflict");
    await expect(panel.getByRole("alert")).toHaveText("The server rejected this count operation. Check quantities, saved counts and references before trying again.");
    expect((await get("/inventory/counts")).items.find((item: { id: string }) => item.id === stale.id).status).toBe("draft");
    expect(await stockState()).toEqual(changed);
    expect((await mutate(staleRow.getByRole("button", { name: "Cancel draft" }), `/inventory/counts/${stale.id}/cancel`)).status).toBe("cancelled");
    await expect(panel.getByRole("alert")).toHaveCount(0);
    expect(await stockState()).toEqual(changed);
    await page.screenshot({ path: testInfo.outputPath("count-safeguards.png"), fullPage: true, animations: "disabled" });
  });
});
