import { openTask, openCreation } from "./navigation";
import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse, type Locator } from "@playwright/test";

interface BalanceItem {
  location_id: string;
  product_id: string;
  on_hand_milli: number;
  reserved_milli: number;
}

test.describe("real authenticated operational workflow", () => {
  test.skip(process.env.REAL_E2E !== "1", "Requires the opt-in external Cognito fixture, PostgreSQL, and AI worker.");

  test("reconciles procurement, replenishment, transfer, forecast and ledger through real APIs", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const run = randomUUID();
    const organizationName = `E2E ${run}`;
    const dateAt = (offset: number) => {
      const date = new Date();
      date.setUTCDate(date.getUTCDate() + offset);
      return date.toISOString().slice(0, 10);
    };
    const checked = async (response: APIResponse) => {
      expect(response.status(), await response.text()).toBe(200);
      return response.json();
    };

    await page.goto("/");
    await page.getByRole("link", { name: /sign in securely/i }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const organizationSelect = page.getByLabel("Organization", { exact: true });
    await page.getByRole("button", { name: "New organization" }).click();
    await page.getByLabel("Organization name").fill(organizationName);
    await page.getByLabel("Currency").fill("THB");
    await page.getByRole("button", { name: "Create organization" }).click();
    await expect(organizationSelect).toContainText(organizationName);
    const organizationID = await organizationSelect.locator("option", { hasText: organizationName }).getAttribute("value");
    expect(organizationID).toBeTruthy();
    await organizationSelect.selectOption(organizationID!);

    const headers = { "X-Organization-ID": organizationID!, Origin: "http://127.0.0.1:4175" };
    const get = async (path: string) => checked(await page.request.get(`/api/v1${path}`, { headers }));
    const post = async (path: string, data: unknown) => checked(await page.request.post(`/api/v1${path}`, {
      headers: { ...headers, "Idempotency-Key": randomUUID() }, data,
    }));
    const formFor = (heading: string) => page.locator("form").filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
    const clickMutation = async (button: Locator, path: string) => {
      const response = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/v1${path}` && response.request().method() === "POST");
      await button.click();
      return checked(await response);
    };

    await openTask(page, "/locations/branches");
    await openCreation(page);
    await page.getByLabel("Branch name").fill(`Branch ${run}`);
    await page.getByLabel("Branch code").fill(`B${run.slice(0, 8)}`);
    const branch = await clickMutation(page.getByRole("button", { name: "Create branch" }), "/branches");
    await expect(page.getByRole("cell", { name: `Branch ${run}`, exact: true })).toBeVisible();

    await openTask(page, "/catalog/products");
    await openCreation(page);
    await page.getByLabel("SKU", { exact: true }).fill(`SKU-${run}`);
    await page.getByLabel("Product name").fill(`Product ${run}`);
    await page.getByLabel("Unit", { exact: true }).fill("each");
    await page.getByLabel(/Safety stock/).fill("1000");
    const product = await clickMutation(page.getByRole("button", { name: "Create product" }), "/products");
    await openTask(page, "/catalog/suppliers");
    await openCreation(page);
    await page.getByLabel("Supplier name").fill(`Supplier ${run}`);
    await page.getByLabel("Lead time (days)").fill("3");
    const supplier = await clickMutation(page.getByRole("button", { name: "Create supplier" }), "/suppliers");

    const destinationBranch = await post("/branches", { name: `Destination ${run}`, code: `D${run.slice(0, 8)}` });
    const backroom = await post("/locations", { branch_id: branch.id, name: `Backroom ${run}`, kind: "backroom" });
    const shelf = await post("/locations", { branch_id: branch.id, name: `Shelf ${run}`, kind: "shelf" });
    const destination = await post("/locations", { branch_id: destinationBranch.id, name: `Destination ${run}`, kind: "backroom" });
    await post("/supplier-products", { supplier_id: supplier.id, product_id: product.id, unit_cost_minor: 100, moq_milli: 1000, pack_milli: 1000 });
    await post("/transfer-policies", { source_branch_id: branch.id, destination_branch_id: destinationBranch.id, lead_time_days: 1, cost_minor: 150 });
    await post("/approval-policies", { name: `Policy ${run}`, min_amount_minor: 0, approver_role: "organization_admin", allow_self_approval: true });
    await post("/inventory/adjustments", { location_id: backroom.id, product_id: product.id, quantity_milli: 10000, reason: "E2E opening stock" });
    await openTask(page, "/inventory/counts");
    await page.getByLabel("Count location", { exact: true }).selectOption(backroom.id);
    await page.getByLabel("Counted product", { exact: true }).selectOption(product.id);
    await page.getByLabel("Counted quantity (thousandths)", { exact: true }).fill("9000");
    await page.getByLabel("Reconciliation reason", { exact: true }).fill("E2E reconciliation");
    const count = await clickMutation(page.getByRole("button", { name: "Save count draft" }), "/inventory/counts");
    await openTask(page, "/inventory/count-history");
    const countRow = page.locator("article.count-row").filter({ hasText: `Backroom ${run}` });
    await expect(countRow).toContainText("expected 10000, variance -1000");
    await clickMutation(countRow.getByRole("button", { name: "Apply snapshot" }), `/inventory/counts/${count.id}/apply`);
    const countedBalance = (await get("/inventory")).items.find((balance: BalanceItem) => balance.location_id === backroom.id && balance.product_id === product.id);
    expect(countedBalance.on_hand_milli).toBe(9000);

    await openTask(page, "/replenishments/new");
    await page.getByLabel("Source location").selectOption(backroom.id);
    await page.getByLabel("Destination location").selectOption(shelf.id);
    await page.getByRole("combobox", { name: "Product", exact: true }).selectOption(product.id);
    await page.getByLabel("Quantity (thousandths)", { exact: true }).fill("2000");
    const replenishment = await clickMutation(page.getByRole("button", { name: "Create replenishment" }), "/replenishments");
    expect(replenishment.status).toBe("reserved");
    await openTask(page, "/replenishments/list");
    const confirmed = await clickMutation(page.getByRole("button", { name: "Confirm", exact: true }).first(), `/replenishments/${replenishment.id}/confirm`);
    expect(confirmed.status).toBe("confirmed");

    await openTask(page, "/purchase-orders/new");
    const createOrder = formFor("Create purchase order");
    await createOrder.getByRole("combobox", { name: "Supplier", exact: true }).selectOption(supplier.id);
    await createOrder.getByLabel("Receiving location").selectOption(backroom.id);
    await createOrder.getByLabel("Expected date").fill(dateAt(5));
    await createOrder.getByRole("combobox", { name: "Product", exact: true }).selectOption(product.id);
    await createOrder.getByLabel("Quantity (thousandths)", { exact: true }).fill("3000");
    const order = await clickMutation(createOrder.getByRole("button", { name: "Create purchase order" }), "/purchase-orders");
    expect(order.total_minor).toBe(300);
    for (const action of ["Submit", "Approve", "Release", "Receive"]) {
      if (action === "Approve") {
        await openTask(page, "/approvals/inbox");
        await page.getByRole("button", { name: `Review Supplier ${run}`, exact: true }).click();
        const approved = await clickMutation(page.getByRole("button", { name: "Record decision" }), `/purchase-orders/${order.id}/approve`);
        expect(approved.status).toBe("approved");
        await openTask(page, "/purchase-orders/list");
        await page.getByRole("button", { name: `Open document Supplier ${run}`, exact: true }).click();
        continue;
      }
      await openTask(page, action === "Receive" ? "/purchase-orders/receive" : "/purchase-orders/list");
      if (action !== "Receive") await page.getByRole("button", { name: `Open document Supplier ${run}`, exact: true }).click();
      const form = formFor(`${action} order`);
      if (action === "Receive") await form.getByLabel("Purchase order ID").selectOption(order.id);
      else await expect(form.getByLabel("Purchase order ID")).toHaveValue(order.id);
      if (action === "Receive") {
        await form.getByLabel("Received product", { exact: true }).selectOption(product.id);
        await form.getByLabel("Accepted quantity (thousandths)", { exact: true }).fill("3000");
      }
      const result = await clickMutation(form.getByRole("button", { name: `${action} order` }), `/purchase-orders/${order.id}/${action.toLowerCase()}`);
      if (action === "Receive") expect(result.status).toBe("completed");
    }

    await openTask(page, "/transfers/new");
    const createTransfer = formFor("Create transfer");
    await createTransfer.getByLabel("Source location").selectOption(backroom.id);
    await createTransfer.getByLabel("Destination location").selectOption(destination.id);
    await createTransfer.getByRole("combobox", { name: "Product", exact: true }).selectOption(product.id);
    await createTransfer.getByLabel("Quantity (thousandths)", { exact: true }).fill("1500");
    await createTransfer.getByLabel("Save as draft").check();
    const transfer = await clickMutation(createTransfer.getByRole("button", { name: "Save transfer draft" }), "/transfers");
    expect(transfer.status).toBe("draft");
    await openTask(page, "/transfers/list");
    await page.getByRole("button", { name: "Open document", exact: true }).click();
    const submitTransfer = formFor("Submit transfer");
    await expect(submitTransfer.getByLabel("Transfer ID")).toHaveValue(transfer.id);
    const submittedTransfer = await clickMutation(submitTransfer.getByRole("button", { name: "Submit transfer" }), `/transfers/${transfer.id}/submit`);
    expect(submittedTransfer.status).toBe("pending_approval");
    const pendingBalances = await get("/inventory");
    expect(pendingBalances.items.find((balance: BalanceItem) => balance.location_id === backroom.id && balance.product_id === product.id).reserved_milli).toBe(0);
    await page.getByRole("link", { name: "Open the approval inbox" }).click();
    await page.locator("main").getByRole("button", { name: "Transfers", exact: true }).click();
    await page.getByRole("button", { name: `Review transfer ${transfer.id}` }).click();
    const transferReview = page.getByRole("region", { name: "Transfer review" });
    await transferReview.getByLabel("Decision reason").fill("Reviewed source availability and destination demand");
    const approvedTransfer = await clickMutation(transferReview.getByRole("button", { name: "Record decision" }), `/transfers/${transfer.id}/approve`);
    expect(approvedTransfer.status).toBe("approved");
    await expect(page.getByRole("status").filter({ hasText: "Transfer decision recorded." })).toBeVisible();
    await openTask(page, "/transfers/dispatch");
    const dispatchTransfer = formFor("Dispatch approved transfer");
    await dispatchTransfer.getByLabel("Approved transfer").selectOption(transfer.id);
    expect((await clickMutation(dispatchTransfer.getByRole("button", { name: "Dispatch transfer" }), `/transfers/${transfer.id}/dispatch`)).status).toBe("in_transit");
    await openTask(page, "/transfers/receive");
    const receiveTransfer = formFor("Receive transfer");
    await receiveTransfer.getByLabel("Transfer ID").selectOption(transfer.id);
    await receiveTransfer.getByLabel("Received product", { exact: true }).selectOption(product.id);
    await receiveTransfer.getByLabel("Accepted quantity (thousandths)", { exact: true }).fill("1500");
    expect((await clickMutation(receiveTransfer.getByRole("button", { name: "Receive transfer" }), `/transfers/${transfer.id}/receive`)).status).toBe("completed");

    const salesRows = Array.from({ length: 70 }, (_, index) => ({ source_id: `${run}-${index}`, branch_id: branch.id, product_id: product.id, date: dateAt(index - 70), quantity_milli: 300 }));
    const imported = await post("/sales/import", { source: "E2E-HISTORICAL", rows: salesRows });
    expect(imported.inserted).toBe(70);
    await openTask(page, "/intelligence/forecasts");
    const forecastForm = formFor("Request forecast");
    await forecastForm.getByRole("combobox", { name: "Branch", exact: true }).selectOption(branch.id);
    await forecastForm.getByRole("combobox", { name: "Product", exact: true }).selectOption(product.id);
    const forecast = await clickMutation(forecastForm.getByRole("button", { name: "Request forecast" }), "/forecasts");
    expect(forecast.result.points).toHaveLength(7);
    await openTask(page, "/intelligence/risks");
    const filter = formFor("Risk and recommendation filter");
    await filter.getByRole("combobox", { name: "Branch", exact: true }).selectOption(branch.id);
    await filter.getByRole("combobox", { name: "Product", exact: true }).selectOption(product.id);
    const risksResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/risks");
    await filter.getByRole("button", { name: "Load intelligence" }).click();
    expect((await checked(await risksResponse)).items).toHaveLength(1);
    await openTask(page, "/intelligence/simulations");
    const simulationForm = formFor("Run simulation");
    await simulationForm.getByRole("combobox", { name: "Branch", exact: true }).selectOption(branch.id);
    await simulationForm.getByRole("combobox", { name: "Product", exact: true }).selectOption(product.id);
    await simulationForm.getByLabel("Hypothetical transfer (thousandths)").fill("0");
    await simulationForm.getByLabel("Hypothetical purchase (thousandths)").fill("1000");
    await simulationForm.getByLabel("Arrival day").fill("3");
    const simulation = await clickMutation(simulationForm.getByRole("button", { name: "Run simulation" }), "/simulations");
    expect(simulation.result.hypothetical).toBe(true);
    expect(simulation.result.constraints_validated).toBe(false);
    await expect(page.getByRole("heading", { name: "Scenario comparison" })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath("e2e-intelligence.png"), fullPage: true });

    const balances = (await get("/inventory")).items as BalanceItem[];
    const expectedBalances = new Map([[backroom.id, 8500], [shelf.id, 2000], [destination.id, 1500]]);
    const movements = (await get("/inventory/movements?limit=100")).items as Array<{ location_id: string; product_id: string; quantity_milli: number }>;
    for (const [locationID, expected] of expectedBalances) {
      const balance = balances.find((item) => item.location_id === locationID && item.product_id === product.id);
      expect(balance?.on_hand_milli).toBe(expected);
      expect(balance?.reserved_milli).toBe(0);
      const ledgerTotal = movements.filter((item) => item.location_id === locationID && item.product_id === product.id).reduce((total, item) => total + item.quantity_milli, 0);
      expect(ledgerTotal).toBe(expected);
    }
    await page.goto("/inventory/balances");
    await expect(page.getByRole("combobox", { name: "Organization", exact: true })).toHaveValue(organizationID!);
    await expect(page.getByRole("heading", { name: "Inventory balances", exact: true, level: 1 })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("e2e-inventory.png"), fullPage: true });
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("e2e-dashboard.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(page.getByRole("button", { name: "Intelligence", exact: true })).toBeVisible();
    await openTask(page, "/intelligence/forecasts");
    await expect(page.getByRole("heading", { name: "Demand forecasts", exact: true, level: 1 })).toBeVisible();
    await expect(page.locator("aside")).not.toHaveClass(/open/);
    await expect(formFor("Request forecast").getByRole("combobox", { name: "Product", exact: true })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath("e2e-intelligence-mobile.png"), fullPage: true, animations: "disabled" });
    const expired = await page.request.post("/auth/logout", { headers: { Origin: "http://127.0.0.1:4175" } });
    expect(expired.status()).toBe(204);
    await page.reload();
    await expect(page.getByRole("link", { name: /sign in securely/i })).toBeVisible();
    await page.getByRole("link", { name: /sign in securely/i }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByLabel("Organization", { exact: true })).toHaveValue("");
    await page.getByLabel("Organization", { exact: true }).selectOption(organizationID!);
    const logout = page.waitForResponse((response) => new URL(response.url()).pathname === "/auth/logout" && response.request().method() === "POST");
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    expect((await logout).status()).toBe(204);
    await expect(page.getByRole("link", { name: /sign in securely/i })).toBeVisible();
  });
});
