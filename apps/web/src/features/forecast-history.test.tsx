import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { ForecastHistory } from "./forecast-history";

const org = "00000000-0000-4000-8000-000000000001";
const branch = "00000000-0000-4000-8000-000000000002";
const product = "00000000-0000-4000-8000-000000000003";
const forecast = (index: number, organization_id = org) => ({ id: `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`, organization_id, branch_id: branch, product_id: product, branch_name: "Central", product_name: `Rice ${index}`, result: { model: "seasonal", points: [] } });
const response = (items: unknown[], next_offset: number | null) => new Response(JSON.stringify({ items, next_offset }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function mount(fetcher: typeof fetch, organizationId = org) {
  sessionStorage.setItem("stocksense.organizationId", organizationId);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }, { id: "00000000-0000-4000-8000-000000000099", role: "organization_admin" }] });
  vi.stubGlobal("fetch", (input: RequestInfo | URL, options?: RequestInit) => String(input).includes("/products?")
    ? Promise.resolve(new Response(JSON.stringify({ items: [{ id: product, name: "Rice", sku: "RICE" }] })))
    : fetcher(input, options));
  return { ...render(<QueryClientProvider client={client}><OrganizationContext><ForecastHistory organizationId={organizationId} /></OrganizationContext></QueryClientProvider>), client };
}

it("pages forecast history with an explicit next offset so runs beyond the former 100-row cap are reachable", async () => {
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input), "http://localhost");
    const offset = Number(url.searchParams.get("offset"));
    return offset === 120 ? response([forecast(121)], null) : response(Array.from({ length: 20 }, (_, index) => forecast(offset + index + 1)), offset + 20);
  });
  mount(fetcher);
  expect(await screen.findByText("Rice 1")).toBeVisible();
  expect(fetcher.mock.calls[0][0]).toBe("/api/v1/forecasts?limit=20&offset=0");
  for (let page = 1; page <= 6; page++) {
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText(`Rice ${page * 20 + 1}`)).toBeVisible();
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe(`/api/v1/forecasts?limit=20&offset=${page * 20}`);
  }
  expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
});

it("filters all forecast pages by product immediately and clears back to the first unfiltered page", async () => {
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input), "http://localhost");
    const offset = Number(url.searchParams.get("offset"));
    if (url.searchParams.get("product_id")) return offset === 0
      ? response(Array.from({ length: 20 }, (_, index) => forecast(index + 101)), 20)
      : response([forecast(121)], null);
    return offset === 0 ? response(Array.from({ length: 20 }, (_, index) => forecast(index + 1)), 20) : response([forecast(21)], null);
  });
  mount(fetcher);
  await screen.findByText("Rice 1");
  await userEvent.click(screen.getByRole("button", { name: "Next page" }));
  await screen.findByText("Rice 21");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Product (all by default)" }), product);
  await screen.findByText("Rice 101");
  expect(fetcher.mock.calls.at(-1)?.[0]).toBe(`/api/v1/forecasts?limit=20&offset=0&product_id=${product}`);
  expect(screen.queryByText("Rice 21")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Next page" }));
  await screen.findByText("Rice 121");
  expect(fetcher.mock.calls.at(-1)?.[0]).toBe(`/api/v1/forecasts?limit=20&offset=20&product_id=${product}`);
  await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  await screen.findByText("Rice 1");
  expect(screen.getByRole("combobox", { name: "Product (all by default)" })).toHaveValue("");
  expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
});

it("conceals denied history responses and does not expose backend diagnostics", async () => {
  mount(vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ error: { message: "Private branch diagnostic" } }), { status: 403 })));
  expect(await screen.findByRole("alert")).toHaveTextContent("Forecast history is not permitted for your current membership.");
  expect(screen.queryByText("Private branch diagnostic")).not.toBeInTheDocument();
});

it("conceals forecasts that do not match the selected product", async () => {
  mount(vi.fn<typeof fetch>(async (input) => String(input).includes("product_id=")
    ? response([{ ...forecast(99), product_id: "00000000-0000-4000-8000-000000000099" }], null)
    : response([forecast(1)], null)));
  await screen.findByText("Rice 1");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Product (all by default)" }), product);
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load forecast history.");
  expect(screen.queryByText("Rice 99")).not.toBeInTheDocument();
});

it.each([
  ["wrong next offset", { items: Array.from({ length: 20 }, (_, index) => forecast(index + 1)), next_offset: 21 }],
  ["foreign organization row", { items: [forecast(1, "00000000-0000-4000-8000-000000000099")], next_offset: null }],
])("rejects malformed or cross-organization forecast pages (%s)", async (_label, body) => {
  mount(vi.fn<typeof fetch>(async () => response(body.items, body.next_offset)));
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load forecast history.");
  expect(screen.queryByText("Rice 1")).not.toBeInTheDocument();
});

it("resets to the first page when organization context changes", async () => {
  const otherOrg = "00000000-0000-4000-8000-000000000099";
  const fetcher = vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input), "http://localhost");
    const requestOrg = new Headers(options?.headers).get("X-Organization-ID") ?? org;
    if (url.searchParams.get("offset") === "20") return response([forecast(21)], null);
    return requestOrg === otherOrg ? response([forecast(99, requestOrg)], null) : response(Array.from({ length: 20 }, (_, index) => forecast(index + 1, requestOrg)), 20);
  });
  const view = mount(fetcher);
  await screen.findByText("Rice 1");
  await userEvent.click(screen.getByRole("button", { name: "Next page" }));
  await screen.findByText("Rice 21");
  view.rerender(<QueryClientProvider client={view.client}><OrganizationContext><ForecastHistory key={otherOrg} organizationId={otherOrg} /></OrganizationContext></QueryClientProvider>);
  await waitFor(() => expect(fetcher.mock.calls.at(-1)?.[0]).toBe("/api/v1/forecasts?limit=20&offset=0"));
  await screen.findByText("Rice 99");
});
