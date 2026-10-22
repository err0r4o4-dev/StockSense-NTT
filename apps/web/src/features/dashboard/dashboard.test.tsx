import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { Dashboard, OrganizationContext, useOrganization } from "../../app";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function Selection() {
  const { setOrganizationId } = useOrganization();
  return <><button onClick={() => setOrganizationId("organization-a")}>Select organization</button><button onClick={() => setOrganizationId("")}>Clear selection</button></>;
}

it("asks for an organization without fetching or showing endless loading, and hides metrics after clearing selection", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ product_count: 2, sales_series: [] }), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><OrganizationContext><Selection /><Dashboard /></OrganizationContext></QueryClientProvider>);
  expect(screen.getByText(/select an organization/i)).toBeVisible();
  expect(screen.queryByText(/loading dashboard/i)).not.toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Select organization" }));
  expect(await screen.findByText("product count")).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(new Headers(fetcher.mock.calls[0][1].headers).get("X-Organization-ID")).toBe("organization-a");
  await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));
  expect(screen.getByText(/select an organization/i)).toBeVisible();
  expect(screen.queryByText("product count")).not.toBeInTheDocument();
});
