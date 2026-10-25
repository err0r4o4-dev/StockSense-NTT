import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { within } from "@testing-library/react";
import { OrganizationContext } from "../app";
import { WorkflowCancel } from "./workflow-cancel";

const organization = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";
const result = { id, organization_id: organization, status: "cancelled", created_at: "2026-10-20T15:00:00Z" };
const failure = (status: number, code = "conflict") => new Response(JSON.stringify({ error: { code, message: "Fixture cancellation failure." } }), { status });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount({ noun = "transfers", role = "inventory_operator", write = async () => failure(503) }: { noun?: "transfers" | "purchase-orders"; role?: string; write?: (options?: RequestInit) => Promise<Response> } = {}) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const fetcher = vi.fn<typeof fetch>(async (input, options) => options?.method === "POST" ? write(options) : new Response(JSON.stringify({ items: [{ id: organization, role }] })));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><WorkflowCancel noun={noun} /></OrganizationContext></MemoryRouter></QueryClientProvider>);
  return fetcher;
}
const posts = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
async function submit(noun: "transfers" | "purchase-orders", fetcher: ReturnType<typeof vi.fn<typeof fetch>>) {
  const label = noun === "transfers" ? "Transfer ID" : "Purchase order ID";
  await userEvent.click(await screen.findByRole("button", { name: `Cancel ${noun === "transfers" ? "transfer" : "order"}` }));
  await userEvent.type(await screen.findByLabelText(label), id);
  await userEvent.click(screen.getByRole("button", { name: `Cancel ${noun === "transfers" ? "transfer" : "order"}` }));
  await screen.findByRole("button", { name: "Retry same cancellation" });
  return posts(fetcher);
}
it("retries the same transfer cancellation key and body", async () => {
  const fetcher = mount(); const first = await submit("transfers", fetcher); await userEvent.click(screen.getByRole("button", { name: "Retry same cancellation" }));
  await waitFor(() => expect(posts(fetcher)).toHaveLength(2)); const [a, b] = posts(fetcher); expect(a[0]).toContain(`/transfers/${id}/cancel`); expect(a[1]?.body).toBe("{}"); expect(new Headers(a[1]?.headers).get("Idempotency-Key")).toBe(new Headers(b[1]?.headers).get("Idempotency-Key")); expect(first).toHaveLength(1);
});
it("uses purchase roles for purchase cancellation", async () => { const fetcher = mount({ noun: "purchase-orders", role: "purchasing_manager" }); await submit("purchase-orders", fetcher); expect(posts(fetcher)[0][0]).toContain(`/purchase-orders/${id}/cancel`); });
it.each(["viewer", "purchasing_manager"])("does not expose transfer cancellation to %s", async (role) => { mount({ role }); await userEvent.click(await screen.findByRole("button", { name: "Cancel transfer" })); await screen.findByText(/permission is required to cancel transfer/); expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Cancel transfer" })).not.toBeInTheDocument(); });
it("clears only a validated cancellation response", async () => { const fetcher = mount({ write: async () => new Response(JSON.stringify(result)) }); await userEvent.click(await screen.findByRole("button", { name: "Cancel transfer" })); await userEvent.type(await screen.findByLabelText("Transfer ID"), id); await userEvent.click(screen.getByRole("button", { name: "Cancel transfer" })); await waitFor(() => expect(document.querySelector(".action-dialog-notice")).toHaveTextContent("Cancellation confirmed")); expect(screen.getByLabelText("Transfer ID")).toHaveValue(""); expect(posts(fetcher)).toHaveLength(1); });
it("retains uncertainty after a later conflict", async () => { let count = 0; const fetcher = mount({ write: async () => ++count === 1 ? failure(503) : failure(409) }); await submit("transfers", fetcher); await userEvent.click(screen.getByRole("button", { name: "Retry same cancellation" })); await waitFor(() => expect(posts(fetcher)).toHaveLength(2)); expect(screen.getByRole("button", { name: "Retry same cancellation" })).toBeVisible(); });
it("permits correction after a definitive first conflict", async () => { const fetcher = mount({ write: async () => failure(409) }); await userEvent.click(await screen.findByRole("button", { name: "Cancel transfer" })); await userEvent.type(await screen.findByLabelText("Transfer ID"), id); await userEvent.click(screen.getByRole("button", { name: "Cancel transfer" })); await screen.findByText(/server rejected this cancellation/); expect(screen.getByLabelText("Transfer ID")).not.toBeDisabled(); expect(posts(fetcher)).toHaveLength(1); });
