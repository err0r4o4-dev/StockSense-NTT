import { openTask } from "./navigation";
import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse } from "@playwright/test";

const branch = "00000000-0000-4000-8000-000000000002";
const product = "00000000-0000-4000-8000-000000000003";

test.describe("CSV quantity units presentation only (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures do not verify persistence or live authorization.");
  for (const locale of ["en", "th"] as const) for (const width of [1280, 390]) {
    test(`reviews product and legacy quantities in ${locale} at ${width}px`, async ({ page }, testInfo) => {
      const organization = "00000000-0000-4000-8000-000000000001";
      const job = "00000000-0000-4000-8000-000000000004";
      const copy = locale === "th" ? {
        branch: "สาขาสำหรับนำเข้า", source: "ป้ายชื่อแหล่งนำเข้า", file: "ไฟล์ CSV ยอดขาย", unit: "หน่วยจำนวนในไฟล์",
        review: "ตรวจทานแถวยอดขาย", table: "แถวยอดขายที่ตรวจทานแล้ว", quantity: "จำนวน (หน่วยสินค้า)", submit: "นำเข้าแถวที่ตรวจทานแล้ว", retry: "ลองคำขอนำเข้าเดิมอีกครั้ง",
      } : {
        branch: "Import branch", source: "Import source label", file: "Sales CSV file", unit: "Quantity values in file",
        review: "Review sales rows", table: "Reviewed sales rows", quantity: "Quantity (product units)", submit: "Import reviewed rows", retry: "Retry original import",
      };
      const requests: { body: unknown; key: string }[] = [];
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(({ id, language }) => {
        sessionStorage.setItem("stocksense.organizationId", id);
        localStorage.setItem("stocksense.locale", language);
      }, { id: organization, language: locale });
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/sales/import")) {
          requests.push({ body: route.request().postDataJSON(), key: route.request().headers()["idempotency-key"] });
          await route.fulfill(requests.length === 1 ? { status: 503, json: { error: { code: "unavailable", message: "Unconfirmed presentation request" } } } : { json: { id: job, inserted: 1, duplicates: 0 } });
          return;
        }
        let body: unknown = { items: [] };
        if (path.endsWith("/me")) body = { subject: "presentation-only", memberships: [{ organization_id: organization, name: "Presentation fixture", role: "inventory_operator", branch_ids: [] }] };
        if (path.endsWith("/organizations")) body = { items: [{ id: organization, name: "Presentation fixture", role: "inventory_operator" }] };
        if (path.endsWith("/branches")) body = { items: [{ id: branch, name: "Central" }] };
        await route.fulfill({ json: body });
      });
      await page.goto("/sales/new");
      await page.getByLabel(copy.branch, { exact: true }).selectOption(branch);
      await page.getByLabel(copy.source, { exact: true }).fill("Quantity units fixture");
      const upload = async (header: string, quantity: string) => {
        await page.getByLabel(copy.file, { exact: true }).setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(`source_id,product_id,date,${header}\n00001,${product},2026-01-01,${quantity}`) });
      };
      await upload("quantity", "1.001");
      await expect(page.getByLabel(copy.unit, { exact: true })).toHaveValue("product");
      await expect(page.locator(".quantity-entry-help")).toHaveCount(0);
      await page.getByRole("button", { name: copy.review, exact: true }).click();
      const table = page.getByRole("table", { name: copy.table, exact: true });
      await expect(table.getByRole("columnheader", { name: copy.quantity, exact: true })).toBeVisible();
      await expect(table.getByRole("cell", { name: "1.001", exact: true })).toBeVisible();
      await page.getByLabel(copy.unit, { exact: true }).selectOption("milli");
      await expect(page.getByRole("button", { name: copy.submit, exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: copy.review, exact: true }).click();
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(page.getByRole("button", { name: copy.submit, exact: true })).toHaveCount(0);
      await upload("quantity_milli", "1250");
      await expect(page.getByLabel(copy.unit, { exact: true })).toHaveValue("milli");
      await page.getByRole("button", { name: copy.review, exact: true }).click();
      await expect(table.getByRole("cell", { name: "1.25", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`quantity-units-${locale}-${width}.png`), fullPage: true });
      expect(requests).toHaveLength(0);
      await page.getByRole("button", { name: copy.submit, exact: true }).click();
      await expect(page.getByRole("button", { name: copy.retry, exact: true })).toBeEnabled();
      await expect(page.getByLabel(copy.unit, { exact: true })).toBeDisabled();
      await page.getByRole("button", { name: copy.retry, exact: true }).click();
      await expect(page.getByRole("button", { name: copy.retry, exact: true })).toHaveCount(0);
      expect(requests).toHaveLength(2);
      expect(requests[0].key).toMatch(/^[0-9a-f-]{36}$/i);
      expect(requests[1]).toEqual(requests[0]);
      expect(requests[0].body).toEqual({ source: "Quantity units fixture", rows: [{ source_id: "00001", branch_id: branch, product_id: product, date: "2026-01-01", quantity_milli: 1250 }] });
      expect(errors).toEqual([]);
    });
  }
});

