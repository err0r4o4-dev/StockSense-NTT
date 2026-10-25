import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
  await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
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
  await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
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
  expect(screen.queryByRole("dialog", { name: "Create organization" })).not.toBeInTheDocument();
  const toggle = screen.getByRole("button", { name: "New organization" });
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(await screen.findByLabelText("Organization name")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog", { name: "Create organization" })).not.toBeInTheDocument();
});

it("searches workspace navigation and updates the breadcrumb after choosing a result", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [] });
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Shell><p>Operational page</p></Shell></OrganizationContext></MemoryRouter></QueryClientProvider>);
  const search = screen.getByRole("searchbox", { name: "Search workspace" });
  await userEvent.type(search, "stock movements");
  const results = document.getElementById(search.getAttribute("aria-controls")!)!;
  const result = within(results).getByRole("link", { name: /Stock movements/ });
  expect(result).toBeVisible();
  await userEvent.click(result);
  expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Inventory");
  expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Stock movements");
  expect(search).toHaveValue("");
});

it.each(["Control", "Meta"])("focuses workspace search with %s+K and dismisses results with Escape", async (modifier) => {
  renderSessionShell();
  const user = userEvent.setup();
  await user.keyboard(`{${modifier}>}k{/${modifier}}`);
  const search = screen.getByRole("searchbox", { name: "Search workspace" });
  expect(search).toHaveFocus();
  expect(search).toHaveAttribute("aria-expanded", "true");
  await user.keyboard("{Escape}");
  expect(search).toHaveAttribute("aria-expanded", "false");
});

it("keeps the keyboard shortcut out of an organization creation field", async () => {
  renderSessionShell();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "New organization" }));
  const name = await screen.findByLabelText("Organization name");
  await user.click(name);
  await user.keyboard("{Control>}k{/Control}");
  expect(name).toHaveFocus();
});

it("reopens dismissed search results with the shortcut while search is already focused", async () => {
  renderSessionShell();
  const user = userEvent.setup();
  const search = screen.getByRole("searchbox");
  await user.click(search);
  await user.keyboard("{Escape}");
  expect(search).toHaveAttribute("aria-expanded", "false");
  await user.keyboard("{Control>}k{/Control}");
  expect(search).toHaveFocus();
  expect(search).toHaveAttribute("aria-expanded", "true");
});

it("offers breadcrumb links back to the parent workspace", async () => {
  renderSessionShell();
  const user = userEvent.setup();
  const search = screen.getByRole("searchbox");
  await user.type(search, "product categories");
  const results = document.getElementById(search.getAttribute("aria-controls")!)!;
  await user.click(within(results).getByRole("link", { name: /Product categories/ }));
  const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
  await user.click(within(breadcrumb).getByRole("link", { name: "Catalog" }));
  expect(breadcrumb).not.toHaveTextContent("Product categories");
  expect(breadcrumb.querySelector('[aria-current="page"]')).toHaveTextContent("Catalog");
});

it("opens header help and restores focus when Escape closes it", async () => {
  renderSessionShell();
  const user = userEvent.setup();
  const help = screen.getByRole("button", { name: "Workspace help" });
  await user.click(help);
  expect(help).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("region", { name: "Workspace help" })).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("region", { name: "Workspace help" })).not.toBeInTheDocument();
  expect(help).toHaveFocus();
});

it("dismisses header help when clicking outside it", async () => {
  renderSessionShell();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Workspace help" }));
  await user.click(screen.getByRole("searchbox"));
  expect(screen.queryByRole("region", { name: "Workspace help" })).not.toBeInTheDocument();
});

it("opens stock notifications and requests organization selection before fetching", async () => {
  renderSessionShell();
  await userEvent.click(screen.getByRole("button", { name: "Notifications" }));
  expect(screen.getByRole("region", { name: "Stock notifications" })).toBeVisible();
  expect(screen.getByText("Select an organization to view stock alerts.")).toBeVisible();
});

