import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext, Shell } from "./app";
import { I18nProvider } from "./i18n/provider";

afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); });

it("opens a StockSense organization list with translated roles and commits only on selection", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [
    { id: "a", name: "StockSense 00000000-0000-4000-8000-000000000001", role: "organization_admin" },
    { id: "b", name: "Bangkok", role: "viewer" },
  ] });
  client.setQueryData(["me"], { subject: "dropdown-test" });
  render(<I18nProvider initialLocale="th"><QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Shell><p>Workspace</p></Shell></OrganizationContext></MemoryRouter></QueryClientProvider></I18nProvider>);
  const select = screen.getByRole("combobox");
  await userEvent.click(select);
  const list = screen.getByRole("listbox");
  expect(within(list).getByText("ผู้ดูแลระบบองค์กร")).toBeVisible();
  expect(within(list).getByText("StockSense 00000000-0000-4000-8000-000000000001")).toBeVisible();
  expect(select).toHaveValue("");
  await userEvent.click(within(list).getByRole("option", { name: /Bangkok/ }));
  expect(select).toHaveValue("b");
  expect(select).toHaveFocus();
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "EN" }));
  await userEvent.click(select);
  expect(within(screen.getByRole("listbox")).getByText("Organization admin")).toBeVisible();
});

it("shows organization loading, permission failure, retry and an empty result", async () => {
  let respond!: (response: Response) => void;
  const fetcher = vi.fn().mockReturnValueOnce(new Promise<Response>((resolve) => { respond = resolve; })).mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["me"], { subject: "dropdown-test" });
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><Shell><p>Workspace</p></Shell></OrganizationContext></MemoryRouter></QueryClientProvider>);
  const select = screen.getByRole("combobox");
  expect(select).toBeDisabled();
  expect(select).toHaveAccessibleName("Organization");
  await act(async () => { respond(new Response(JSON.stringify({ error: { code: "forbidden", message: "Permission required" } }), { status: 403 })); });
  await userEvent.click(await screen.findByRole("button", { name: "Retry loading choices" }));
  expect(await screen.findByRole("option", { name: "No organizations available." })).toBeInTheDocument();
});
