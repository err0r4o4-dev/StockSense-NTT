import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { I18nProvider } from "./provider";
import { LanguageSelect } from "./language-select";
import { WorkflowSubmit } from "../features/workflow-submit";

const organization = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

it("keeps an uncertain transfer submission and retries the same request after switching to Thai", async () => {
  sessionStorage.setItem("stocksense.organizationId", organization);
  let posts = 0;
  const fetcher = vi.fn<typeof fetch>(async (_input, options) => {
    if (options?.method === "POST") {
      posts++;
      return new Response(JSON.stringify({ error: { code: "unavailable", message: "Unavailable" } }), { status: 503 });
    }
    return new Response(JSON.stringify({ items: [{ id: organization, role: "inventory_operator" }] }));
  });
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "inventory_operator" }] });
  render(<I18nProvider initialLocale="en"><QueryClientProvider client={client}><MemoryRouter><OrganizationContext><LanguageSelect /><WorkflowSubmit noun="transfers" /></OrganizationContext></MemoryRouter></QueryClientProvider></I18nProvider>);

  await userEvent.click(await screen.findByRole("button", { name: "Submit transfer" }));
  const input = screen.getByLabelText("Transfer ID");
  await userEvent.type(input, id);
  await userEvent.click(screen.getByRole("button", { name: "Submit transfer" }));
  await screen.findByRole("button", { name: "Retry same submission" });
  const first = fetcher.mock.calls.find(([, options]) => options?.method === "POST");
  const firstKey = new Headers(first?.[1]?.headers).get("Idempotency-Key");

  await userEvent.click(screen.getByRole("button", { name: "Close", exact: true }));
  await userEvent.click(screen.getByRole("button", { name: "TH" }));
  await userEvent.click(screen.getByRole("button", { name: "ส่งคำขอโอนย้าย" }));
  expect(input).toHaveValue(id);
  expect(input).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("ยังยืนยันผลการส่งคำขอไม่ได้");
  await userEvent.click(screen.getByRole("button", { name: "ลองส่งคำขอเดิมอีกครั้ง" }));
  await waitFor(() => expect(posts).toBe(2));
  const requests = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(requests[1]?.[1]?.body).toBe(first?.[1]?.body);
  expect(new Headers(requests[1]?.[1]?.headers).get("Idempotency-Key")).toBe(firstKey);
});
