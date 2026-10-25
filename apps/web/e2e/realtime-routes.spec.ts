import { expect, test, type Page } from "@playwright/test";
import { navigation } from "../src/navigation";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const org = id(1), branch = id(2), location = id(3), product = id(4), supplier = id(5), record = id(8);
const timestamp = "2026-10-25T00:00:00Z";
const routes = navigation.flatMap((area) => area.tasks.length ? area.tasks.map((task) => task.path) : [area.path]);
const refreshName = /^(Refresh|Reload)\b|รีเฟร[ชซ]/i;
test.describe.configure({ mode: "parallel" });

// Local intercepted fixtures: no signed-session, database or deployed acceptance claim.
async function fixture(page: Page, locale: string) {
  const state = { revision: "a", label: "Live original", reads: new Map<string, number>(), writes: [] as string[] };
  await page.addInitScript(({ org, locale }) => {
    sessionStorage.setItem("stocksense.organizationId", org);
    localStorage.setItem("stocksense.locale", locale);
  }, { org, locale });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(), url = new URL(request.url());
    const endpoint = url.pathname.replace(/^\/api\/v1/, "");
    if (request.method() !== "GET") {
      state.writes.push(endpoint);
      await route.fulfill({ status: 422, json: { error: { code: "fixture_write", message: "Unexpected write" } } }); return;
    }
    if (endpoint === "/realtime") {
      const sample = { revision: state.revision.repeat(64), scope: "b".repeat(64) };
      await route.fulfill({ contentType: "text/event-stream", body: `event: revision\ndata: ${JSON.stringify(sample)}\n\n` }); return;
    }
    state.reads.set(endpoint, (state.reads.get(endpoint) ?? 0) + 1);
    const member = { id: org, organization_id: org, name: state.label, role: "organization_admin", branch_ids: [] };
    const saved = { organization_id: org, created_at: timestamp, lifecycle_version: 1, archived_at: null };
    const savedProduct = { ...saved, id: product, name: state.label, sku: "LIVE-1", unit: "each", safety_stock_milli: 0, category_id: null };
    const savedSupplier = { ...saved, id: supplier, name: state.label, lead_time_days: 1 };
    let body: unknown = { items: [], next_offset: null };
    const collection = (item: unknown) => ({ items: [item], next_offset: null });
    if (endpoint === "/me") body = { subject: "live-route-fixture", memberships: [member] };
    else if (endpoint === "/organizations") body = collection(member);
    else if (endpoint === "/dashboard") body = { product_count: state.revision === "a" ? 11 : 22, sales_series: [] };
    else if (endpoint === "/products") body = collection(savedProduct);
    else if (endpoint === `/products/${product}`) body = savedProduct;
    else if (endpoint === "/suppliers") body = collection(savedSupplier);
    else if (endpoint === `/suppliers/${supplier}`) body = savedSupplier;
    else if (endpoint === "/product-categories") body = collection({ ...saved, id: id(6), name: state.label });
    else if (endpoint === "/product-barcodes") body = collection({ id: id(10), organization_id: org, product_id: product, barcode: state.revision === "a" ? "001111" : "002222" });
    else if (endpoint === "/product-units") body = collection({ id: id(11), organization_id: org, product_id: product, name: state.label, conversion_milli: 1000 });
    else if (endpoint === "/branches") body = collection({ ...saved, id: branch, name: state.label, code: "LIVE" });
    else if (endpoint === "/locations") body = collection({ ...saved, id: location, branch_id: branch, branch_name: state.label, name: state.label, kind: "backroom" });
    else if (endpoint === `/suppliers/${supplier}/products` || endpoint === "/supplier-products") body = collection({ id: product, organization_id: org, supplier_id: supplier, product_id: product, product_name: state.label, sku: "LIVE-1", unit_cost_minor: 100, moq_milli: 1000, pack_milli: 1000 });
    else if (endpoint === "/inventory") body = collection({ organization_id: org, branch_id: branch, location_id: location, product_id: product, branch_name: state.label, location_name: state.label, product_name: state.label, sku: "LIVE-1", unit: "each", kind: "backroom", on_hand_milli: 1000, reserved_milli: 0, available_milli: 1000, updated_at: timestamp });
    else if (endpoint === "/inventory/movements") body = collection({ ...saved, id: record, location_id: location, product_id: product, quantity_milli: 1000, actor: "fixture", reason: state.label, reference_id: null, sku: "LIVE-1", product_name: state.label, location_name: state.label });
    else if (endpoint === "/inventory/counts") body = collection({ ...saved, id: record, location_id: location, location_name: state.label, actor: "fixture", reason: state.label, status: "draft", applied_at: null, observed_at: null, source: null, snapshot_id: null, items: [{ organization_id: org, stock_count_id: record, product_id: product, sku: "LIVE-1", product_name: state.label, counted_milli: 1000, expected_on_hand_milli: 1000, expected_reserved_milli: 0, variance_milli: 0, balance_updated_at: timestamp }] });
    else if (endpoint === "/imports") body = collection({ ...saved, id: record, source: state.label, row_count: 1, submitted_count: 1, duplicate_count: 0, status: "committed", actor: "fixture", completed_at: timestamp });
    else if (endpoint === "/receipts") body = collection({ ...saved, id: record, document_id: id(9), document_type: url.searchParams.get("document_type") ?? "purchase", actor: state.label, items: [{ product_id: product, accepted_milli: 1000, rejected_milli: 0 }] });
    else if (endpoint === "/purchase-orders") body = collection({ ...saved, id: record, supplier_id: supplier, supplier_name: state.label, location_id: location, location_name: state.label, status: url.searchParams.get("status") ?? "draft", version: 1, total_minor: 100, currency: "THB", expected_date: "2026-10-26", approval_steps: [], approval_step_index: 0, approval_expires_at: null, items: [{ product_id: product, quantity_milli: 1000, received_milli: 0, unit_cost_minor: 100 }] });
    else if (endpoint === "/transfers") body = collection({ ...saved, id: record, source_location_id: location, destination_location_id: id(7), source_name: state.label, destination_name: "Destination", status: url.searchParams.get("status") ?? "draft", version: 1, approval_step_index: 0, approval_steps: [], approval_expires_at: null, items: [{ product_id: product, quantity_milli: 1000, received_milli: 0 }] });
    else if (endpoint === "/approvals") body = collection({ ...saved, id: record, purchase_order_id: id(9), actor: "fixture", decision: "approve", document_version: 1, step_index: 0, reason: state.label });
    else if (endpoint === "/approval-policies") body = collection({ ...saved, id: record, name: state.label, version: 1, active: true, min_amount_minor: 0, branch_id: null, category_id: null, risk_level: null, expires_after_hours: 24, require_distinct_approvers: false, approver_role: "branch_manager", allow_self_approval: false, steps: [{ approver_role: "branch_manager", allow_self_approval: false }] });
    else if (endpoint === "/replenishments") body = collection({ ...saved, id: record, status: "reserved", source_name: state.label, destination_name: "Destination", items: [] });
    else if (endpoint === "/forecasts") body = collection({ ...saved, id: record, branch_id: branch, product_id: product, result: { model: state.label, model_version: "1", metrics: {} } });
    else if (endpoint === "/risks") body = collection({ forecast_id: record, product_name: state.label, severity: "warning", on_hand_milli: 1000, reserved_milli: 0, projection: { first_stockout_day: null, shortage_milli: 0 }, reason: state.label });
    else if (endpoint === "/recommendations") body = collection({ product_id: product, plans: [{ name: state.label, rank: 1, source_name: state.label, transfer_milli: 0, purchase_milli: 1000, cost_minor: 100, lead_time_days: 1, timing_feasible: true, reason: state.label }] });
    else if (endpoint === "/audit") body = collection({ ...saved, id: record, actor: "fixture", action: state.label, resource_id: product });
    await route.fulfill({ json: body });
  });
  return state;
}

