import { openTask } from "./navigation";
import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse, type Locator } from "@playwright/test";

test.describe("real transfer planning", () => {
  test.skip(process.env.REAL_E2E !== "1", "Requires PostgreSQL, the isolated identity provider and the real AI worker.");

  test("ranks timed alternatives and validates non-mutating source-constrained scenarios", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const run = randomUUID();
    const checked = async (response: APIResponse) => {
      expect(response.status(), await response.text()).toBe(200);
      return response.json();
    };
    await page.goto("/");
    await page.getByRole("link", { name: /sign in securely/i }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const organizationName = `Planning ${run}`;
    await page.getByRole("button", { name: "New organization" }).click();
    await page.getByLabel("Organization name").fill(organizationName);
    await page.getByLabel("Currency").fill("THB");
    await page.getByRole("button", { name: "Create organization" }).click();
    const organizations = page.getByLabel("Organization", { exact: true });
    await expect(organizations).toContainText(organizationName);
    const organizationID = await organizations.locator("option", { hasText: organizationName }).getAttribute("value");
    expect(organizationID).toBeTruthy();
    await organizations.selectOption(organizationID!);
    const headers = { "X-Organization-ID": organizationID!, Origin: "http://127.0.0.1:4175" };
    const get = async (path: string) => checked(await page.request.get(`/api/v1${path}`, { headers }));
    const post = async (path: string, data: unknown) => checked(await page.request.post(`/api/v1${path}`, {
      headers: { ...headers, "Idempotency-Key": randomUUID() }, data,
    }));
    const formFor = (heading: string) => page.locator("form").filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
    const mutate = async (button: Locator, path: string) => {
      const response = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/v1${path}` && response.request().method() === "POST");
      await button.click();
      return checked(await response);
    };
    const targetBranch = await post("/branches", { name: `Target ${run}`, code: `T${run.slice(0, 8)}` });
    const sourceBranch = await post("/branches", { name: `Source ${run}`, code: `S${run.slice(0, 8)}` });
    const target = await post("/locations", { branch_id: targetBranch.id, name: `Target backroom ${run}`, kind: "backroom" });
    const source = await post("/locations", { branch_id: sourceBranch.id, name: `Source warehouse ${run}`, kind: "warehouse" });
    const product = await post("/products", { sku: `PLAN-${run}`, name: `Planning product ${run}`, unit: "each", safety_stock_milli: 1000 });
    const supplier = await post("/suppliers", { name: `Slow supplier ${run}`, lead_time_days: 10 });
    await post("/supplier-products", { supplier_id: supplier.id, product_id: product.id, unit_cost_minor: 100, moq_milli: 1000, pack_milli: 1000 });
    await post("/transfer-policies", { source_branch_id: sourceBranch.id, destination_branch_id: targetBranch.id, lead_time_days: 1, cost_minor: 200 });
    for (const [locationID, quantity] of [[target.id, 1000], [source.id, 20000]] as const) {
      await post("/inventory/adjustments", { location_id: locationID, product_id: product.id, quantity_milli: quantity, reason: "Isolated planning acceptance opening stock" });
    }
    const rows = [targetBranch.id, sourceBranch.id].flatMap((branchID) => Array.from({ length: 70 }, (_, index) => {
      const date = new Date();
      date.setUTCDate(date.getUTCDate() + index - 70);
      return { source_id: `${run}-${branchID}-${index}`, branch_id: branchID, product_id: product.id, date: date.toISOString().slice(0, 10), quantity_milli: 1000 };
    }));
    expect((await post("/sales/import", { source: "E2E-PLANNING", rows })).inserted).toBe(140);
    await openTask(page, "/intelligence/forecasts");
    const forecastForm = formFor("Request forecast");
    for (const branchID of [targetBranch.id, sourceBranch.id]) {
      await forecastForm.getByLabel("Branch", { exact: true }).selectOption(branchID);
      await forecastForm.getByLabel("Product", { exact: true }).selectOption(product.id);
      const forecast = await mutate(forecastForm.getByRole("button", { name: "Request forecast" }), "/forecasts");
      expect(forecast.result.points).toHaveLength(7);
    }
    await openTask(page, "/intelligence/risks");
    const filter = formFor("Risk and recommendation filter");
    await filter.getByLabel("Branch", { exact: true }).selectOption(targetBranch.id);
    await filter.getByLabel("Product", { exact: true }).selectOption(product.id);
    const recommendationResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/recommendations" && new URL(response.url()).searchParams.get("branch_id") === targetBranch.id);
    await filter.getByRole("button", { name: "Load intelligence" }).click();
    const recommendations = await checked(await recommendationResponse);
    expect(recommendations.items).toHaveLength(1);
    const plans = recommendations.items[0].plans;
    const best = plans[0];
    expect(best).toMatchObject({ name: "transfer", rank: 1, timing_feasible: true, source_location_id: source.id, cost_minor: 200 });
    expect(best.transfer_milli).toBeGreaterThan(0);
    expect(plans).toEqual(expect.arrayContaining([expect.objectContaining({ name: "supplier_purchase", timing_feasible: false })]));
    const recommendationsPanel = page.locator("section").filter({ has: page.getByRole("heading", { name: "Recommendations", exact: true }) });
    const transferRow = recommendationsPanel.getByRole("row").filter({ has: page.getByRole("cell", { name: "transfer", exact: true }) });
    await expect(transferRow.getByRole("cell", { name: best.source_name, exact: true })).toBeVisible();
    await expect(transferRow.getByRole("cell", { name: String(best.transfer_milli), exact: true })).toBeVisible();
    await expect(transferRow.getByRole("cell", { name: "200", exact: true })).toBeVisible();
    const before = { balances: await get("/inventory"), movements: await get("/inventory/movements?limit=100") };
    await openTask(page, "/intelligence/simulations");
    const simulationForm = formFor("Run simulation");
    const fillScenario = async (quantity: number, arrival: number) => {
      await simulationForm.getByLabel("Branch", { exact: true }).selectOption(targetBranch.id);
      await simulationForm.getByLabel("Product", { exact: true }).selectOption(product.id);
      await simulationForm.getByLabel("Source context (optional)").selectOption(source.id);
      await simulationForm.getByLabel("Hypothetical transfer (thousandths)").fill(String(quantity));
      await simulationForm.getByLabel("Hypothetical purchase (thousandths)").fill("0");
      await simulationForm.getByLabel("Arrival day").fill(String(arrival));
    };
    await fillScenario(best.transfer_milli, 1);
    const simulation = await mutate(simulationForm.getByRole("button", { name: "Run simulation" }), "/simulations");
    expect(simulation.result).toMatchObject({ hypothetical: true, constraints_validated: true, timing_policy_validated: true, timing_feasible: true, cost_minor: 200 });
    expect(simulation.result.source_projection).toEqual(best.source_projection);
    const result = page.getByRole("region", { name: "Simulation result" });
    await expect(result.getByText("Configured constraints validated", { exact: true })).toBeVisible();
    await expect(result.getByRole("rowheader", { name: "Source after transfer" })).toBeVisible();
    await fillScenario(best.transfer_milli, 0);
    const early = await mutate(simulationForm.getByRole("button", { name: "Run simulation" }), "/simulations");
    expect(early.result).toMatchObject({ hypothetical: true, constraints_validated: false, timing_policy_validated: true, timing_feasible: false });
    await expect(result.getByText("Timing conflicts with configured lead times", { exact: true })).toBeVisible();
    await fillScenario(20001, 1);
    const rejected = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/simulations" && response.request().method() === "POST");
    await simulationForm.getByRole("button", { name: "Run simulation" }).click();
    expect((await rejected).status()).toBe(409);
    await expect(simulationForm.getByRole("alert")).toContainText("Scenario transfer exceeds verified source surplus");
    expect(await get("/inventory")).toEqual(before.balances);
    expect(await get("/inventory/movements?limit=100")).toEqual(before.movements);
    await page.screenshot({ path: testInfo.outputPath("transfer-planning-constraints.png"), fullPage: true });

    const incomingSupplier = await post("/suppliers", { name: `Immediate supplier ${run}`, lead_time_days: 0 });
    await post("/supplier-products", { supplier_id: incomingSupplier.id, product_id: product.id, unit_cost_minor: 100, moq_milli: 1000, pack_milli: 1000 });
    await post("/approval-policies", { name: `Incoming policy ${run}`, min_amount_minor: 0, approver_role: "organization_admin", allow_self_approval: true });
    const order = await post("/purchase-orders", {
      supplier_id: incomingSupplier.id, location_id: target.id, expected_date: new Date().toISOString().slice(0, 10),
      items: [{ product_id: product.id, quantity_milli: 10000 }],
    });
    const recommendationPath = `/recommendations?branch_id=${targetBranch.id}&product_id=${product.id}`;
    expect((await get(recommendationPath)).items).toHaveLength(1);
    const submitted = await post(`/purchase-orders/${order.id}/submit`, {});
    expect(submitted.status).toBe("pending_approval");
    const approved = await post(`/purchase-orders/${order.id}/approve`, { version: submitted.version, step_index: submitted.approval_step_index, reason: "Verify confirmed incoming stock prevents duplicate planning" });
    expect(approved.status).toBe("approved");
    expect((await get(recommendationPath)).items).toHaveLength(1);
    expect((await post(`/purchase-orders/${order.id}/release`, {})).status).toBe("released");
    expect((await get(recommendationPath)).items).toEqual([]);
    expect(await get("/inventory")).toEqual(before.balances);
    expect(await get("/inventory/movements?limit=100")).toEqual(before.movements);
    await page.goto("/intelligence/risks");
    await filter.getByLabel("Branch", { exact: true }).selectOption(targetBranch.id);
    await filter.getByLabel("Product", { exact: true }).selectOption(product.id);
    await filter.getByRole("button", { name: "Load intelligence" }).click();
    await expect(recommendationsPanel.getByText("No recommendations available", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("transfer-planning-incoming-covered.png"), fullPage: true });
  });
});
