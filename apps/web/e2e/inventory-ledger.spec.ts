import { openTask } from "./navigation";
import { expect, test } from "@playwright/test";

test.describe("inventory ledger presentation (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures do not verify branch authorization, immutable persistence or stock calculations.");
  for (const width of [1280, 390]) {
    test(`browses complete saved count lines and conceals denied history at ${width}px`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const location = "00000000-0000-4000-8000-000000000003";
      const identifier = (number: number) => `00000000-0000-4000-8000-${String(number + 10).padStart(12, "0")}`;
      const saved = (number: number) => ({
        id: identifier(number), organization_id: organization, location_id: location, location_name: `Saved count location ${number}`,
        actor: "saved-counter", reason: "Weekly physical reconciliation", status: "draft", source: null, snapshot_id: null,
        created_at: "2026-10-20T15:00:00Z", applied_at: null, observed_at: null,
        items: [1, 2].map((item) => ({ organization_id: organization, stock_count_id: identifier(number), product_id: identifier(item + 100), sku: `000${item}`, product_name: `Counted product ${item}`, counted_milli: item === 1 ? 0 : 1250, expected_on_hand_milli: 1500, expected_reserved_milli: 0, variance_milli: item === 1 ? -1500 : -250, balance_updated_at: "2026-10-20T14:00:00Z" })),
      });
      let denied = false;
      let writes = 0;
      const offsets: string[] = [];
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        if (route.request().method() !== "GET") { writes++; await route.abort(); return; }
        if (url.pathname === "/api/v1/me") await route.fulfill({ json: { subject: "presentation-count-viewer", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "viewer", branch_ids: [] }] } });
        else if (url.pathname === "/api/v1/organizations") await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "viewer" }] } });
        else if (url.pathname === "/api/v1/inventory/counts") {
          expect(route.request().headers()["x-organization-id"]).toBe(organization);
          expect(url.searchParams.get("limit")).toBe("21");
          const offset = url.searchParams.get("offset") ?? "";
          offsets.push(offset);
          await route.fulfill({ status: denied ? 403 : 200, json: denied ? { error: { message: "Private count diagnostic" } } : { items: offset === "20" ? [saved(21)] : Array.from({ length: 21 }, (_, index) => saved(index + 1)) } });
        } else await route.fulfill({ json: { items: [] } });
      });
      await page.goto("/inventory/count-history");
      const history = page.getByRole("region", { name: "Saved count history" });
      await expect(history.getByText("Saved count location 20", { exact: true })).toBeVisible();
      await expect(history.getByText("Saved count location 21", { exact: true })).toHaveCount(0);
      await expect(history.getByRole("button", { name: "Apply snapshot" })).toHaveCount(0);
      await history.getByRole("button", { name: "Older counts" }).click();
      await expect(history.getByText("Saved count location 21", { exact: true })).toBeVisible();
      const disclosure = history.getByText("Inspect 2 counted products");
      await disclosure.focus();
      await page.keyboard.press("Enter");
      const table = history.getByRole("table", { name: `Counted products for ${identifier(21)}` });
      await expect(table.getByRole("row")).toHaveCount(3);
      await expect(table.getByRole("cell", { name: /0002 · Counted product 2/ })).toBeVisible();
      await expect(table.getByRole("cell", { name: "-1,500", exact: true })).toBeVisible();
      await history.getByRole("region", { name: `Scroll counted products for ${identifier(21)}` }).focus();
      await page.keyboard.press("ArrowRight");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`inventory-count-history-${width}.png`), fullPage: true });
      denied = true;
      await history.getByRole("button", { name: "Refresh latest counts" }).click();
      await expect(history.getByRole("alert")).toContainText("Saved counts are not permitted");
      await expect(history.getByText("Saved count location 21", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Private count diagnostic")).toHaveCount(0);
      expect(offsets).toEqual(["0", "20", "0"]);
      expect(writes).toBe(0);
    });

    test(`preserves signed quantities and hides denied provenance at ${width}px`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const location = "00000000-0000-4000-8000-000000000003";
      const product = "00000000-0000-4000-8000-000000000004";
      const reference = "00000000-0000-4000-8000-000000000005";
      const saved = (number: number) => ({ id: `00000000-0000-4000-8000-${String(number + 10).padStart(12, "0")}`, organization_id: organization, location_id: location, product_id: product, sku: "00001", product_name: "Presentation rice", location_name: "Presentation backroom", quantity_milli: number === 1 ? -1250 : 1500, reason: `Saved reason ${number}`, actor: "presentation-ledger-actor", reference_id: number === 1 ? null : reference, created_at: "2026-10-20T15:00:00Z" });
      let denied = false;
      let latest = false;
      let writes = 0;
      const offsets: string[] = [];
      const balanceOffsets: string[] = [];
      const balance = (number: number) => ({ organization_id: organization, location_id: location, product_id: `00000000-0000-4000-8000-${String(number + 100).padStart(12, "0")}`, branch_id: "00000000-0000-4000-8000-000000000006", sku: "00001", product_name: `Presentation balance ${number}`, location_name: "Presentation backroom", kind: "backroom", on_hand_milli: 123456, reserved_milli: 1250, available_milli: 122206, updated_at: "2026-10-20T15:00:00Z" });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        if (route.request().method() !== "GET") { writes++; await route.abort(); return; }
        if (url.pathname === "/api/v1/me") await route.fulfill({ json: { subject: "presentation-viewer", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "viewer", branch_ids: [] }] } });
        else if (url.pathname === "/api/v1/organizations") await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "viewer" }] } });
        else if (url.pathname === "/api/v1/inventory/movements") {
          expect(route.request().headers()["x-organization-id"]).toBe(organization);
          expect(url.searchParams.get("limit")).toBe("21");
          const offset = url.searchParams.get("offset") ?? "";
          offsets.push(offset);
          await route.fulfill({ status: denied ? 403 : 200, json: denied ? { error: { message: "Private ledger diagnostic" } } : { items: offset === "20" ? [saved(21)] : latest ? [saved(1), saved(2)] : Array.from({ length: 21 }, (_, index) => saved(index + 1)) } });
        } else if (url.pathname === "/api/v1/inventory") {
          expect(route.request().headers()["x-organization-id"]).toBe(organization);
          expect(url.searchParams.get("limit")).toBe("21");
          const offset = url.searchParams.get("offset") ?? "";
          balanceOffsets.push(offset);
          await route.fulfill({ status: denied ? 403 : 200, json: denied ? { error: { message: "Private balance diagnostic" } } : { items: offset === "20" ? [balance(21)] : latest ? [balance(1)] : Array.from({ length: 21 }, (_, index) => balance(index + 1)) } });
        } else await route.fulfill({ json: { items: [] } });
      });
      await page.goto("/inventory/balances");
      const ledger = page.getByRole("region", { name: "Inventory movement history" });
      const table = ledger.getByRole("table", { name: "Saved inventory movements" });
      const balances = page.getByRole("region", { name: "Inventory balance snapshot" });
      await expect(page.getByRole("region", { name: "Inventory adjustment" }).getByRole("button", { name: "Record inventory adjustment" })).toHaveCount(0);
      const balanceTable = balances.getByRole("table", { name: "Saved inventory balances" });
      await expect(balanceTable.getByRole("row")).toHaveCount(21);
      await expect(balanceTable.getByRole("cell", { name: "123,456", exact: true }).first()).toBeVisible();
      await expect(balanceTable.getByRole("cell", { name: "1,250", exact: true }).first()).toBeVisible();
      await expect(balanceTable.getByRole("cell", { name: "122,206", exact: true }).first()).toBeVisible();
      await balances.getByRole("button", { name: "Older balances" }).click();
      await expect(balanceTable.getByRole("cell", { name: /Presentation balance 21/ })).toBeVisible();
      await openTask(page, "/inventory/movements");
      await expect(table.getByRole("cell", { name: "-1,250", exact: true })).toBeVisible();
      await expect(table.getByRole("cell", { name: "Saved reason 21", exact: true })).toHaveCount(0);
      await ledger.getByRole("button", { name: "Older movements" }).click();
      await expect(table.getByRole("cell", { name: "Saved reason 21", exact: true })).toBeVisible();
      await expect(table.getByRole("cell", { name: "1,500", exact: true })).toBeVisible();
      denied = true;
      await openTask(page, "/inventory/balances");
      await balances.getByRole("button", { name: "Refresh latest balances" }).click();
      await expect(balances.getByRole("alert")).toContainText("not permitted");
      await expect(balanceTable).toHaveCount(0);
      await expect(balances).not.toContainText("Private balance diagnostic");
      await expect(balances).not.toContainText("Presentation balance 21");
      await openTask(page, "/inventory/movements");
      await ledger.getByRole("button", { name: "Refresh latest movements" }).click();
      await expect(ledger.getByRole("alert")).toContainText("not permitted");
      await expect(table).toHaveCount(0);
      await expect(ledger).not.toContainText("presentation-ledger-actor");
      await expect(ledger.getByRole("alert")).not.toContainText("Private ledger diagnostic");
      denied = false;
      latest = true;
      await openTask(page, "/inventory/balances");
      await balances.getByRole("button", { name: "Refresh latest balances" }).click();
      await expect(balanceTable.getByRole("cell", { name: "122,206", exact: true })).toBeVisible();
      await openTask(page, "/inventory/movements");
      await ledger.getByRole("button", { name: "Refresh latest movements" }).click();
      await expect(table.getByRole("cell", { name: "-1,250", exact: true })).toBeVisible();
      await expect(table.getByRole("cell", { name: "No saved reference", exact: true })).toBeVisible();
      await expect(table.getByRole("cell", { name: reference, exact: true })).toBeVisible();
      if (width === 390) {
        await openTask(page, "/inventory/balances");
        const balanceRegion = balances.getByRole("region", { name: "Scroll saved inventory balances" });
        await balanceRegion.focus();
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => balanceRegion.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
        await openTask(page, "/inventory/movements");
        const region = ledger.getByRole("region", { name: "Scroll saved inventory movements" });
        await region.focus();
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`inventory-ledger-${width}.png`), fullPage: true });
      expect(offsets).toContain("20");
      expect(balanceOffsets).toContain("20");
      expect(balanceOffsets.at(-1)).toBe("0");
      expect(offsets.at(-1)).toBe("0");
      expect(writes).toBe(0);
    });
  }

  test("preserves exact absolute-count text and reconciles zero using one key", async ({ page }, testInfo) => {
    const organization = "00000000-0000-4000-8000-000000000001";
    const location = "00000000-0000-4000-8000-000000000003";
    const product = "00000000-0000-4000-8000-000000000004";
    const requests: unknown[] = [];
    const keys: string[] = [];
    await page.setViewportSize({ width: 390, height: 900 });
    await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
    await page.route("**/api/v1/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "POST") {
        expect(url.pathname).toBe("/api/v1/inventory/counts");
        expect(request.headers()["x-organization-id"]).toBe(organization);
        expect(request.headers()["idempotency-key"]).toMatch(/^[a-f0-9-]{36}$/);
        requests.push(request.postDataJSON());
        keys.push(request.headers()["idempotency-key"]);
        if (requests.length === 1) {
          await route.fulfill({ status: 503, json: { error: { message: "Private count write diagnostic" } } });
          return;
        }
        const id = "00000000-0000-4000-8000-000000000005";
        await route.fulfill({ json: { id, status: "draft", organization_id: organization, location_id: location, actor: "saved-counter", reason: "Presentation physical count", source: null, snapshot_id: null, observed_at: null, applied_at: null, created_at: "2026-10-20T15:00:00Z", items: [{ organization_id: organization, stock_count_id: id, product_id: product, counted_milli: 0, expected_on_hand_milli: 1000, expected_reserved_milli: 0, variance_milli: -1000, balance_updated_at: "2026-10-20T14:00:00Z" }] } });
      } else if (url.pathname === "/api/v1/me") await route.fulfill({ json: { subject: "presentation-count-operator", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "inventory_operator", branch_ids: [] }] } });
      else if (url.pathname === "/api/v1/organizations") await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "inventory_operator" }] } });
      else if (url.pathname === "/api/v1/locations") await route.fulfill({ json: { items: [{ id: location, name: "Saved backroom" }] } });
      else if (url.pathname === "/api/v1/products") await route.fulfill({ json: { items: [{ id: product, name: "Saved rice" }] } });
      else await route.fulfill({ json: { items: [] } });
    });
    await page.goto("/inventory/counts");
    const panel = page.getByRole("region", { name: "Stock count reconciliation" });
    await panel.getByLabel("Count location").selectOption(location);
    await panel.getByLabel("Counted product").selectOption(product);
    await panel.getByLabel("Reconciliation reason").fill("Presentation physical count");
    const quantity = panel.getByLabel("Counted quantity (thousandths)");
    for (const raw of ["999999999999.99999", "0".repeat(32) + "1", ""]) {
      await quantity.fill(raw);
      await panel.getByRole("button", { name: "Save count draft" }).click();
      await expect(panel.getByText("Enter a whole number of thousandths from 0 to 1000000000000.")).toBeVisible();
      await expect(quantity).toHaveValue(raw);
      expect(requests).toHaveLength(0);
    }
    await quantity.fill("0");
    await panel.getByRole("button", { name: "Save count draft" }).click();
    await expect(panel.getByRole("alert")).toContainText("count outcome is unconfirmed");
    await expect(panel.getByRole("alert")).not.toContainText("Private count write diagnostic");
    await expect(quantity).toBeDisabled();
    await panel.getByRole("button", { name: "Retry same count operation" }).click();
    await expect(panel.getByText("Count operation accepted by the server. Saved history and inventory are refreshing.")).toBeVisible();
    await expect(quantity).toHaveValue("");
    expect(requests).toEqual(Array.from({ length: 2 }, () => ({ location_id: location, reason: "Presentation physical count", items: [{ product_id: product, counted_milli: 0 }] })));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("inventory-count-exact-390.png"), fullPage: true });
  });

  test("reconciles an ambiguous operator adjustment using one logical key", async ({ page }, testInfo) => {
    const organization = "00000000-0000-4000-8000-000000000001";
    const location = "00000000-0000-4000-8000-000000000003";
    const product = "00000000-0000-4000-8000-000000000004";
    const saved = { organization_id: organization, location_id: location, product_id: product, on_hand_milli: 1250, reserved_milli: 0, updated_at: "2026-10-20T15:00:00Z" };
    const requests: Array<{ key: string; body: string }> = [];
    await page.setViewportSize({ width: 390, height: 900 });
    await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
    await page.route("**/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "POST") {
        expect(url.pathname).toBe("/api/v1/inventory/adjustments");
        expect(route.request().headers()["x-organization-id"]).toBe(organization);
        requests.push({ key: route.request().headers()["idempotency-key"], body: route.request().postData() ?? "" });
        await route.fulfill({ status: requests.length === 1 ? 503 : 200, json: requests.length === 1 ? { error: { code: "unavailable", message: "Private transport diagnostic" } } : saved });
      } else if (url.pathname === "/api/v1/me") await route.fulfill({ json: { subject: "presentation-operator", memberships: [{ id: organization, organization_id: organization, name: "Presentation organization", role: "inventory_operator", branch_ids: [] }] } });
      else if (url.pathname === "/api/v1/organizations") await route.fulfill({ json: { items: [{ id: organization, name: "Presentation organization", role: "inventory_operator" }] } });
      else if (url.pathname === "/api/v1/locations") await route.fulfill({ json: { items: [{ id: location, name: "Saved backroom" }] } });
      else if (url.pathname === "/api/v1/products") await route.fulfill({ json: { items: [{ id: product, name: "Saved rice" }] } });
      else await route.fulfill({ json: { items: [] } });
    });
    await page.goto("/inventory/adjustments");
    const form = page.getByRole("region", { name: "Inventory adjustment" });
    await form.getByLabel("Location").selectOption(location);
    await form.getByLabel("Product").selectOption(product);
    await form.getByLabel("Signed quantity (thousandths)").fill("1250");
    await form.getByLabel("Reason", { exact: true }).fill("Presentation correction");
    await form.getByRole("button", { name: "Record inventory adjustment" }).click();
    await expect(form.getByRole("alert")).toContainText("outcome is unconfirmed");
    await expect(form.getByRole("alert")).not.toContainText("Private transport diagnostic");
    await expect(form.getByLabel("Reason", { exact: true })).toBeDisabled();
    await form.getByRole("button", { name: "Retry same adjustment" }).click();
    await expect(form.getByRole("status")).toContainText("Adjustment accepted by the server");
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual(requests[1]);
    expect(requests[0].key).toMatch(/^[a-f0-9-]{36}$/);
    expect(JSON.parse(requests[0].body)).toEqual({ location_id: location, product_id: product, quantity_milli: 1250, reason: "Presentation correction" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("inventory-adjustment-reconciled-390.png"), fullPage: true });
  });
});
