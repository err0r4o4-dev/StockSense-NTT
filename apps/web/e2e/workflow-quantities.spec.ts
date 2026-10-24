import { openTask, openCreation } from "./navigation";
import { expect, test } from "@playwright/test";

test.describe("workflow quantity presentation (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Fixtures verify raw input only, not authorization, stock persistence or receiving acceptance.");
  for (const width of [1280, 390]) {
    test(`pages approved transfers and reconciles identical dispatch at ${width}px`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const saved = { id: "10000000-0000-4000-8000-000000000001", organization_id: organization, source_location_id: "20000000-0000-4000-8000-000000000001", destination_location_id: "20000000-0000-4000-8000-000000000002", source_name: "Saved source warehouse", destination_name: "Saved destination shop", status: "approved", created_at: "2026-10-20T15:00:00Z" };
      const writes: Array<{ body: string; key: string | undefined }> = [];
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        if (route.request().method() === "POST") {
          expect(url.pathname).toBe(`/api/v1/transfers/${saved.id}/dispatch`);
          writes.push({ body: route.request().postData()!, key: route.request().headers()["idempotency-key"] });
          await route.fulfill({ status: writes.length === 1 ? 503 : 409, json: { error: { code: "conflict", message: "Intercepted dispatch only; no stock persisted." } } });
        } else if (url.pathname.endsWith("/me")) await route.fulfill({ json: { subject: "presentation-dispatch-operator", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "inventory_operator", branch_ids: [] }] } });
        else if (url.pathname.endsWith("/organizations")) await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "inventory_operator" }] } });
        else if (url.pathname.endsWith("/transfers") && url.searchParams.get("status") === "approved") {
          expect(url.searchParams.get("limit")).toBe("20");
          expect(route.request().headers()["x-organization-id"]).toBe(organization);
          await route.fulfill({ json: url.searchParams.get("offset") === "20" ? { items: [], next_offset: null } : { items: Array.from({ length: 20 }, (_, index) => ({ ...saved, id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}` })), next_offset: 20 } });
        } else await route.fulfill({ json: { items: [], next_offset: null } });
      });
      await page.goto("/transfers/dispatch");
      const dispatch = page.locator("form").filter({ has: page.getByRole("heading", { name: "Dispatch approved transfer", exact: true }) });
      await expect(dispatch.getByLabel("Approved transfer", { exact: true })).toBeEnabled();
      await expect(dispatch.getByRole("option", { name: new RegExp(saved.id) })).toContainText("Saved source warehouse");
      await dispatch.getByLabel("Approved transfer", { exact: true }).selectOption(saved.id);
      await dispatch.getByRole("button", { name: "Older approved transfers", exact: true }).click();
      await expect(dispatch.getByText("No approved transfers on this page.", { exact: true })).toBeVisible();
      await expect(dispatch.getByLabel("Approved transfer", { exact: true })).toHaveValue("");
      await dispatch.getByRole("button", { name: "Newer approved transfers", exact: true }).click();
      await dispatch.getByLabel("Approved transfer", { exact: true }).selectOption(saved.id);
      await dispatch.getByRole("button", { name: "Dispatch transfer", exact: true }).click();
      await expect(dispatch.getByRole("alert")).toContainText("dispatch outcome is unconfirmed");
      await expect(dispatch.getByLabel("Approved transfer", { exact: true })).toBeDisabled();
      await expect(dispatch.getByRole("button", { name: "Older approved transfers", exact: true })).toBeDisabled();
      await dispatch.getByRole("button", { name: "Retry same dispatch", exact: true }).focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => writes.length).toBe(2);
      expect(writes[0]).toEqual(writes[1]);
      expect(writes[0].body).toBe("{}");
      expect(writes[0].key).toBeTruthy();
      await expect(dispatch.getByRole("alert")).toContainText("dispatch outcome is unconfirmed");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`transfer-dispatch-${width}.png`), fullPage: true });
    });
    test(`reconciles the identical receiving attempt after ambiguous responses at ${width}px`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const documentId = "10000000-0000-4000-8000-000000000001";
      const productId = "20000000-0000-4000-8000-000000000001";
      const writes: Array<{ path: string; body: string; key: string | undefined }> = [];
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() === "POST") {
          writes.push({ path, body: route.request().postData()!, key: route.request().headers()["idempotency-key"] });
          await route.fulfill({ status: writes.filter((item) => item.path === path).length === 1 ? 503 : 409, json: { error: { code: "conflict", message: "Presentation-only ambiguous/rejected result; no receiving persistence." } } });
        } else if (path.endsWith("/me")) await route.fulfill({ json: { subject: "presentation-receiving-operator", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "inventory_operator", branch_ids: [] }] } });
        else if (path.endsWith("/organizations")) await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "inventory_operator" }] } });
        else await route.fulfill({ json: { items: /\/(purchase-orders|transfers)$/.test(path) ? [{ id: documentId, organization_id: organization, status: path.endsWith("/transfers") ? "in_transit" : "released", supplier_name: "Saved supplier", location_name: "Saved location", items: [{ product_id: productId, quantity_milli: 5000, received_milli: 0 }] }] : [], next_offset: null } });
      });
      for (const flow of [{ path: "purchase-orders", heading: "Receive order", idLabel: "Purchase order ID" }, { path: "transfers", heading: "Receive transfer", idLabel: "Transfer ID" }]) {
        await page.goto(`/${flow.path}/receive`);
        const receive = page.locator("form").filter({ has: page.getByRole("heading", { name: flow.heading, exact: true }) });
        await receive.getByLabel(flow.idLabel, { exact: true }).selectOption(documentId);
        await receive.getByLabel("Received product", { exact: true }).selectOption(productId);
        await receive.getByLabel("Accepted quantity (thousandths)", { exact: true }).fill("0001250");
        await receive.getByRole("button", { name: flow.heading, exact: true }).click();
        await expect(receive.getByRole("alert")).toContainText("outcome is unconfirmed");
        await expect(receive.getByLabel(flow.idLabel, { exact: true })).toBeDisabled();
        await expect(receive.getByLabel("Accepted quantity (thousandths)", { exact: true })).toHaveValue("0001250");
        const retry = receive.getByRole("button", { name: "Retry same receipt", exact: true });
        await retry.focus();
        await page.keyboard.press("Enter");
        await expect(receive.getByRole("alert")).toContainText("outcome is unconfirmed");
        await expect.poll(() => writes.filter((item) => item.path === `/api/v1/${flow.path}/${documentId}/receive`).length).toBe(2);
        const attempts = writes.filter((item) => item.path === `/api/v1/${flow.path}/${documentId}/receive`);
        expect(attempts[0].key).toBeTruthy();
        expect(attempts[0]).toEqual(attempts[1]);
        expect(JSON.parse(attempts[0].body).items[0].quantity_milli).toBe(1250);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      }
      await page.screenshot({ path: testInfo.outputPath(`receipt-recovery-${width}.png`), fullPage: true });
      expect(writes).toHaveLength(4);
    });
    test(`browses complete saved receipt lines and denial at ${width}px`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const receipt = { id: "20000000-0000-4000-8000-000000000001", organization_id: organization, document_id: "30000000-0000-4000-8000-000000000001", document_type: "purchase", actor: `presentation-receiver-${"long-subject-".repeat(12)}`, created_at: "2026-10-20T15:00:00Z", items: [{ product_id: "10000000-0000-4000-8000-000000000001", accepted_milli: 1250, rejected_milli: 500, rejection_reason: `Presentation-only damaged packaging ${"long reason ".repeat(30)}` }] };
      let denied = false;
      let writes = 0;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        if (route.request().method() !== "GET") { writes++; await route.fulfill({ status: 422, json: { error: { code: "validation_error", message: "No writes accepted in presentation verification." } } }); }
        else if (url.pathname.endsWith("/me")) await route.fulfill({ json: { subject: "presentation-receipt-viewer", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "organization_admin", branch_ids: [] }] } });
        else if (url.pathname.endsWith("/organizations")) await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "organization_admin" }] } });
        else if (url.pathname.endsWith("/receipts")) {
          expect(route.request().headers()["x-organization-id"]).toBe(organization);
          expect(url.searchParams.get("limit")).toBe("20");
          await route.fulfill(denied ? { status: 403, json: { error: { message: "Private diagnostic" } } }
            : url.searchParams.get("offset") === "20" ? { json: { items: [], next_offset: null } }
              : { json: { items: Array.from({ length: 20 }, (_, index) => ({ ...receipt, id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}` })), next_offset: 20 } });
        } else await route.fulfill({ json: { items: [], next_offset: null } });
      });
      await page.goto("/purchase-orders/receipts");
      const history = page.getByRole("region", { name: "Goods receipts history", exact: true });
      const summary = history.getByText(`Receipt ${receipt.id}`, { exact: true });
      await summary.focus();
      await page.keyboard.press("Enter");
      const table = history.getByRole("table", { name: `Saved lines for receipt ${receipt.id}` });
      await expect(table).toBeVisible();
      await expect(table.getByRole("cell", { name: "1,250", exact: true })).toBeVisible();
      await expect(table.getByText(receipt.items[0].product_id, { exact: true })).toBeVisible();
      await expect(history.locator("details[open]").getByText(receipt.actor, { exact: true })).toBeVisible();
      const scroller = history.getByRole("region", { name: `Scroll saved lines for receipt ${receipt.id}` });
      await scroller.focus();
      await expect(scroller).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`receipt-history-${width}.png`), fullPage: true });
      await history.getByRole("button", { name: "Older receipts" }).click();
      await expect(history.getByText("No saved receipts on this page.", { exact: true })).toBeVisible();
      await history.getByRole("button", { name: "Newer receipts" }).click();
      await expect(summary).toBeVisible();
      denied = true;
      await history.getByRole("button", { name: "Refresh latest receipts" }).click();
      await expect(history.getByRole("alert")).toContainText("not permitted for your current membership");
      await expect(summary).toHaveCount(0);
      await expect(history.getByText("Private diagnostic")).toHaveCount(0);
      denied = false;
      await history.getByRole("button", { name: "Retry receipts" }).click();
      await expect(summary).toBeVisible();
      expect(writes).toBe(0);
    });
    test(`retains catalog maintenance and term input at ${width}px`, async ({ page }) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const product = { organization_id: organization, created_at: "2026-10-20T15:00:00Z", id: "10000000-0000-4000-8000-000000000001", name: "Apples", sku: "APPLE", unit: "each", safety_stock_milli: 1000, category_id: null };
      const supplier = { organization_id: organization, created_at: "2026-10-20T15:00:00Z", id: "20000000-0000-4000-8000-000000000001", name: "Farm", lead_time_days: 2 };
      const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (["POST", "PATCH"].includes(route.request().method())) {
          writes.push({ path, body: route.request().postDataJSON() });
          await route.fulfill({ status: 422, json: { error: { code: "validation_error", message: "Presentation rejection; no catalog changes saved." } } });
        } else if (path.endsWith("/me")) await route.fulfill({ json: { subject: "presentation-maintenance-editor", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "organization_admin", branch_ids: [] }] } });
        else if (path.endsWith("/organizations")) await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "organization_admin" }] } });
        else if (path.endsWith(`/products/${product.id}`)) await route.fulfill({ json: product });
        else if (path.endsWith(`/suppliers/${supplier.id}`)) await route.fulfill({ json: supplier });
        else await route.fulfill({ json: { items: path.endsWith("/products") ? [product] : path.endsWith("/suppliers") ? [supplier] : [], next_offset: null } });
      });
      await page.goto("/catalog/products");
      await page.getByLabel("Product", { exact: true }).selectOption(product.id);
      await page.getByRole("button", { name: "Edit product details", exact: true }).click();
      const safety = page.getByLabel("Product safety stock (thousandths)", { exact: true });
      for (const value of ["1e", "000000000000000000000000000000001"]) {
        await safety.fill(value);
        await page.getByRole("button", { name: "Save product details", exact: true }).click();
        await expect(safety).toHaveAttribute("aria-invalid", "true");
        await expect(safety).toHaveValue(value);
        expect(writes).toHaveLength(0);
      }
      await safety.fill("0002500");
      await page.getByRole("button", { name: "Save product details", exact: true }).click();
      await expect(page.getByText("Check the entered values and saved references before trying again.", { exact: true })).toBeVisible();
      expect(writes[0]).toEqual({ path: `/api/v1/products/${product.id}`, body: { sku: "APPLE", name: "Apples", safety_stock_milli: 2500, expected_sku: "APPLE", expected_name: "Apples", expected_safety_stock_milli: 1000 } });
      await page.getByRole("button", { name: "Discard product detail edits", exact: true }).click();
      await openTask(page, "/catalog/supplier-terms");
      const catalog = page.getByRole("region", { name: "Supplier catalog terms", exact: true });
      await catalog.getByLabel("Catalog supplier", { exact: true }).selectOption(supplier.id);
      await page.getByRole("button", { name: "Edit supplier details", exact: true }).click();
      const lead = page.getByLabel("Supplier lead time (days)", { exact: true });
      for (const value of ["1e", "000000000000000000000000000000001"]) {
        await lead.fill(value);
        await page.getByRole("button", { name: "Save supplier details", exact: true }).click();
        await expect(lead).toHaveAttribute("aria-invalid", "true");
        await expect(lead).toHaveValue(value);
        expect(writes).toHaveLength(1);
      }
      await lead.fill("000365");
      await page.getByRole("button", { name: "Save supplier details", exact: true }).click();
      await expect(catalog.getByText("Check the entered values and saved references before trying again.", { exact: true })).toBeVisible();
      expect(writes[1]).toEqual({ path: `/api/v1/suppliers/${supplier.id}`, body: { name: "Farm", lead_time_days: 365, expected_name: "Farm", expected_lead_time_days: 2 } });
      await page.getByRole("button", { name: "Discard supplier detail edits", exact: true }).click();
      await catalog.getByLabel("Catalog product", { exact: true }).selectOption(product.id);
      const terms = ["Unit cost (minor units)", "Minimum order (thousandths)", "Pack multiple (thousandths)"];
      for (const label of terms) await catalog.getByLabel(label, { exact: true }).fill("1");
      for (const label of terms) {
        const input = catalog.getByLabel(label, { exact: true });
        await input.fill("000000000000000000000000000000001");
        await page.getByRole("button", { name: "Save supplier terms", exact: true }).click();
        await expect(input).toHaveAttribute("aria-invalid", "true");
        await expect(input).toHaveValue("000000000000000000000000000000001");
        expect(writes).toHaveLength(2);
        await input.fill("0001");
      }
      await page.getByRole("button", { name: "Save supplier terms", exact: true }).click();
      await expect(catalog.getByText("Check the entered values and saved references before trying again.", { exact: true })).toBeVisible();
      expect(writes[2]).toEqual({ path: "/api/v1/supplier-products", body: { supplier_id: supplier.id, product_id: product.id, unit_cost_minor: 1, moq_milli: 1, pack_milli: 1 } });
      expect(writes).toHaveLength(3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test(`preserves approval policy amount and expiry at ${width}px`, async ({ page }) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const writes: Array<Record<string, unknown>> = [];
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() === "POST") {
          writes.push(route.request().postDataJSON());
          await route.fulfill({ status: 422, json: { error: { code: "validation_error", message: "Presentation rejection; no policy saved." } } });
        } else if (path.endsWith("/me")) await route.fulfill({ json: { subject: "presentation-policy-editor", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "organization_admin", branch_ids: [] }] } });
        else if (path.endsWith("/organizations")) await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "organization_admin" }] } });
        else await route.fulfill({ json: { items: [], next_offset: null } });
      });
      await page.goto("/approvals/policies");
      await page.getByLabel("Policy name", { exact: true }).fill("Exact policy");
      const amount = page.getByLabel("Minimum amount (minor units)", { exact: true });
      const hours = page.getByLabel("Expires after (hours)", { exact: true });
      for (const [field, value, message] of [
        [amount, "8999999999999999.5", "Enter a whole number from 0 to 9000000000000000."],
        [amount, "", "Enter a whole number from 0 to 9000000000000000."],
        [hours, "719.99999999999999", "Enter a whole number from 1 to 720."],
        [hours, "1e2", "Enter a whole number from 1 to 720."],
      ] as const) {
        await amount.fill("0");
        await hours.fill("24");
        await field.fill(value);
        await page.getByRole("button", { name: "Create approval policy", exact: true }).click();
        await expect(field).toHaveAttribute("aria-invalid", "true");
        await expect(page.getByText(message, { exact: true })).toBeVisible();
        await expect(field).toHaveValue(value);
        expect(writes).toHaveLength(0);
      }
      await amount.fill("9000000000000000");
      await hours.fill("000720");
      await page.getByRole("button", { name: "Create approval policy", exact: true }).click();
      await expect(page.getByText("Check the entered values and saved references before trying again.", { exact: true })).toBeVisible();
      expect(writes).toEqual([{ name: "Exact policy", min_amount_minor: 9000000000000000, expires_after_hours: 720, branch_id: null, category_id: null, risk_level: null, require_distinct_approvers: true, steps: [{ approver_role: "branch_manager", allow_self_approval: false }] }]);
      await expect(page.getByText("Approval policy created.", { exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test(`preserves descriptive unit conversion text at ${width}px`, async ({ page }) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const product = { organization_id: organization, created_at: "2026-10-20T15:00:00Z", id: "10000000-0000-4000-8000-000000000001", name: "Apples", sku: "APPLE", unit: "each", safety_stock_milli: 0, category_id: null };
      const writes: Array<Record<string, unknown>> = [];
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() === "POST") {
          writes.push(route.request().postDataJSON());
          await route.fulfill({ status: 422, json: { error: { code: "validation_error", message: "Presentation rejection; no unit saved." } } });
        } else if (path.endsWith("/me")) await route.fulfill({ json: { subject: "presentation-unit-editor", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "organization_admin", branch_ids: [] }] } });
        else if (path.endsWith("/organizations")) await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "organization_admin" }] } });
        else if (path.endsWith(`/products/${product.id}`)) await route.fulfill({ json: product });
        else await route.fulfill({ json: { items: path.endsWith("/products") ? [product] : [] } });
      });
      await page.goto("/catalog/products");
      await page.getByLabel("Product", { exact: true }).selectOption(product.id);
      await page.getByLabel("Unit name", { exact: true }).fill("case");
      const conversion = page.getByLabel("Conversion (thousandths)", { exact: true });
      await expect(conversion).toHaveAttribute("inputmode", "numeric");
      for (const value of ["999999999999.99999", "1e3", "000000000000000000000000000000001", "0", ""]) {
        await conversion.fill(value);
        await page.getByRole("button", { name: "Add unit", exact: true }).click();
        await expect(conversion).toHaveAttribute("aria-invalid", "true");
        await expect(page.getByText("Enter an integer from 1 to 1000000000000.", { exact: true })).toBeVisible();
        await expect(conversion).toHaveValue(value);
        expect(writes).toHaveLength(0);
      }
      await conversion.fill("00012000");
      await page.getByRole("button", { name: "Add unit", exact: true }).click();
      await expect(page.getByText("Check the entered values and saved references before trying again.", { exact: true })).toBeVisible();
      expect(writes).toEqual([{ product_id: product.id, name: "case", conversion_milli: 12000 }]);
      await expect(conversion).toHaveValue("00012000");
      await expect(page.getByText("Saved. The server returned the persisted metadata.", { exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test(`preserves exact catalog and simulation text at ${width}px`, async ({ page }) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const reference = "00000000-0000-4000-8000-000000000002";
      const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() === "POST") {
          writes.push({ path, body: route.request().postDataJSON() });
          await route.fulfill({ status: 422, json: { error: { code: "validation_error", message: "Presentation rejection; no saved planning result." } } });
        } else if (path.endsWith("/me")) await route.fulfill({ json: { subject: "presentation-catalog-planner", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "organization_admin", branch_ids: [] }] } });
        else if (path.endsWith("/organizations")) await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "organization_admin" }] } });
        else await route.fulfill({ json: { items: /\/(branches|products|suppliers|locations)$/.test(path) ? [{ id: reference, name: "Saved reference", sku: "APPLE", unit: "each", safety_stock_milli: 0, lead_time_days: 0 }] : [] } });
      });
      await page.goto("/catalog/products");
      await openCreation(page);
      const product = page.locator("form").filter({ has: page.getByRole("heading", { name: "Create product" }) });
      await product.getByLabel("SKU", { exact: true }).fill("NEW");
      await product.getByLabel("Product name", { exact: true }).fill("New apples");
      await product.getByLabel("Unit", { exact: true }).fill("each");
      await product.getByLabel("Safety stock (thousandths)", { exact: true }).fill("999999999999.99999");
      await product.getByRole("button", { name: "Create product" }).click();
      await expect(product.getByRole("alert")).toContainText("whole number");
      expect(writes).toHaveLength(0);
      await product.getByLabel("Safety stock (thousandths)", { exact: true }).fill("0");
      await product.getByRole("button", { name: "Create product" }).click();
      await expect(product.getByRole("alert")).toContainText("server rejected this creation");
      expect(writes[0].body.safety_stock_milli).toBe(0);
      await openTask(page, "/catalog/suppliers", true);
      await openCreation(page);
      const supplier = page.locator("form").filter({ has: page.getByRole("heading", { name: "Create supplier" }) });
      await supplier.getByLabel("Supplier name", { exact: true }).fill("New supplier");
      await supplier.getByLabel("Lead time (days)", { exact: true }).fill("364.99999999999999999");
      await supplier.getByRole("button", { name: "Create supplier" }).click();
      await expect(supplier.getByRole("alert")).toContainText("whole number");
      expect(writes).toHaveLength(1);
      await supplier.getByLabel("Lead time (days)", { exact: true }).fill("365");
      await supplier.getByRole("button", { name: "Create supplier" }).click();
      await expect(supplier.getByRole("alert")).toContainText("server rejected this creation");
      expect(writes[1].body.lead_time_days).toBe(365);
      await openTask(page, "/intelligence/simulations", true);
      const simulation = page.locator("form").filter({ has: page.getByRole("heading", { name: "Run simulation" }) });
      await simulation.getByLabel("Branch", { exact: true }).selectOption(reference);
      await simulation.getByLabel("Product", { exact: true }).selectOption(reference);
      await simulation.getByLabel("Hypothetical transfer (thousandths)", { exact: true }).fill("0");
      await simulation.getByLabel("Hypothetical purchase (thousandths)", { exact: true }).fill("1000000000000");
      await simulation.getByLabel("Arrival day", { exact: true }).fill("88.99999999999999999");
      await simulation.getByRole("button", { name: "Run simulation" }).click();
      await expect(simulation.getByRole("alert")).toContainText("whole number");
      expect(writes).toHaveLength(2);
      await simulation.getByLabel("Arrival day", { exact: true }).fill("89");
      await simulation.getByRole("button", { name: "Run simulation" }).click();
      await expect(simulation.getByRole("alert")).toContainText("Check the entered values");
      expect(writes[2]).toEqual({ path: "/api/v1/simulations", body: { branch_id: reference, product_id: reference, transfer_milli: 0, purchase_milli: 1000000000000, arrival_day: 89 } });
      await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    });

    test(`preserves exact versioned revision input at ${width}px`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const reference = "00000000-0000-4000-8000-000000000002";
      const writes: Array<Record<string, unknown>> = [];
      const order = { id: reference, supplier_id: reference, supplier_name: "Saved supplier", location_id: reference, location_name: "Saved backroom", status: "draft", version: 4, expected_date: "2026-10-25", total_minor: 500, currency: "THB", items: [{ product_id: reference, quantity_milli: 2000, unit_cost_minor: 250 }] };
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() === "PATCH") {
          writes.push(route.request().postDataJSON());
          expect(route.request().headers()["x-organization-id"]).toBe(organization);
          await route.fulfill({ status: 409, json: { error: { code: "conflict", message: "Saved version changed. Reload orders." } } });
        } else if (route.request().method() !== "GET") { await route.abort(); }
        else if (path.endsWith("/me")) await route.fulfill({ json: { subject: "presentation-revision-operator", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "purchasing_manager", branch_ids: [] }] } });
        else if (path.endsWith("/organizations")) await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "purchasing_manager" }] } });
        else if (path.endsWith("/purchase-orders")) await route.fulfill({ json: { items: [order], next_offset: null } });
        else await route.fulfill({ json: { items: /\/(suppliers|locations)$/.test(path) ? [{ id: reference, name: "Saved reference" }] : [] } });
      });
      await page.goto("/purchase-orders/list");
      const revisions = page.getByRole("region", { name: "Purchase revisions" });
      await revisions.getByRole("button", { name: "Open document Saved supplier" }).click();
      const quantity = revisions.getByLabel("Quantity 1 (thousandths)", { exact: true });
      await expect(quantity).toHaveValue("2000");
      await quantity.fill("999999999999.99999");
      await revisions.getByRole("button", { name: "Save draft revision" }).click();
      await expect(revisions.getByRole("alert")).toContainText("whole number");
      expect(writes).toHaveLength(0);
      await quantity.fill("0001250");
      await revisions.getByRole("button", { name: "Save draft revision" }).click();
      await expect(revisions.getByRole("alert")).toContainText("This record has changed");
      expect(writes).toEqual([{ version: 4, supplier_id: reference, location_id: reference, expected_date: "2026-10-25", items: [{ product_id: reference, quantity_milli: 1250 }] }]);
      await expect(quantity).toHaveValue("0001250");
      await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
      await page.screenshot({ path: testInfo.outputPath(`revision-quantities-${width}.png`), fullPage: true });
    });

    test(`rejects rounded procurement and receipt text at ${width}px`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const reference = "00000000-0000-4000-8000-000000000002";
      const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() === "POST") {
          writes.push({ path, body: route.request().postDataJSON() });
          await route.fulfill({ status: 422, json: { error: { code: "validation_error", message: "Presentation rejection; no saved transaction." } } });
        } else if (path.endsWith("/me")) await route.fulfill({ json: { subject: "presentation-workflow-operator", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "inventory_operator", branch_ids: [] }] } });
        else if (path.endsWith("/organizations")) await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "inventory_operator" }] } });
        else await route.fulfill({ json: { items: path.endsWith("/purchase-orders") ? [{ id: reference, organization_id: organization, status: "released", supplier_name: "Saved supplier", location_name: "Saved location", items: [{ product_id: reference, quantity_milli: 1000000000000, received_milli: 0 }] }] : /\/(products|locations|suppliers)$/.test(path) ? [{ id: reference, name: "Saved reference" }] : [], next_offset: null } });
      });
      await page.goto("/purchase-orders/new");
      const create = page.locator("form").filter({ has: page.getByRole("heading", { name: "Create purchase order" }) });
      await create.getByLabel("Supplier", { exact: true }).selectOption(reference);
      await create.getByLabel("Receiving location", { exact: true }).selectOption(reference);
      await create.getByLabel("Product", { exact: true }).selectOption(reference);
      await create.getByLabel("Expected date", { exact: true }).fill("2026-10-25");
      const quantity = create.getByLabel("Quantity (thousandths)", { exact: true });
      await quantity.fill("999999999999.99999");
      await create.getByRole("button", { name: "Create purchase order" }).click();
      await expect(create.getByRole("alert")).toContainText("whole number");
      expect(writes).toHaveLength(0);
      await quantity.fill("000000000000000000000000000000001");
      await expect(quantity).toHaveValue("000000000000000000000000000000001");
      await create.getByRole("button", { name: "Create purchase order" }).click();
      await expect(quantity).toHaveAttribute("aria-invalid", "true");
      expect(writes).toHaveLength(0);
      await quantity.fill("0001250");
      await create.getByRole("button", { name: "Create purchase order" }).click();
      await expect(create.getByRole("alert")).toContainText("Check the entered values");
      expect(writes).toHaveLength(1);
      expect(writes[0].body.items).toEqual([{ product_id: reference, quantity_milli: 1250 }]);
      await openTask(page, "/purchase-orders/receive", true);
      const receive = page.locator("form").filter({ has: page.getByRole("heading", { name: "Receive order" }) });
      await receive.getByLabel("Purchase order ID", { exact: true }).selectOption(reference);
      await receive.getByLabel("Received product", { exact: true }).selectOption(reference);
      await receive.getByLabel("Accepted quantity (thousandths)", { exact: true }).fill("0");
      await receive.getByLabel("Damaged / rejected quantity (thousandths)", { exact: true }).fill("999999999999.99999");
      await receive.getByLabel("Damage / rejection reason", { exact: true }).fill("Damaged packaging");
      await receive.getByRole("button", { name: "Receive order" }).click();
      await expect(receive.getByRole("alert")).toContainText("whole number");
      expect(writes).toHaveLength(1);
      await receive.getByLabel("Damaged / rejected quantity (thousandths)", { exact: true }).fill("1000000000000");
      await receive.getByRole("button", { name: "Receive order" }).click();
      await expect(receive.getByRole("alert")).toContainText("server rejected this receipt");
      expect(writes).toHaveLength(2);
      expect(writes[1].body.items).toEqual([{ product_id: reference, quantity_milli: 0, rejected_milli: 1000000000000, rejection_reason: "Damaged packaging" }]);
      await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
      await page.screenshot({ path: testInfo.outputPath(`workflow-quantities-${width}.png`), fullPage: true });
    });
  }
});
