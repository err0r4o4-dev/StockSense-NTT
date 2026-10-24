import { openTask } from "./navigation";
import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse, type Page } from "@playwright/test";

test.describe("real stock count permissions", () => {
  test.skip(process.env.REAL_E2E !== "1", "Requires opt-in signed identity-provider sessions and migrated PostgreSQL.");

  test("enforces role, branch and tenant changes without relying on browser controls", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const run = randomUUID();
    const origin = "http://127.0.0.1:4175";
    const checked = async (response: APIResponse, status = 200) => {
      expect(response.status(), await response.text()).toBe(status);
      return response.json();
    };
    const signIn = async (actorPage: Page, subject = "browser-e2e-user") => {
      await actorPage.goto(origin);
      if (subject !== "browser-e2e-user") {
        const login = await actorPage.request.get(`${origin}/auth/login`, { maxRedirects: 0 });
        expect(login.status()).toBe(302);
        const authorization = new URL(login.headers().location);
        expect(authorization.origin).toBe("http://127.0.0.1:9091");
        expect(authorization.pathname).toBe("/oauth2/authorize");
        authorization.searchParams.set("login_hint", subject);
        await actorPage.goto(authorization.toString());
      } else {
        await actorPage.getByRole("link", { name: /sign in securely/i }).click();
      }
      await expect(actorPage).toHaveURL(/\/dashboard$/);
      expect((await checked(await actorPage.request.get(`${origin}/api/v1/me`))).subject).toBe(subject);
    };
    await signIn(page);
    const organization = await checked(await page.request.post(`${origin}/api/v1/organizations`, {
      headers: { Origin: origin, "Idempotency-Key": randomUUID() }, data: { name: `Count authority ${run}`, currency: "THB" },
    }), 201);
    const headers = { Origin: origin, "X-Organization-ID": organization.id };
    const post = async (path: string, data: unknown) => checked(await page.request.post(`${origin}/api/v1${path}`, {
      headers: { ...headers, "Idempotency-Key": randomUUID() }, data,
    }));
    const get = async (path: string) => checked(await page.request.get(`${origin}/api/v1${path}`, { headers }));
    const allowed = await post("/branches", { name: "Allowed count branch", code: `A${run.slice(0, 8)}` });
    const forbidden = await post("/branches", { name: "Other count branch", code: `F${run.slice(0, 8)}` });
    const location = await post("/locations", { branch_id: allowed.id, name: "Allowed count backroom", kind: "backroom" });
    const hidden = await post("/locations", { branch_id: forbidden.id, name: "Hidden count backroom", kind: "backroom" });
    const product = await post("/products", { sku: `PERMISSION-${run}`, name: "Count permission item", unit: "each" });
    const countInput = (locationId: string) => ({ location_id: locationId, reason: "Count authority fixture", items: [{ product_id: product.id, counted_milli: 9500 }] });
    for (const locationId of [location.id, hidden.id]) await post("/inventory/adjustments", { location_id: locationId, product_id: product.id, quantity_milli: 10000, reason: "Count authority opening stock" });
    const visibleCount = await post("/inventory/counts", countInput(location.id));
    const hiddenCount = await post("/inventory/counts", countInput(hidden.id));
    const setRole = async (subject: string, role: string) => post("/memberships", { subject, role, branch_ids: [allowed.id] });
    await setRole("browser-e2e-viewer", "viewer");
    await setRole("browser-e2e-operator", "inventory_operator");
    const state = async () => ({ inventory: await get("/inventory"), movements: await get("/inventory/movements"), counts: await get("/inventory/counts"), audit: await get("/audit") });
    const denied = async (actorPage: Page, path: string, data: unknown) => checked(await actorPage.request.post(`${origin}/api/v1${path}`, { headers: { ...headers, "Idempotency-Key": randomUUID() }, data }), 403);
    const openCounts = async (actorPage: Page) => {
      await actorPage.getByLabel("Organization", { exact: true }).selectOption(organization.id);
      await openTask(actorPage, "/inventory/count-history");
      return actorPage.getByRole("region", { name: "Stock count reconciliation" });
    };

    const viewerContext = await browser.newContext();
    const operatorContext = await browser.newContext();
    try {
      const viewer = await viewerContext.newPage();
      await signIn(viewer, "browser-e2e-viewer");
      const viewerPanel = await openCounts(viewer);
      await expect(viewerPanel.getByText("Allowed count backroom", { exact: true })).toBeVisible();
      await expect(viewerPanel.getByText("Hidden count backroom", { exact: true })).toHaveCount(0);
      await expect(viewerPanel.getByText(/Stock permission is required/)).toBeVisible();
      await expect(viewerPanel.getByRole("button", { name: "Save count draft" })).toHaveCount(0);
      await expect(viewerPanel.getByRole("button", { name: "Apply snapshot" })).toHaveCount(0);
      const beforeDenials = await state();
      await denied(viewer, "/inventory/counts", countInput(location.id));
      await denied(viewer, `/inventory/counts/${visibleCount.id}/apply`, {});
      await denied(viewer, `/inventory/counts/${visibleCount.id}/cancel`, {});
      expect(await state()).toEqual(beforeDenials);

      const operator = await operatorContext.newPage();
      await signIn(operator, "browser-e2e-operator");
      const operatorPanel = await openCounts(operator);
      await expect(operatorPanel.getByRole("button", { name: "Apply snapshot" })).toBeEnabled();
      await expect(operatorPanel.getByText("Hidden count backroom", { exact: true })).toHaveCount(0);
      await denied(operator, "/inventory/counts", countInput(hidden.id));
      await denied(operator, `/inventory/counts/${hiddenCount.id}/apply`, {});
      await denied(operator, `/inventory/counts/${hiddenCount.id}/cancel`, {});
      expect(await state()).toEqual(beforeDenials);

      const appliedResponse = operator.waitForResponse((response) => new URL(response.url()).pathname === `/api/v1/inventory/counts/${visibleCount.id}/apply` && response.request().method() === "POST");
      await operatorPanel.getByRole("button", { name: "Apply snapshot" }).click();
      expect((await checked(await appliedResponse)).status).toBe("applied");
      await expect(operatorPanel.getByText("applied", { exact: true })).toBeVisible();
      await expect(operatorPanel.getByRole("button", { name: "Apply snapshot" })).toHaveCount(0);

      await openTask(operator, "/inventory/counts");
      await operatorPanel.getByLabel("Count location", { exact: true }).selectOption(location.id);
      await operatorPanel.getByLabel("Counted product", { exact: true }).selectOption(product.id);
      await operatorPanel.getByLabel("Counted quantity (thousandths)", { exact: true }).fill("9000");
      await operatorPanel.getByLabel("Reconciliation reason").fill("Operator recount before authority change");
      const createResponse = operator.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/inventory/counts" && response.request().method() === "POST");
      await operatorPanel.getByRole("button", { name: "Save count draft" }).click();
      const draft = await checked(await createResponse);
      await openTask(operator, "/inventory/count-history");
      await expect(operatorPanel.getByRole("button", { name: "Apply snapshot" })).toBeEnabled();
      await setRole("browser-e2e-operator", "viewer");
      const beforeRevokedAction = await state();
      const revokedResponse = operator.waitForResponse((response) => new URL(response.url()).pathname === `/api/v1/inventory/counts/${draft.id}/apply` && response.request().method() === "POST");
      await operatorPanel.getByRole("button", { name: "Apply snapshot" }).click();
      await checked(await revokedResponse, 403);
      await expect(operatorPanel.getByRole("alert")).toContainText("The count outcome is unconfirmed.");
      await expect(operatorPanel.getByText(/Stock permission is required/)).toBeVisible();
      await expect(operatorPanel.getByRole("button", { name: "Save count draft" })).toHaveCount(0);
      expect(await state()).toEqual(beforeRevokedAction);

      const otherOrganization = await checked(await page.request.post(`${origin}/api/v1/organizations`, {
        headers: { Origin: origin, "Idempotency-Key": randomUUID() }, data: { name: `Other count tenant ${run}`, currency: "THB" },
      }), 201);
      await checked(await page.request.post(`${origin}/api/v1/memberships`, {
        headers: { Origin: origin, "X-Organization-ID": otherOrganization.id, "Idempotency-Key": randomUUID() },
        data: { subject: "browser-e2e-operator", role: "inventory_operator", branch_ids: [] },
      }));
      await operator.goto("/inventory/counts");
      await operator.getByLabel("Organization", { exact: true }).selectOption(otherOrganization.id);
      await expect(operatorPanel.getByRole("button", { name: "Save count draft" })).toBeVisible();
      await expect(operatorPanel.getByLabel("Reconciliation reason")).toHaveValue("");
      await expect(operatorPanel.getByText("Allowed count backroom", { exact: true })).toHaveCount(0);
      await checked(await operator.request.post(`${origin}/api/v1/inventory/counts/${draft.id}/apply`, {
        headers: { Origin: origin, "X-Organization-ID": otherOrganization.id, "Idempotency-Key": randomUUID() }, data: {},
      }), 404);
      await operator.getByLabel("Organization", { exact: true }).selectOption(organization.id);
      await expect(operatorPanel.getByText(/Stock permission is required/)).toBeVisible();
      await expect(operatorPanel.getByRole("button", { name: "Save count draft" })).toHaveCount(0);
    } finally {
      await viewerContext.close();
      await operatorContext.close();
    }
  });
});
