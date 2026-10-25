import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { ProductIdentity } from "./product-identity";

const org = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";
const saved = { id, organization_id: org, name: "Rice", sku: "RICE", unit: "bag", safety_stock_milli: 1000, created_at: "2026-10-25T00:00:00Z" };
afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); });
function mount(payload: unknown = saved) {
  sessionStorage.setItem("stocksense.organizationId", org);
  let denied = false;
  const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(denied ? {} : payload), { status: denied ? 403 : 200 }));
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><OrganizationContext><ProductIdentity id={id} /></OrganizationContext></QueryClientProvider>);
  return { client, fetcher, deny: () => { denied = true; } };
}
it("uses authorized saved name, SKU and unit while keeping UUID out of the primary label", async () => {
  const { fetcher } = mount();
  expect(await screen.findByText("Rice")).toBeVisible();
  expect(screen.getByText("RICE · bag")).toBeVisible();
  expect(fetcher.mock.calls[0]?.[0]).toBe(`/api/v1/products/${id}`);
  expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get("X-Organization-ID")).toBe(org);
});
it.each([{ ...saved, organization_id: id }, { ...saved, id: org }, {}])("does not show invalid or foreign product identity %j", async (payload) => {
  mount(payload);
  expect(await screen.findByText("Product details unavailable")).toBeVisible();
  expect(screen.queryByText("Rice")).not.toBeInTheDocument();
});
it("conceals cached product names after an explicit access denial", async () => {
  const { client, deny } = mount();
  await screen.findByText("Rice");
  deny();
  await act(() => client.invalidateQueries({ queryKey: ["product", org, id] }));
  expect(await screen.findByText("Product details unavailable")).toBeVisible();
  expect(screen.queryByText("Rice")).not.toBeInTheDocument();
});