for (const locale of ["en", "th"]) for (const width of [1440, 390]) {
  for (const path of routes) test(`all routes live ${locale} ${width} ${path}`, async ({ page }) => {
    const state = await fixture(page, locale);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    await expect(page.locator('.live-data-status[data-state="live"]')).toBeVisible();
    await expect(page.locator("main h1")).toHaveCount(1);
    if (["/catalog/products", "/catalog/suppliers"].includes(path)) {
      await page.locator('main button[aria-pressed="false"]').filter({ hasText: locale === "en" ? "View details" : "ดูรายละเอียด" }).click();
      await expect(page.locator(".selected-record")).toBeVisible();
      const edit = page.getByRole("button", { name: locale === "en" ? (path.endsWith("products") ? "Edit product details" : "Edit supplier details") : (path.endsWith("products") ? "แก้ไขรายละเอียดสินค้า" : "แก้ไขรายละเอียดซัพพลายเออร์"), exact: true });
      await edit.click();
      await expect(page.locator("dialog[open]")).toHaveCount(1);
      await expect(page.getByRole("button", { name: refreshName })).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
    if (path === "/sales/new") await page.getByRole("combobox", { name: locale === "en" ? "Product reference type" : "ประเภทข้อมูลอ้างอิงสินค้า", exact: true }).selectOption("sku");
    if (path === "/intelligence/risks") {
      await page.locator('select[name="branch_id"]').selectOption(branch);
      await page.locator('select[name="product_id"]').selectOption(product);
      await page.locator('form[data-navigation-safe] button[type="submit"], form[data-navigation-safe] button:not([type])').click();
    }
    if (path === "/catalog/supplier-terms") await page.locator('select[name="supplier_id"]').selectOption(supplier);
    // Open every available action dialog without sending a mutation. Direct create
    // routes already open their dialog, and retain updates until it is closed.
    if (!await page.locator("dialog[open]").count()) {
      const triggers = page.locator('main button.task-create-trigger[aria-haspopup="dialog"]');
      const count = await triggers.count();
      for (let index = 0; index < count; index++) {
        const trigger = triggers.nth(index);
        if (!await trigger.isVisible() || !await trigger.isEnabled()) continue;
        await trigger.click();
        await expect(page.locator("dialog[open]")).toHaveCount(1);
        await expect(page.getByRole("button", { name: refreshName })).toHaveCount(0);
        await expect(page.locator('dialog[open] [role="alert"]')).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(page.locator("dialog[open]")).toHaveCount(0);
      }
    }
    await expect(page.getByRole("button", { name: refreshName })).toHaveCount(0);
    await expect(page.locator('main [role="alert"]')).toHaveCount(0);
    const before = new Map(state.reads);
    state.label = "Live changed"; state.revision = "c";
    if (await page.locator("dialog[open]").count()) {
      await expect(page.locator(".live-data-status")).toContainText(locale === "en" ? "New data available" : "มีข้อมูลใหม่");
      // Closing a direct create route returns to its list; data must catch up there.
      await page.keyboard.press("Escape");
    }
    const endpoints = path === "/settings" ? ["/me"]
      : path === "/sales/new" ? ["/imports"]
      : ["/purchase-orders/new", "/transfers/new", "/replenishments/new"].includes(path) ? [`/${path.split("/")[1]}`]
        : [...before.keys()].filter((endpoint) => !["/me", "/organizations"].includes(endpoint));
    expect(endpoints.length, path).toBeGreaterThan(0);
    for (const endpoint of endpoints) {
      await expect.poll(() => state.reads.get(endpoint) ?? 0, { message: `${path} must revalidate ${endpoint}` }).toBeGreaterThan(before.get(endpoint)!);
    }
    if (path === "/dashboard") await expect(page.locator(".metric strong")).toHaveText("22");
    else await expect(page.locator("main").getByText(/Live changed/).first()).toBeAttached();
    await expect(page.locator('main [role="alert"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: refreshName })).toHaveCount(0);
    if (["/purchase-orders/new", "/transfers/new", "/replenishments/new", "/sales/new"].includes(path)) {
      if (path === "/sales/new") {
        await page.getByRole("button", { name: locale === "en" ? "Import sales data" : "นำเข้าข้อมูล", exact: true }).click();
        await page.locator('select').filter({ has: page.locator('option[value="sku"]') }).selectOption("sku");
      } else await page.locator(`main a[href="${path}"]`).click();
      await expect(page.locator("dialog[open]")).toHaveCount(1);
      for (const endpoint of [...before.keys()].filter((endpoint) => !["/me", "/organizations"].includes(endpoint))) {
        await expect.poll(() => state.reads.get(endpoint) ?? 0, { message: `${path} must load current ${endpoint} when reopened` }).toBeGreaterThan(before.get(endpoint)!);
      }
      await expect(page.getByRole("button", { name: refreshName })).toHaveCount(0);
    }
    expect(state.writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}
