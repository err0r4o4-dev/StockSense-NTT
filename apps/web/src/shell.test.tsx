import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, Shell, useOrganization } from "./app";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function OrganizationProbe() {
  const { organizationId, setOrganizationId } = useOrganization();
  return <><output aria-label="Current organization">{organizationId}</output><button onClick={() => setOrganizationId("00000000-0000-4000-8000-000000000001")}>Select test organization</button></>;
}

it("restores selected organization after the context remounts", async () => {
  const initial = render(<OrganizationContext><OrganizationProbe /></OrganizationContext>);
  await userEvent.click(screen.getByRole("button", { name: "Select test organization" }));
  initial.unmount();
  render(<OrganizationContext><OrganizationProbe /></OrganizationContext>);
  expect(screen.getByLabelText("Current organization")).toHaveTextContent("00000000-0000-4000-8000-000000000001");
});

it("keeps organization selection usable when tab storage is unavailable", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage blocked"); });
  render(<OrganizationContext><OrganizationProbe /></OrganizationContext>);
  await userEvent.click(screen.getByRole("button", { name: "Select test organization" }));
  expect(screen.getByLabelText("Current organization")).toHaveTextContent("00000000-0000-4000-8000-000000000001");
});

function renderSessionShell() {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [] });
  client.setQueryData(["me"], { subject: "test-user" });
  client.setQueryData(["inventory", "organization"], { items: [{ quantity_milli: 9000 }] });
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Shell><OrganizationProbe /></Shell></OrganizationContext></MemoryRouter></QueryClientProvider>);
  return client;
}

it("posts logout and clears tenant data only after the server ends the session", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetcher);
  const client = renderSessionShell();
  await userEvent.click(screen.getByRole("button", { name: "Select test organization" }));
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(fetcher).toHaveBeenCalledWith("/auth/logout", { method: "POST", credentials: "include" });
  expect(client.getQueryData(["me"])).toBeNull();
  expect(client.getQueryData(["inventory", "organization"])).toBeUndefined();
  expect(screen.getByLabelText("Current organization")).toBeEmptyDOMElement();
  cleanup();
  render(<OrganizationContext><OrganizationProbe /></OrganizationContext>);
  expect(screen.getByLabelText("Current organization")).toBeEmptyDOMElement();
});

it("preserves session and tenant data when logout is rejected", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
  const client = renderSessionShell();
  await userEvent.click(screen.getByRole("button", { name: "Select test organization" }));
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/sign out/i);
  expect(client.getQueryData(["me"])).toEqual({ subject: "test-user" });
  expect(client.getQueryData(["inventory", "organization"])).toBeDefined();
  expect(screen.getByLabelText("Current organization")).toHaveTextContent("00000000-0000-4000-8000-000000000001");
});

it("keeps organization creation collapsed until explicitly opened", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [] });
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Shell><p>Operational page</p></Shell></OrganizationContext></MemoryRouter></QueryClientProvider>);
  expect(screen.queryByLabelText("Organization name")).not.toBeInTheDocument();
  const toggle = screen.getByRole("button", { name: "New organization" });
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByLabelText("Organization name")).toBeVisible();
  await userEvent.click(toggle);
  expect(screen.queryByLabelText("Organization name")).not.toBeInTheDocument();
});

it("searches workspace navigation and updates the breadcrumb after choosing a result", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [] });
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Shell><p>Operational page</p></Shell></OrganizationContext></MemoryRouter></QueryClientProvider>);
  const search = screen.getByRole("searchbox", { name: "Search workspace" });
  await userEvent.type(search, "stock movements");
  const result = screen.getByRole("link", { name: /Stock movements/ });
  expect(result).toBeVisible();
  await userEvent.click(result);
  expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Inventory");
  expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Stock movements");
  expect(search).toHaveValue("");
});
