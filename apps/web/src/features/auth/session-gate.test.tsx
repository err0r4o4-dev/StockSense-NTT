import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../../app";
import { SessionGate } from "./session-gate";
import { Settings } from "../settings/account-settings";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

it.each([503, 429, "network"])("hides protected content and preserves context through recoverable session failure %s", async (failure) => {
  const organization = "00000000-0000-4000-8000-000000000001";
  sessionStorage.setItem("stocksense.organizationId", organization);
  let unavailable = true;
  vi.stubGlobal("fetch", vi.fn(async () => {
    if (unavailable && failure === "network") throw new TypeError("Network unavailable");
    return new Response(JSON.stringify(unavailable ? {} : { subject: "same-user" }), { status: unavailable ? Number(failure) : 200 });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["me"], { subject: "same-user" });
  client.setQueryData(["inventory", organization], { items: [] });
  render(<QueryClientProvider client={client}><OrganizationContext><SessionGate><p>Protected operations</p></SessionGate></OrganizationContext></QueryClientProvider>);
  await act(() => client.invalidateQueries({ queryKey: ["me"] }));
  const retry = await screen.findByRole("button", { name: "Retry session check" });
  expect(screen.queryByText("Protected operations")).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Sign in securely" })).not.toBeInTheDocument();
  expect(sessionStorage.getItem("stocksense.organizationId")).toBe(organization);
  expect(client.getQueryData(["inventory", organization])).toEqual({ items: [] });
  unavailable = false;
  await userEvent.click(retry);
  expect(await screen.findByText("Protected operations")).toBeVisible();
  expect(sessionStorage.getItem("stocksense.organizationId")).toBe(organization);
});

it("uses an accessible loading icon while the secure session is pending", () => {
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><OrganizationContext><SessionGate><p>Protected operations</p></SessionGate></OrganizationContext></QueryClientProvider>);
  const status = screen.getByRole("status", { name: "Checking secure session…" });
  expect(status.querySelector("svg")).toBeInTheDocument();
  expect(status.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
});

it("removes the previous subject's account, role, branch and operational cache before a replacement session renders", async () => {
  const organization = "00000000-0000-4000-8000-000000000001";
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const previous = { subject: "previous-subject", memberships: [{ id: organization, organization_id: organization, name: "Previous membership", role: "organization_admin", branch_ids: ["00000000-0000-4000-8000-000000000003"] }] };
  client.setQueryData(["me"], previous);
  client.setQueryData(["account-settings", organization], previous);
  client.setQueryData(["inventory", organization], { items: [{ on_hand_milli: 1000 }] });
  render(<QueryClientProvider client={client}><OrganizationContext><TenantProbe /><SessionGate><Settings /></SessionGate></OrganizationContext></QueryClientProvider>);
  expect(await screen.findByText("Previous membership")).toBeVisible();
  await userEvent.click(screen.getByText("Technical details"));
  expect(screen.getByText("previous-subject")).toBeVisible();
  await act(() => { client.setQueryData(["me"], { subject: "replacement-subject", memberships: [{ ...previous.memberships[0], role: "viewer", branch_ids: [] }] }); });
  await waitFor(() => expect(screen.queryByText("previous-subject")).not.toBeInTheDocument());
  expect(screen.queryByText("organization_admin")).not.toBeInTheDocument();
  expect(screen.queryByText("00000000-0000-4000-8000-000000000003")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Selected tenant")).toBeEmptyDOMElement();
  expect(screen.getByText(/select an organization/i)).toBeVisible();
  expect(client.getQueryData(["account-settings", organization])).toBeUndefined();
  expect(client.getQueryData(["inventory", organization])).toBeUndefined();
});

it.each([{}, { subject: "" }, { subject: "   " }, { subject: 42 }])("fails closed and clears cached identity for malformed successful session data %j", async (payload) => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["me"], payload);
  client.setQueryData(["account-settings", "old-organization"], { subject: "previous-subject" });
  render(<QueryClientProvider client={client}><OrganizationContext><SessionGate><p>Protected operations</p></SessionGate></OrganizationContext></QueryClientProvider>);
  expect(await screen.findByRole("link", { name: "Sign in securely" })).toBeVisible();
  expect(screen.queryByText("Protected operations")).not.toBeInTheDocument();
  expect(client.getQueryData(["account-settings", "old-organization"])).toBeUndefined();
});

it("preserves selected organization and operational cache when the same subject refreshes", async () => {
  const organization = "00000000-0000-4000-8000-000000000001";
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["me"], { subject: "same-subject", memberships: [] });
  client.setQueryData(["inventory", organization], { items: [] });
  render(<QueryClientProvider client={client}><OrganizationContext><TenantProbe /><SessionGate><p>Protected operations</p></SessionGate></OrganizationContext></QueryClientProvider>);
  await act(() => { client.setQueryData(["me"], { subject: "same-subject", memberships: [] }); });
  expect(screen.getByText("Protected operations")).toBeVisible();
  expect(screen.getByLabelText("Selected tenant")).toHaveTextContent(organization);
  expect(client.getQueryData(["inventory", organization])).toEqual({ items: [] });
});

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
