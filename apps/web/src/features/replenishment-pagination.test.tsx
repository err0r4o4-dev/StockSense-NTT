import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { Replenishments } from "./workflows";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
it("keeps older reserved replenishments reachable with bounded server pages", async () => {
  const org = "00000000-0000-4000-8000-000000000001";
  sessionStorage.setItem("stocksense.organizationId", org);
  const tasks = Array.from({ length: 21 }, (_, index) => ({ id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, organization_id: org, status: "reserved", source_name: `Warehouse ${index + 1}`, destination_name: "Shelf" }));
  const offsets: number[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    expect(init?.method).toBe("GET");
    const url = new URL(String(input), "http://localhost");
    const offset = Number(url.searchParams.get("offset") ?? 0);
    offsets.push(offset);
    return new Response(JSON.stringify({ items: tasks.slice(offset, offset + 21) }));
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><OrganizationContext><MemoryRouter><Replenishments view="list" /></MemoryRouter></OrganizationContext></QueryClientProvider>);
  await screen.findByText("Warehouse 1 → Shelf", { selector: "strong" });
  expect(screen.queryByText("Warehouse 21 → Shelf", { selector: "strong" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(await screen.findByText("Warehouse 21 → Shelf", { selector: "strong" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Previous page" }));
  expect(await screen.findByText("Warehouse 1 → Shelf", { selector: "strong" })).toBeVisible();
  expect(offsets).toEqual([0, 20]);
});