it("opens profile/sign-out choices and returns focus when Escape closes the account dropdown", async () => {
  renderSessionShell();
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Account menu" });
  await user.click(trigger);
  const panel = screen.getByRole("region", { name: "Account menu" });
  expect(within(panel).getByRole("link", { name: "Profile" })).toHaveAttribute("href", "/settings");
  expect(within(panel).getByRole("button", { name: "Sign out" })).toBeEnabled();
  await user.keyboard("{Tab}");
  expect(within(panel).getByRole("link", { name: "Profile" })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("region", { name: "Account menu" })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it("closes the account dropdown after selecting profile or clicking outside", async () => {
  renderSessionShell();
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Account menu" });
  await user.click(trigger);
  await user.click(screen.getByRole("link", { name: "Profile" }));
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  await user.click(trigger);
  await user.click(screen.getByRole("searchbox"));
  expect(trigger).toHaveAttribute("aria-expanded", "false");
});

it("keeps the account dropdown and tenant data intact until logout succeeds", async () => {
  let resolveLogout!: (response: Response) => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { resolveLogout = resolve; })));
  const client = renderSessionShell();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Select test organization" }));
  await user.click(screen.getByRole("button", { name: "Account menu" }));
  const panel = screen.getByRole("region", { name: "Account menu" });
  await user.click(within(panel).getByRole("button", { name: "Sign out" }));
  expect(within(panel).getByRole("button", { name: "Signing out…" })).toBeDisabled();
  expect(client.getQueryData(["me"])).toEqual({ subject: "test-user" });
  expect(client.getQueryData(["inventory", "organization"])).toBeDefined();
  resolveLogout(new Response(null, { status: 204 }));
  await waitFor(() => expect(client.getQueryData(["me"])).toBeNull());
  expect(client.getQueryData(["inventory", "organization"])).toBeUndefined();
  expect(screen.getByLabelText("Current organization")).toBeEmptyDOMElement();
});

it("shows failed dropdown logout without losing session or tenant data", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
  const client = renderSessionShell();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Select test organization" }));
  await user.click(screen.getByRole("button", { name: "Account menu" }));
  const panel = screen.getByRole("region", { name: "Account menu" });
  await user.click(within(panel).getByRole("button", { name: "Sign out" }));
  expect(await within(panel).findByRole("alert")).toHaveTextContent(/Unable to sign out/);
  expect(within(panel).getByRole("button", { name: "Sign out" })).toBeEnabled();
  expect(client.getQueryData(["me"])).toEqual({ subject: "test-user" });
  expect(client.getQueryData(["inventory", "organization"])).toBeDefined();
});

it("keeps the menu icon while exposing the open and closed navigation state", async () => {
  renderSessionShell();
  const user = userEvent.setup();
  const toggle = within(screen.getByRole("banner")).getByRole("button", { name: "Close navigation" });
  expect(toggle.querySelector(".lucide-menu")).toBeInTheDocument();
  expect(toggle.querySelector(".lucide-x")).not.toBeInTheDocument();
  expect(toggle).toHaveAttribute("title", "Close navigation");
  await user.click(toggle);
  expect(toggle).toHaveAccessibleName("Open navigation");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(toggle.querySelector(".lucide-menu")).toBeInTheDocument();
  await user.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(toggle.querySelector(".lucide-menu")).toBeInTheDocument();
  expect(toggle.querySelector(".lucide-x")).not.toBeInTheDocument();
});

it("keeps profile and sign out only in the account dropdown", async () => {
  renderSessionShell();
  const sidebar = document.getElementById("primary-sidebar")!;
  expect(within(sidebar).queryByRole("link", { name: "My account and access" })).not.toBeInTheDocument();
  expect(within(sidebar).queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
  expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute("href", "/settings");
  expect(screen.getAllByRole("button", { name: "Sign out" })).toHaveLength(1);
});