test.describe("CSV import presentation only (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation-only stubs do not verify backend or database acceptance.");

  for (const { width, kind } of [{ width: 1280, kind: "uuid" }, { width: 390, kind: "uuid" }, { width: 1280, kind: "sku" }, { width: 390, kind: "barcode" }]) {
    test(`reviews and confirms exact ${kind} sales rows at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      const organization = "00000000-0000-4000-8000-000000000001";
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      let submitted = 0;
      let historyDenied = false;
      const savedJob = "00000000-0000-4000-8000-000000000004";
      const reference = kind === "sku" ? "SKU-00001" : kind === "barcode" ? "0000123" : product;
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/imports") && historyDenied) { await route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "Presentation-only branch restriction" } } }); return; }
        let body: unknown = { items: [] };
        if (path.endsWith("/me")) body = { subject: "presentation-only", memberships: [{ organization_id: organization, name: "Presentation fixture", role: "inventory_operator", branch_ids: [] }] };
        if (path.endsWith("/organizations")) body = { items: [{ id: organization, name: "Presentation fixture", role: "inventory_operator" }] };
        if (path.endsWith("/branches")) body = { items: [{ id: branch, name: "Central" }] };
        if (path.endsWith("/products")) body = { items: [{ id: product, organization_id: organization, sku: reference }] };
        if (path.endsWith("/product-barcodes")) body = { items: [{ product_id: product, organization_id: organization, barcode: reference }] };
        if (path.endsWith("/imports")) body = { items: submitted ? [{ id: savedJob, organization_id: organization, source: "January export", row_count: 1, submitted_count: 1, duplicate_count: 0, status: "committed", actor: "presentation-only", created_at: "2026-10-20T15:00:00Z", completed_at: "2026-10-20T15:00:01Z" }] : [] };
        if (path.endsWith("/sales/import")) {
          expect(route.request().headers()["x-organization-id"]).toBe(organization);
          expect(route.request().postDataJSON()).toEqual({ source: "January export", rows: [{ source_id: "00001-ข้าว", product_id: product, branch_id: branch, date: "2026-01-01", quantity_milli: 0 }] });
          submitted++;
          body = { id: savedJob, inserted: 1, duplicates: 0 };
        }
        await route.fulfill({ json: body });
      });
      await page.goto("/sales/new");
      await page.getByLabel("Import branch", { exact: true }).selectOption(branch);
      await page.getByLabel("Product reference type", { exact: true }).selectOption(kind);
      await page.getByLabel("Import source label").fill("January export");
      await page.getByLabel("Sales CSV file").setInputFiles({ name: "broken.csv", mimeType: "text/csv", buffer: Buffer.concat([Buffer.from("receipt,item,day,sold\n000"), Buffer.from([0xff]), Buffer.from(`,${reference},2026-01-01,0`)]) });
      await expect(page.getByRole("alert")).toContainText("valid UTF-8");
      await expect(page.getByRole("button", { name: "Review sales rows" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Import reviewed rows" })).toHaveCount(0);
      expect(submitted).toBe(0);
      await page.getByLabel("Sales CSV file").setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(`\uFEFFreceipt,item,day,sold\r\n00001-ข้าว,${reference},2026-01-01,0\r\n`) });
      const productColumn = kind === "sku" ? "Product SKU column" : kind === "barcode" ? "Product barcode column" : "Product UUID column";
      for (const [label, value] of [["Source row ID column", "0"], [productColumn, "1"], ["Sale date column", "2"], ["Quantity column", "3"]]) await page.getByLabel(label).selectOption(value);
      await page.getByLabel("Import source label").fill("");
      await page.getByRole("button", { name: "Review sales rows" }).click();
      const errorHeading = page.getByRole("heading", { name: "Resolve data quality issues before importing" });
      await expect(errorHeading).toBeFocused();
      await expect(errorHeading).toBeInViewport();
      expect(submitted).toBe(0);
      await page.getByLabel("Import source label").fill("January export");
      await page.getByRole("button", { name: "Review sales rows" }).click();
      const reviewHeading = page.getByRole("heading", { name: "Confirm 1 reviewed rows" });
      await expect(reviewHeading).toBeFocused();
      await expect(reviewHeading).toBeInViewport();
      await expect(page.getByRole("table", { name: "Reviewed sales rows" })).toContainText("00001-ข้าว");
      await expect(page.getByRole("table", { name: "Reviewed sales rows" })).toContainText(product);
      if (kind !== "uuid") await expect(page.getByRole("table", { name: "Reviewed sales rows" })).toContainText(reference);
      expect(submitted).toBe(0);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: testInfo.outputPath(`sales-review-${kind}-${width}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.getByRole("button", { name: "Import reviewed rows" }).click();
      await expect(page.getByRole("status").filter({ hasText: "1 inserted, 0 duplicates" })).toBeVisible();
      await openTask(page, "/sales/history");
      await expect(page.getByRole("table", { name: "Saved sales import history" })).toContainText(savedJob);
      await expect(page.getByRole("table", { name: "Saved sales import history" })).toContainText("January export");
      if (width === 390) {
        const scrollArea = page.getByRole("region", { name: "Scroll saved import history", exact: true });
        await scrollArea.focus();
        await scrollArea.press("ArrowRight");
        await expect.poll(() => scrollArea.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: testInfo.outputPath(`sales-history-${kind}-${width}.png`), fullPage: true });
      historyDenied = true;
      await page.getByRole("button", { name: "Refresh import history" }).click();
      await expect(page.getByRole("alert")).toContainText("not permitted");
      await expect(page.getByRole("table", { name: "Saved sales import history" })).toHaveCount(0);
      expect(submitted).toBe(1);
    });
  }
});

