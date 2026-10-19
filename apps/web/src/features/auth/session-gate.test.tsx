import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { SessionGate } from "./session-gate";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function TenantProbe() {
  const { organizationId, setOrganizationId } = useOrganization();
  return <><output aria-label="Selected tenant">{organizationId}</output><button onClick={() => setOrganizationId("00000000-0000-4000-8000-000000000001")}>Select tenant</button></>;
}

it("clears persisted tenant and cached data after session expiry before another user signs in", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: "unauthorized", message: "Session expired" } }), { status: 401 })));
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["me"], { subject: "previous-user" });
  client.setQueryData(["inventory", "previous-tenant"], { items: [{ on_hand_milli: 1000 }] });
  render(<QueryClientProvider client={client}><OrganizationContext><TenantProbe /><SessionGate><p>Protected operations</p></SessionGate></OrganizationContext></QueryClientProvider>);
  await userEvent.click(screen.getByRole("button", { name: "Select tenant" }));
  expect(screen.getByText("Protected operations")).toBeInTheDocument();
  await act(() => client.invalidateQueries({ queryKey: ["me"] }));
  expect(await screen.findByRole("link", { name: "Sign in securely" })).toBeVisible();
  expect(screen.queryByText("Protected operations")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Selected tenant")).toBeEmptyDOMElement();
  expect(client.getQueryData(["inventory", "previous-tenant"])).toBeUndefined();
  await act(() => { client.setQueryData(["me"], { subject: "next-user" }); });
  expect(await screen.findByText("Protected operations")).toBeInTheDocument();
  expect(screen.getByLabelText("Selected tenant")).toBeEmptyDOMElement();
  cleanup();
  render(<OrganizationContext><TenantProbe /></OrganizationContext>);
  expect(screen.getByLabelText("Selected tenant")).toBeEmptyDOMElement();
});
