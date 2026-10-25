import { expect, test } from "@playwright/test";

test.describe("stock alert presentation (intercepted API)", () => {
  test.skip(process.env.REAL_E2E === "1", "Presentation fixtures; persistence, branch authorization and RLS are tested against PostgreSQL.");
  for (const width of [1280, 390]) {
    test(`notification, acknowledgment and scoped risk details at ${width}px`, async ({ page }, testInfo) => {
      const org = "00000000-0000-4000-8000-000000000001";
      const branch = "00000000-0000-4000-8000-000000000002";
      const product = "00000000-0000-4000-8000-000000000003";
      const id = "00000000-0000-4000-8000-000000000004";
      const snapshot = { branch_id: branch, branch_name: "Central", product_id: product, product_name: "Rice", sku: "RICE", on_hand_milli: 0, reserved_milli: 0, available_milli: 0, safety_stock_milli: 1000, severity: "critical", reason: "No stock is available after reservations.", assessment_basis: "current_stock", evaluated_at: "2026-10-25T00:00:00Z" };
      const summary = { critical_stock_count: 1, warning_stock_count: 0, healthy_stock_count: 0, unknown_stock_count: 0, low_stock_count: 1, stock_pair_count: 1 };
      let acknowledged = false;
      let evaluations = 0;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((organization) => { sessionStorage.setItem("stocksense.organizationId", organization); localStorage.setItem("stocksense.locale", "en"); }, org);
      await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url()); const path = url.pathname;
        const alerts = { items: [{ id, organization_id: org, branch_id: branch, product_id: product, severity: "critical", snapshot, created_at: snapshot.evaluated_at, resolved_at: null, resolution: null, acknowledged_at: acknowledged ? snapshot.evaluated_at : null }], unread_count: acknowledged ? 0 : 1, next_offset: null };
        if (path.endsWith("/me")) await route.fulfill({ json: { subject: "stock-alert-presentation", memberships: [{ organization_id: org, role: "viewer", branch_ids: [] }] } });
        else if (path.endsWith("/organizations")) await route.fulfill({ json: { items: [{ id: org, name: "Presentation organization", currency: "THB", role: "viewer" }] } });
        else if (path.endsWith("/realtime")) await route.fulfill({ status: 503, json: {} });
        else if (path.endsWith("/acknowledge")) { acknowledged = true; await route.fulfill({ json: { alert_id: id, branch_id: branch, acknowledged_at: snapshot.evaluated_at } }); }
        else if (path.endsWith("/stock-alerts/evaluate")) { evaluations++; await route.fulfill({ json: alerts }); }
        else if (path.endsWith("/stock-alerts")) await route.fulfill({ json: alerts });
        else if (path.endsWith("/stock-health")) { expect(url.searchParams.get("branch_id")).toBe(branch); expect(url.searchParams.get("product_id")).toBe(product); await route.fulfill({ json: { items: [snapshot], summary, next_offset: null } }); }
        else if (path.endsWith("/dashboard")) await route.fulfill({ json: { ...summary, product_count: 1, branch_count: 1, total_on_hand_milli: 0, open_purchase_orders: 0, movement_count: 1 } });
        else await route.fulfill({ json: { items: path.endsWith("/branches") ? [{ id: branch, name: "Central" }] : path.endsWith("/products") ? [{ id: product, name: "Rice" }] : [], next_offset: null } });
      });
      await page.goto("/");
      await expect(page.getByRole("article", { name: "Low-stock product-branch pairs" })).toContainText("1");
      const bell = page.getByRole("button", { name: "Notifications (1)" });
      await bell.click();
      const panel = page.getByRole("region", { name: "Stock notifications" });
      await expect(panel.getByText("Rice", { exact: true })).toBeVisible();
      await expect.poll(() => evaluations).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`stock-alerts-${width}.png`), fullPage: true });
      await panel.getByRole("button", { name: "Acknowledge", exact: true }).click();
      await expect(panel.getByText("Acknowledged", { exact: true })).toBeVisible();
      await panel.getByRole("link", { name: /Rice Critical/ }).click();
      await expect(page).toHaveURL(new RegExp(`branch_id=${branch}&product_id=${product}`));
      const risk = page.getByRole("row", { name: "Critical stock risk" });
      await expect(risk).toBeVisible();
      await expect(risk).toHaveCSS("--risk-rail", "#b42318");
      await risk.getByText("View details", { exact: true }).click();
      await expect(page.getByRole("dialog").getByText("No stock is available after reservations.")).toBeVisible();
      await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
      await page.getByRole("button", { name: "TH", exact: true }).click();
      await expect(page.getByRole("row", { name: "ความเสี่ยงสต็อกวิกฤต" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.getByRole("region", { name: "ความเสี่ยงสต็อก", exact: true }).evaluate((element) => { element.scrollLeft = 0; });
      await expect(page.getByRole("button", { name: "หน้าถัดไป", exact: true })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`stock-risk-th-${width}.png`), fullPage: true });
    });
  }
});
