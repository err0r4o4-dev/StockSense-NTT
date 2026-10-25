import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { GoodsReceiptForm } from "./goods-receipt-form";

const org = "00000000-0000-4000-8000-000000000001", document = "00000000-0000-4000-8000-000000000002", first = "00000000-0000-4000-8000-000000000003", second = "00000000-0000-4000-8000-000000000004";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
it.each(["purchase-orders", "transfers"] as const)("validates all %s receipt lines and retries one frozen multi-line request", async noun => {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "inventory_operator" }] });
  let writes = 0;
  const fetcher = vi.fn<typeof fetch>(async (input, options) => {
    const url = String(input);
    if (options?.method === "POST") {
      if (++writes === 1) throw new TypeError("Lost response");
      return new Response(JSON.stringify({ id: document, organization_id: org, status: "completed", created_at: "2026-10-25T00:00:00Z" }));
    }
    if (url.includes(`/${noun}?`)) return new Response(JSON.stringify({ items: [{ id: document, organization_id: org, status: noun === "transfers" ? "in_transit" : "released", supplier_name: "Supplier", location_name: "Backroom", source_name: "Source", destination_name: "Destination", items: [first, second].map(product_id => ({ product_id, quantity_milli: 5000, received_milli: 0 })) }], next_offset: null }));
    return new Response(JSON.stringify({ items: [] }));
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><GoodsReceiptForm noun={noun} selectDocument /></OrganizationContext></QueryClientProvider>);
  const title = noun === "transfers" ? "Receive transfer" : "Receive order";
  await userEvent.click(screen.getByRole("button", { name: title }));
  const scope = within(screen.getByRole("dialog", { name: title }));
  const doc = scope.getByLabelText(noun === "transfers" ? "Transfer ID" : "Purchase order ID");
  await waitFor(() => expect(within(doc).getAllByRole("option")).toHaveLength(2));
  fireEvent.change(doc, { target: { value: document } });
  fireEvent.change(scope.getByLabelText("Received product"), { target: { value: first } });
  fireEvent.change(scope.getByLabelText("Accepted quantity (product units)"), { target: { value: "1.25" } });
  await userEvent.click(scope.getByRole("button", { name: "Add line item" }));
  fireEvent.change(scope.getByLabelText("Received product 2"), { target: { value: first } });
  fireEvent.change(scope.getByLabelText("Accepted quantity 2 (product units)"), { target: { value: "0.001" } });
  fireEvent.submit(doc.closest("form")!);
  expect(await scope.findByText("Choose each product only once.")).toBeVisible();
  expect(writes).toBe(0);
  fireEvent.change(scope.getByLabelText("Received product 2"), { target: { value: second } });
  fireEvent.change(scope.getByLabelText("Damaged / rejected quantity 2 (product units)"), { target: { value: "0.5" } });
  fireEvent.change(scope.getByLabelText("Damage / rejection reason 2"), { target: { value: "Broken" } });
  fireEvent.submit(doc.closest("form")!);
  await scope.findByRole("button", { name: "Retry same receipt" });
  expect(scope.getByLabelText("Accepted quantity 2 (product units)")).toBeDisabled();
  fireEvent.change(scope.getByLabelText("Accepted quantity 2 (product units)"), { target: { value: "9" } });
  await userEvent.click(scope.getByRole("button", { name: "Retry same receipt" }));
  await waitFor(() => expect(writes).toBe(2));
  const requests = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(JSON.parse(String(requests[0][1]?.body))).toEqual({ items: [
    { product_id: first, quantity_milli: 1250, rejected_milli: 0, rejection_reason: "" },
    { product_id: second, quantity_milli: 1, rejected_milli: 500, rejection_reason: "Broken" },
  ] });
  expect(requests[1][1]?.body).toBe(requests[0][1]?.body);
  expect(new Headers(requests[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[0][1]?.headers).get("Idempotency-Key"));
});
