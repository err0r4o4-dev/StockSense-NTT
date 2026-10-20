import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse } from "@playwright/test";

test.describe("real approval policy lifecycle", () => {
  test.skip(process.env.REAL_E2E !== "1", "Requires opt-in Cognito fixture and migrated PostgreSQL.");

  test("edits and retires policies without changing submitted approvals", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const checked = async (response: APIResponse, status = 200) => {
      expect(response.status(), await response.text()).toBe(status);
      return response.json();
    };
    await page.goto("/");
    await page.getByRole("link", { name: /sign in securely/i }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const run = randomUUID();
    const origin = "http://127.0.0.1:4175";
    const organization = await checked(await page.request.post("/api/v1/organizations", { headers: { Origin: origin, "Idempotency-Key": randomUUID() }, data: { name: `Policy lifecycle ${run}`, currency: "THB" } }), 201);
    const headers = { Origin: origin, "X-Organization-ID": organization.id };
    const post = async (path: string, data: unknown) => checked(await page.request.post(`/api/v1${path}`, { headers: { ...headers, "Idempotency-Key": randomUUID() }, data }));
    const get = async (path: string) => checked(await page.request.get(`/api/v1${path}`, { headers }));
    const branch = await post("/branches", { name: "Policy branch", code: `L${run.slice(0, 8)}` });
    const location = await post("/locations", { branch_id: branch.id, name: "Policy backroom", kind: "backroom" });
    const product = await post("/products", { sku: `LIFE-${run}`, name: "Policy product", unit: "each", safety_stock_milli: 0 });
    const supplier = await post("/suppliers", { name: "Policy supplier", lead_time_days: 1 });
    await post("/supplier-products", { supplier_id: supplier.id, product_id: product.id, unit_cost_minor: 100, moq_milli: 1000, pack_milli: 1000 });
    const policy = await post("/approval-policies", {
      name: "Original policy", min_amount_minor: 0, branch_id: branch.id, expires_after_hours: 24,
      require_distinct_approvers: false,
      steps: [{ approver_role: "branch_manager", allow_self_approval: true }, { approver_role: "organization_admin", allow_self_approval: true }],
    });
    const newOrder = () => post("/purchase-orders", { supplier_id: supplier.id, location_id: location.id, expected_date: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10), items: [{ product_id: product.id, quantity_milli: 1000 }] });
    const order = await newOrder();
    const submitted = await post(`/purchase-orders/${order.id}/submit`, {});
    expect(submitted.approval_steps).toHaveLength(2);
    await page.reload();
    await page.getByLabel("Organization", { exact: true }).selectOption(organization.id);
    await page.getByRole("link", { name: "Approvals", exact: true }).click();
    await page.getByRole("button", { name: "Policies", exact: true }).click();
    await page.getByRole("button", { name: "Edit Original policy", exact: true }).click();
    await page.getByLabel("Policy name").fill("Updated policy");
    await page.getByLabel("Expires after (hours)").fill("48");
    await page.getByRole("button", { name: "Remove step 2" }).click();
    await page.getByLabel("Approver role 1").selectOption("organization_admin");
    const editedResponse = page.waitForResponse((response) => response.url().endsWith(`/approval-policies/${policy.id}`) && response.request().method() === "PATCH");
    await page.getByRole("button", { name: "Save policy changes" }).click();
    const edited = await checked(await editedResponse);
    expect(edited.version).toBe(2);
    expect(edited.active).toBe(true);
    expect(edited.steps).toHaveLength(1);
    expect(edited.expires_after_hours).toBe(48);
    await expect(page.getByText("Approval policy updated. Existing requests keep their approval snapshot.")).toBeVisible();

    await page.getByRole("button", { name: "Deactivate Updated policy", exact: true }).click();
    await expect(page.getByRole("region", { name: "Policy status confirmation" })).toBeVisible();
    const deactivatedResponse = page.waitForResponse((response) => response.url().endsWith(`/approval-policies/${policy.id}/deactivate`) && response.request().method() === "POST");
    await page.getByRole("button", { name: "Confirm deactivation", exact: true }).click();
    const deactivated = await checked(await deactivatedResponse);
    expect(deactivated.active).toBe(false);
    expect(deactivated.version).toBe(3);
    await expect(page.getByRole("button", { name: "Reactivate Updated policy" })).toBeVisible();
    const unguarded = await page.request.post(`/api/v1/approval-policies/${policy.id}/reactivate`, { headers: { ...headers, "Idempotency-Key": randomUUID() }, data: {} });
    expect(unguarded.status()).toBe(422);
    const stale = await page.request.post(`/api/v1/approval-policies/${policy.id}/reactivate`, { headers: { ...headers, "Idempotency-Key": randomUUID() }, data: { version: 2 } });
    expect(stale.status()).toBe(409);
    const waiting = await newOrder();
    const blocked = await page.request.post(`/api/v1/purchase-orders/${waiting.id}/submit`, { headers: { ...headers, "Idempotency-Key": randomUUID() }, data: {} });
    expect(blocked.status()).toBe(409);
    const oldSnapshot = (await get("/purchase-orders")).items.find((item: { id: string }) => item.id === order.id);
    expect(oldSnapshot.approval_steps).toEqual(submitted.approval_steps);
    expect(oldSnapshot.approval_expires_at).toBe(submitted.approval_expires_at);
    const first = await post(`/purchase-orders/${order.id}/approve`, { version: submitted.version, step_index: 0 });
    expect(first.status).toBe("pending_approval");
    const final = await post(`/purchase-orders/${order.id}/approve`, { version: submitted.version, step_index: 1 });
    expect(final.status).toBe("approved");

    await page.getByRole("button", { name: "Reactivate Updated policy", exact: true }).click();
    const reactivatedResponse = page.waitForResponse((response) => response.url().endsWith(`/approval-policies/${policy.id}/reactivate`) && response.request().method() === "POST");
    await page.getByRole("button", { name: "Confirm reactivation", exact: true }).click();
    const reactivated = await checked(await reactivatedResponse);
    expect(reactivated.active).toBe(true);
    expect(reactivated.version).toBe(4);
    const future = await post(`/purchase-orders/${waiting.id}/submit`, {});
    expect(future.approval_steps).toEqual(edited.steps);
    await expect(page.getByText("Policy reactivated. Future submissions can match this policy.")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath("e2e-policy-lifecycle-desktop.png"), fullPage: true, animations: "disabled" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: testInfo.outputPath("e2e-policy-lifecycle-mobile.png"), fullPage: true, animations: "disabled" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect((await get("/inventory")).items).toEqual([]);
    expect((await get("/inventory/movements")).items).toEqual([]);
    expect((await get(`/approvals?purchase_order_id=${order.id}`)).items).toHaveLength(2);
  });
});
