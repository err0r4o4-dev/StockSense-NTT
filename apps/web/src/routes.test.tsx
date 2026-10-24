import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OperationalRoutes } from "./routes";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const fixture = vi.hoisted(() => {
  let resolve!: (value: Record<string, () => React.ReactNode>) => void;
  const operations = new Promise<Record<string, () => React.ReactNode>>((complete) => { resolve = complete; });
  return { operations, resolve, tenant: "first", operationsLoaded: vi.fn(), workflowsLoaded: vi.fn() };
});
vi.mock("./app", () => ({ Dashboard: () => <h1>Dashboard fixture</h1>, Catalog: () => <h1>Catalog fixture</h1>, Page: ({ title, children }: { title: string; children: React.ReactNode }) => <section><h1>{title}</h1>{children}</section>, useOrganization: () => ({ organizationId: "" }) }));
vi.mock("./features/operations", () => { fixture.operationsLoaded(); return fixture.operations; });
vi.mock("./features/workflows", () => { fixture.workflowsLoaded(); throw new Error("private module error details"); });
vi.mock("./features/approvals/approvals", () => ({ Approvals: () => <h1>Approvals fixture</h1> }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function mount(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><nav><Link to="/dashboard">Dashboard</Link><Link to="/inventory">Inventory</Link><Link to="/purchase-orders">Orders</Link></nav><OperationalRoutes /></MemoryRouter></QueryClientProvider>);
}

it("opens read-only settings instead of silently redirecting to dashboard", async () => {
  mount("/settings");
  expect(await screen.findByRole("heading", { name: "Account settings" })).toBeVisible();
  expect(screen.getByText(/select an organization/i)).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Dashboard fixture" })).not.toBeInTheDocument();
});

it("opens the audit-specific view without loading purchase workflow code", async () => {
  mount("/audit");
  expect(await screen.findByRole("heading", { name: "Audit trail" })).toBeVisible();
  expect(screen.getByText(/select an organization/i)).toBeVisible();
});

it("keeps dashboard eager and avoids importing unrelated operational modules", async () => {
  mount("/dashboard");
  expect(screen.getByRole("heading", { name: "Dashboard fixture" })).toBeVisible();
  expect(fixture.operationsLoaded).not.toHaveBeenCalled();
  expect(fixture.workflowsLoaded).not.toHaveBeenCalled();
});

it("announces route loading and ignores a module that resolves after navigating away", async () => {
  mount("/inventory");
  expect(screen.getByRole("status")).toHaveTextContent("Loading page");
  await userEvent.click(screen.getByRole("link", { name: "Dashboard" }));
  expect(screen.getByRole("heading", { name: "Dashboard fixture" })).toBeVisible();
  await act(async () => { fixture.resolve({ Inventory: () => <h1>Inventory fixture</h1>, Locations: () => null, Intelligence: () => null }); });
  expect(screen.queryByRole("heading", { name: "Inventory fixture" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "Inventory" }));
  expect(await screen.findByRole("heading", { name: "Inventory fixture" })).toBeVisible();
});

it("contains failed route modules without hiding navigation or exposing error details", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mount("/purchase-orders");
  expect(await screen.findByRole("alert")).toHaveTextContent("This page could not load");
  expect(screen.queryByText("private module error details")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reload page" })).toBeEnabled();
  await userEvent.click(screen.getByRole("link", { name: "Dashboard" }));
  expect(screen.getByRole("heading", { name: "Dashboard fixture" })).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