test.describe("CSV submission recovery presentation only (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation-only stubs do not verify backend or database acceptance.");

  for (const width of [1280, 390]) {
    test(`reconciles an uncertain import with its original key at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const organization = "00000000-0000-4000-8000-000000000001";
      const job = "00000000-0000-4000-8000-000000000004";
      await page.addInitScript((id) => sessionStorage.setItem("stocksense.organizationId", id), organization);
      const requests: { key: string; body: string | null }[] = [];
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/sales/import")) {
          requests.push({ key: route.request().headers()["idempotency-key"], body: route.request().postData() });
          if (requests.length === 1) await route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "Outcome unavailable" } } });
          else await route.fulfill({ json: { id: job, inserted: 1, duplicates: 0 } });
          return;
        }
        let body: unknown = { items: [] };
        if (path.endsWith("/me")) body = { subject: "presentation-only", memberships: [{ organization_id: organization, name: "Presentation fixture", role: "inventory_operator", branch_ids: [] }] };
        if (path.endsWith("/organizations")) body = { items: [{ id: organization, name: "Presentation fixture", role: "inventory_operator" }] };
        if (path.endsWith("/branches")) body = { items: [{ id: branch, name: "Central" }] };
        await route.fulfill({ json: body });
      });
      await page.goto("/sales/new");
      await page.getByLabel("Import branch", { exact: true }).selectOption(branch);
      await page.getByLabel("Import source label").fill("Recover original export");
      await page.getByLabel("Sales CSV file").setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(`source_id,product_id,date,quantity_milli\n00001,${product},2026-01-01,0`) });
      await page.getByRole("button", { name: "Review sales rows" }).click();
      await page.getByRole("button", { name: "Import reviewed rows" }).evaluate((button) => { button.click(); button.click(); });
      await expect(page.getByRole("button", { name: "Retry original import" })).toBeEnabled();
      expect(requests).toHaveLength(1);
      await expect(page.getByLabel("Import source label")).toBeDisabled();
      await expect(page.getByLabel("Sales CSV file")).toBeDisabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.getByRole("button", { name: "Retry original import" }).click();
      await expect(page.getByRole("status").filter({ hasText: "1 inserted, 0 duplicates" })).toBeVisible();
      expect(requests).toHaveLength(2);
      expect(requests[0].key).toMatch(/^[0-9a-f-]{36}$/i);
      expect(requests[1]).toEqual(requests[0]);
      await expect(page.getByRole("button", { name: "Retry original import" })).toHaveCount(0);
    });
  }
});

test.describe("real authenticated CSV sales reconciliation", () => {
  test.skip(process.env.REAL_E2E !== "1", "Requires approved signed-session Go fixture and migrated PostgreSQL; never substituted by presentation stubs.");

  test("persists reviewed batches, reconciles duplicates and rejects conflicting observations without changing stock", async ({ page }) => {
    test.setTimeout(90_000);
    const checked = async (response: APIResponse, status = 200) => {
      expect(response.status(), await response.text()).toBe(status);
      return response.json();
    };
    await page.goto("/");
    await page.getByRole("link", { name: /sign in securely/i }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const origin = new URL(page.url()).origin;
    const organization = await checked(await page.request.post("/api/v1/organizations", { headers: { Origin: origin, "Idempotency-Key": randomUUID() }, data: { name: `CSV ${randomUUID()}`, currency: "THB" } }), 201);
    const headers = { Origin: origin, "X-Organization-ID": organization.id };
    const post = async (path: string, data: unknown) => checked(await page.request.post(`/api/v1${path}`, { headers: { ...headers, "Idempotency-Key": randomUUID() }, data }));
    const savedBranch = await post("/branches", { name: "CSV branch", code: "CSV" });
    const savedProduct = await post("/products", { sku: "CSV-APPLE", name: "CSV apples", unit: "each", safety_stock_milli: 0 });
    const savedBarcode = "0000123456000";
    await post("/product-barcodes", { product_id: savedProduct.id, barcode: savedBarcode });
    const location = await post("/locations", { branch_id: savedBranch.id, name: "CSV backroom", kind: "backroom" });
    await post("/inventory/adjustments", { location_id: location.id, product_id: savedProduct.id, quantity_milli: 10000, reason: "CSV acceptance opening" });
    const get = async (path: string) => checked(await page.request.get(`/api/v1${path}`, { headers }));
    const balances = await get("/inventory");
    const movements = await get("/inventory/movements");
    await page.reload();
    await page.getByLabel("Organization", { exact: true }).selectOption(organization.id);
    await page.goto("/sales/new");
    await page.getByLabel("Import branch", { exact: true }).selectOption(savedBranch.id);
    await page.getByLabel("Import source label").fill("Real CSV acceptance");
    const date = new Date().toISOString().slice(0, 10);
    const selectCSV = async (quantity: string, kind = "uuid") => {
      await page.getByLabel("Product reference type", { exact: true }).selectOption(kind);
      const reference = kind === "sku" ? savedProduct.sku : kind === "barcode" ? savedBarcode : savedProduct.id;
      const header = kind === "uuid" ? "product_id" : kind;
      await page.getByLabel("Sales CSV file").setInputFiles({ name: "real-sales.csv", mimeType: "text/csv", buffer: Buffer.from(`source_id,${header},date,quantity_milli\n00001,${reference},${date},${quantity}\n00002,${reference},${date},0`) });
      await page.getByRole("button", { name: "Review sales rows" }).click();
      await expect(page.getByRole("table", { name: "Reviewed sales rows" })).toBeVisible();
      await expect(page.getByRole("table", { name: "Reviewed sales rows" })).toContainText(savedProduct.id);
      if (kind !== "uuid") await expect(page.getByRole("table", { name: "Reviewed sales rows" })).toContainText(reference);
    };
    await selectCSV("1000");
    const firstResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/sales/import" && response.request().method() === "POST");
    await page.getByRole("button", { name: "Import reviewed rows" }).click();
    const firstImport = await checked(await firstResponse);
    expect(firstImport).toMatchObject({ inserted: 2, duplicates: 0 });
    await openTask(page, "/sales/history");
    await expect(page.getByRole("table", { name: "Saved sales import history" })).toContainText(firstImport.id);
    await openTask(page, "/sales/new");
    await page.getByLabel("Import branch", { exact: true }).selectOption(savedBranch.id);
    await page.getByLabel("Import source label").fill("Real CSV acceptance");
    await selectCSV("1000");
    await page.getByRole("button", { name: "Review sales rows" }).click();
    await page.getByRole("button", { name: "Import reviewed rows" }).click();
    await expect(page.getByRole("status")).toContainText("0 inserted, 2 duplicates");
    await selectCSV("2000");
    const conflict = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/sales/import" && response.request().method() === "POST");
    await page.getByRole("button", { name: "Import reviewed rows" }).click();
    await checked(await conflict, 409);
    await expect(page.getByRole("alert")).toContainText("different data");
    for (const kind of ["sku", "barcode"]) {
      await selectCSV("1000", kind);
      const replay = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/sales/import" && response.request().method() === "POST");
      await page.getByRole("button", { name: "Import reviewed rows" }).click();
      expect(await checked(await replay)).toMatchObject({ inserted: 0, duplicates: 2 });
      await expect(page.getByRole("status")).toContainText("0 inserted, 2 duplicates");
    }
    expect(await get("/inventory")).toEqual(balances);
    expect(await get("/inventory/movements")).toEqual(movements);
    expect(await post("/sales/import", { source: "Persistence check", rows: [
      { source_id: "00001", product_id: savedProduct.id, branch_id: savedBranch.id, date, quantity_milli: 1000 },
      { source_id: "00002", product_id: savedProduct.id, branch_id: savedBranch.id, date, quantity_milli: 0 },
    ] })).toMatchObject({ inserted: 0, duplicates: 2 });
  });
});
