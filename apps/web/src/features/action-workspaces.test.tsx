import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { Intelligence } from "./operations";
import { SalesImport } from "./imports/sales-import";
import { InventoryAdjustment } from "./inventory-adjustment";
import { PurchaseRelease } from "./purchase-release";
import { WorkflowSubmit } from "./workflow-submit";
import { WorkflowCancel } from "./workflow-cancel";
import { GoodsReceiptForm } from "./goods-receipt-form";
import { PurchaseOrders, Transfers, Replenishments } from "./workflows";
import { NavigationGuard } from "../navigation-guard";

const organization = "00000000-0000-4000-8000-000000000001";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function mount(element: React.ReactNode, path: string, fetchOverride?: typeof fetch) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "organization_admin" }] });
  client.setQueryData(["me"], { subject: "operator", memberships: [{ organization_id: organization, role: "organization_admin", branch_ids: [] }] });
  vi.stubGlobal("fetch", fetchOverride ?? vi.fn(async () => new Response(JSON.stringify({ items: [] }))));
  const router = createMemoryRouter([{ path: "*", element: <QueryClientProvider client={client}><OrganizationContext><main id="main">{element}</main><NavigationGuard /></OrganizationContext></QueryClientProvider> }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

it("opens forecast requests in a centered dialog while keeping the forecast list on the page", async () => {
  mount(<Intelligence view="forecasts" />, "/intelligence/forecasts");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Request forecast" }));
  const dialog = screen.getByRole("dialog", { name: "Request forecast" });
  expect(within(dialog).getByLabelText("Branch")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Forecasts" }).closest("dialog")).toBeNull();
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("blocks dismissal while the real forecast form is validating before its request starts", async () => {
  mount(<Intelligence view="forecasts" />, "/intelligence/forecasts", vi.fn<typeof fetch>(async (_input, options) => options?.method === "POST"
    ? new Promise<Response>(() => undefined)
    : new Response(JSON.stringify({ items: [{ id: organization, name: "Saved reference" }] }))));
  await userEvent.click(screen.getByRole("button", { name: "Request forecast" }));
  const dialog = screen.getByRole("dialog", { name: "Request forecast" });
  const fields = within(dialog);
  await waitFor(() => expect(fields.getByLabelText("Product")).toBeEnabled());
  for (const select of fields.getAllByRole("combobox")) fireEvent.change(select, { target: { value: organization } });
  fireEvent.submit(fields.getByLabelText("Product").closest("form")!);
  expect(fields.getByRole("button", { name: "Close dialog" })).toBeDisabled();
  expect(fields.getByRole("button", { name: "Cancel" })).toBeDisabled();
  fireEvent.click(fields.getByRole("button", { name: "Cancel" }));
  expect(fields.queryByRole("button", { name: "Discard changes" })).not.toBeInTheDocument();
});

it("reviews forecast explanations in a dialog while risk filters remain on the page", async () => {
  const fetcher = vi.fn<typeof fetch>(async (_input, options) => new Response(JSON.stringify(options?.method === "POST" ? { forecast_id: organization, explanation: { fact_ids: [] } } : { items: [{ id: organization, name: "Saved reference" }] })));
  mount(<Intelligence view="risks" />, "/intelligence/risks", fetcher);
  await waitFor(() => expect(screen.getByLabelText("Product")).toBeEnabled());
  for (const select of screen.getAllByRole("combobox")) fireEvent.change(select, { target: { value: organization } });
  await userEvent.click(screen.getByRole("button", { name: "Load intelligence" }));
  await userEvent.click(screen.getByRole("button", { name: "Explain current forecast" }));
  const dialog = screen.getByRole("dialog", { name: "Explain current forecast" });
  expect(screen.getByRole("heading", { name: "Risk and recommendation filter" }).closest("dialog")).toBeNull();
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  await userEvent.click(within(dialog).getByRole("button", { name: "Explain current forecast" }));
  expect(await screen.findByRole("heading", { name: "AI explanation" })).toBeVisible();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
});

it("opens direct import URLs above history and returns to history after explicit discard", async () => {
  const router = mount(<SalesImport view="new" />, "/sales/new");
  const dialog = await screen.findByRole("dialog", { name: "Import sales data" });
  expect(screen.getByRole("heading", { name: "Saved import history", level: 2 }).closest("dialog")).toBeNull();
  await userEvent.type(within(dialog).getByLabelText("Import source label"), "Unsaved source");
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(screen.getByLabelText("Import source label")).toHaveValue("Unsaved source");
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/sales/history"));
});

it.each([
  ["Record inventory adjustment", <InventoryAdjustment />, "Reason"],
  ["Release order", <PurchaseRelease />, "Purchase order ID"],
  ["Submit order", <WorkflowSubmit noun="purchase-orders" />, "Purchase order ID"],
  ["Cancel order", <WorkflowCancel noun="purchase-orders" />, "Purchase order ID"],
  ["Receive order", <GoodsReceiptForm noun="purchase-orders" />, "Purchase order ID"],
] as const)("opens %s as a protected action dialog", async (title, element, field) => {
  mount(element, "/dashboard");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(await screen.findByRole("button", { name: title }));
  const dialog = screen.getByRole("dialog", { name: title });
  expect(within(dialog).getByLabelText(field)).toBeVisible();
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeEnabled();
});

it.each([
  [PurchaseOrders, "/purchase-orders", "Create purchase order", "Revise saved orders"],
  [Transfers, "/transfers", "Create transfer", "Status"],
  [Replenishments, "/replenishments", "Create replenishment", "Replenishment tasks"],
] as const)("opens direct %s creation above its list and discards before returning", async (Component, path, title, listHeading) => {
  const router = mount(<Component view="new" />, `${path}/new`);
  const dialog = await screen.findByRole("dialog", { name: title });
  expect((Component === Transfers ? screen.getByLabelText(listHeading) : screen.getByRole("heading", { name: listHeading })).closest("dialog")).toBeNull();
  await userEvent.type(within(dialog).getByLabelText("Quantity (thousandths)"), "42");
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(within(dialog).getByLabelText("Quantity (thousandths)")).toHaveValue("42");
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`${path}/list`));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
