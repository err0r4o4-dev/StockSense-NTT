import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Link, RouterProvider } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, Shell } from "./app";
import { OperationalRoutes } from "./routes";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

it("keeps a draft when leaving is cancelled and permits an explicitly discarded navigation", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [] }))));
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["organizations"], { items: [] });
  const router = createMemoryRouter([{ path: "*", element: <QueryClientProvider client={client}><OrganizationContext><Shell><Link to="/inventory/balances">Go to balances</Link><form data-navigation-dirty="true" aria-label="Draft fixture"><label>Draft reason<input name="reason" /></label></form><OperationalRoutes /></Shell></OrganizationContext></QueryClientProvider> }], { initialEntries: ["/dashboard"] });
  render(<RouterProvider router={router} />);
  await userEvent.type(screen.getByLabelText("Draft reason"), "Keep my work");
  await userEvent.click(screen.getByRole("link", { name: "Go to balances" }));
  expect(await screen.findByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Stay on page" }));
  expect(screen.getByLabelText("Draft reason")).toHaveValue("Keep my work");
  expect(router.state.location.pathname).toBe("/dashboard");
  await userEvent.click(screen.getByRole("link", { name: "Go to balances" }));
  await userEvent.click(await screen.findByRole("button", { name: "Leave page" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Inventory balances" })).toBeVisible();
  await act(async () => { await router.navigate(-1); });
  await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard"));
  expect(screen.queryByRole("dialog", { name: "Unsaved changes" })).not.toBeInTheDocument();
});


it("protects draft inputs outside a native form, including an import workspace", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [] }))));
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["organizations"], { items: [] });
  const router = createMemoryRouter([{ path: "*", element: <QueryClientProvider client={client}><OrganizationContext><Shell><Link to="/inventory/balances">Go to balances</Link><section data-navigation-draft><label>Draft source<input name="source" /></label></section><OperationalRoutes /></Shell></OrganizationContext></QueryClientProvider> }], { initialEntries: ["/dashboard"] });
  render(<RouterProvider router={router} />);
  await userEvent.type(screen.getByLabelText("Draft source"), "Unsubmitted export");
  await userEvent.click(screen.getByRole("link", { name: "Go to balances" }));
  expect(await screen.findByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Stay on page" }));
  expect(screen.getByLabelText("Draft source")).toHaveValue("Unsubmitted export");
});

it("protects organization drafts mounted in the shell header", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [] }))));
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["organizations"], { items: [] });
  const router = createMemoryRouter([{ path: "*", element: <QueryClientProvider client={client}><OrganizationContext><Shell><OperationalRoutes /></Shell></OrganizationContext></QueryClientProvider> }], { initialEntries: ["/dashboard"] });
  render(<RouterProvider router={router} />);
  await userEvent.click(screen.getByRole("button", { name: "New organization" }));
  await userEvent.type(await screen.findByLabelText("Organization name"), "Unsaved organization");
  await act(async () => { void router.navigate("/inventory/balances"); });
  expect(await screen.findByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Stay on page" }));
  expect(screen.getByLabelText("Organization name")).toHaveValue("Unsaved organization");
});
