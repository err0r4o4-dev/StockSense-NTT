import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { GoodsReceiptForm } from "./goods-receipt-form";

const organization = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";
const product = "20000000-0000-4000-8000-000000000001";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

it("selects a saved receivable document and restricts product choices to its lines", async () => {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "inventory_operator" }] });
  vi.stubGlobal("fetch", vi.fn(async (input) => {
    const url = String(input);
    if (url.includes("purchase-orders?")) return new Response(JSON.stringify({ items: [{ id, organization_id: organization, status: "released", supplier_name: "Saved supplier", location_name: "Saved location", items: [{ product_id: product, quantity_milli: 5000, received_milli: 1000 }] }], next_offset: null }));
    return new Response(JSON.stringify({ items: [] }));
  }));
  render(<QueryClientProvider client={client}><OrganizationContext><GoodsReceiptForm noun="purchase-orders" selectDocument /></OrganizationContext></QueryClientProvider>);
  await userEvent.click(await screen.findByRole("button", { name: "Receive order" }));
  const option = await screen.findByRole("option", { name: /Saved supplier/ });
  await userEvent.selectOptions(screen.getByLabelText("Purchase order ID"), option);
  await userEvent.selectOptions(screen.getByLabelText("Received product"), product);
  expect(screen.getByLabelText("Received product")).toHaveValue(product);
  expect(screen.getByRole("table", { name: "Saved document quantities" })).toHaveTextContent("5 product units");
  expect(screen.getByRole("table", { name: "Saved document quantities" })).toHaveTextContent("1 product units");
  expect(screen.queryByRole("option", { name: "Unrelated product" })).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Accepted quantity (product units)"), "1.25");
  await act(async () => { client.setQueryData(["purchase-orders", organization, "receiving", "released", 0], { items: [], next_offset: null }); });
  await waitFor(() => expect(screen.getByRole("button", { name: "Receive order" })).toBeDisabled());
  await act(async () => { fireEvent.submit(screen.getByLabelText("Purchase order ID").closest("form")!); });
  expect(vi.mocked(fetch).mock.calls.some((call) => (call[1] as RequestInit | undefined)?.method === "POST")).toBe(false);
});
