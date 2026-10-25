import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { PurchaseRevisions } from "./approvals/purchase-revisions";
import { Transfers } from "./workflows";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
it("binds transfer operations to a selected saved draft instead of presenting detached ID forms", async () => {
  const org = "00000000-0000-4000-8000-000000000001", id = "10000000-0000-4000-8000-000000000001";
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "inventory_operator" }] });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [{ id, organization_id: org, status: "draft", source_name: "Source warehouse", destination_name: "Destination warehouse", items: [{ product_id: org, quantity_milli: 5000 }] }], next_offset: null }))));
  render(<QueryClientProvider client={client}><OrganizationContext><MemoryRouter><Transfers view="list" /></MemoryRouter></OrganizationContext></QueryClientProvider>);
  expect(screen.queryByText(id)).not.toBeInTheDocument();
  await userEvent.click(await screen.findByRole("button", { name: "Open document: Source warehouse → Destination warehouse" }));
  expect(screen.getAllByLabelText("Transfer ID")).toHaveLength(2);
  for (const field of screen.getAllByLabelText("Transfer ID")) {
    expect(field).toHaveValue(id);
    expect(field).toHaveAttribute("readonly");
  }
  expect(screen.queryByRole("heading", { name: "Create transfer" })).not.toBeInTheDocument();
});

it("shows unavailable context when a transfer endpoint name is blank", async () => {
  const org = "00000000-0000-4000-8000-000000000001", id = "10000000-0000-4000-8000-000000000001";
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "inventory_operator" }] });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [{ id, organization_id: org, status: "draft", source_name: "", destination_name: "Destination warehouse", items: [] }], next_offset: null }))));
  render(<QueryClientProvider client={client}><OrganizationContext><MemoryRouter><Transfers view="list" /></MemoryRouter></OrganizationContext></QueryClientProvider>);
  expect(await screen.findByText("Branch context unavailable → Destination warehouse")).toBeVisible();
  expect(screen.queryByText(id)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Open document: Branch context unavailable → Destination warehouse" }));
  expect(await screen.findByRole("heading", { name: "Branch context unavailable → Destination warehouse" })).toBeVisible();
});


it("updates selected purchase operations when the saved document status changes", async () => {
  const org = "00000000-0000-4000-8000-000000000001", id = "10000000-0000-4000-8000-000000000001";
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "purchasing_manager" }] });
  const order = { id, status: "approved", supplier_id: org, supplier_name: "Saved supplier", location_id: org, location_name: "Saved location", version: 1, expected_date: "2026-11-01", total_minor: 500, currency: "THB", items: [{ product_id: org, quantity_milli: 5000, unit_cost_minor: 100 }] };
  client.setQueryData(["purchase-orders", org, "", 0], { items: [order], next_offset: null });
  render(<QueryClientProvider client={client}><OrganizationContext><MemoryRouter><PurchaseRevisions actions /></MemoryRouter></OrganizationContext></QueryClientProvider>);
  await userEvent.click(await screen.findByRole("button", { name: "Open document Saved supplier" }));
  expect(await screen.findByRole("button", { name: "Release order" })).toBeVisible();
  await act(async () => { client.setQueryData(["purchase-orders", org, "", 0], { items: [{ ...order, status: "released" }], next_offset: null }); });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Release order" })).not.toBeInTheDocument());
  expect(screen.queryByRole("button", { name: "Recall to draft" })).not.toBeInTheDocument();
});
