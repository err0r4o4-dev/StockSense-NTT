import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { WorkflowSubmit } from "./workflow-submit";

const organization = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";
const result = { id, organization_id: organization, status: "pending_approval", created_at: "2026-10-20T15:00:00Z" };
const failure = (status: number, code = "conflict") => new Response(JSON.stringify({ error: { code, message: "Fixture submission failure." } }), { status });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
function mount({ noun = "transfers", role = "inventory_operator", write = async () => failure(503) }: { noun?: "transfers" | "purchase-orders"; role?: string; write?: (options?: RequestInit) => Promise<Response> } = {}) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const fetcher = vi.fn<typeof fetch>(async (input, options) => options?.method === "POST" ? write(options) : new Response(JSON.stringify({ items: [{ id: organization, role }] })));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><MemoryRouter><OrganizationContext><WorkflowSubmit noun={noun} /></OrganizationContext></MemoryRouter></QueryClientProvider>);
  return fetcher;
}
const posts = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
async function submit(noun: "transfers" | "purchase-orders", fetcher: ReturnType<typeof vi.fn<typeof fetch>>) {
  const label = noun === "transfers" ? "Transfer ID" : "Purchase order ID";
  await userEvent.click(await screen.findByRole("button", { name: `Submit ${noun === "transfers" ? "transfer" : "order"}` }));
  await userEvent.type(await screen.findByLabelText(label), id);
  await userEvent.click(screen.getByRole("button", { name: `Submit ${noun === "transfers" ? "transfer" : "order"}` }));
  await screen.findByRole("button", { name: "Retry same submission" });
  return posts(fetcher);
}
it("retries the same transfer submission key and body", async () => { const fetcher = mount(); const first = await submit("transfers", fetcher); await userEvent.click(screen.getByRole("button", { name: "Retry same submission" })); await waitFor(() => expect(posts(fetcher)).toHaveLength(2)); const [a, b] = posts(fetcher); expect(a[0]).toContain(`/transfers/${id}/submit`); expect(a[1]?.body).toBe("{}"); expect(new Headers(a[1]?.headers).get("Idempotency-Key")).toBe(new Headers(b[1]?.headers).get("Idempotency-Key")); expect(first).toHaveLength(1); });
it("uses purchase roles for purchase submission", async () => { const fetcher = mount({ noun: "purchase-orders", role: "purchasing_manager" }); await submit("purchase-orders", fetcher); expect(posts(fetcher)[0][0]).toContain(`/purchase-orders/${id}/submit`); });
it.each(["viewer", "purchasing_manager"])("does not expose transfer submission to %s", async (role) => { mount({ role }); await userEvent.click(await screen.findByRole("button", { name: "Submit transfer" })); await screen.findByText(/permission is required to submit transfer/); expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Submit transfer" })).not.toBeInTheDocument(); });
it("clears only a validated submission response", async () => { const fetcher = mount({ write: async () => new Response(JSON.stringify(result)) }); await userEvent.click(await screen.findByRole("button", { name: "Submit transfer" })); await userEvent.type(await screen.findByLabelText("Transfer ID"), id); await userEvent.click(screen.getByRole("button", { name: "Submit transfer" })); await waitFor(() => expect(document.querySelector(".action-dialog-notice")).toHaveTextContent("Submission confirmed")); expect(screen.getByLabelText("Transfer ID")).toHaveValue(""); expect(posts(fetcher)).toHaveLength(1); });
it("retains uncertainty after a later conflict", async () => { let count = 0; const fetcher = mount({ write: async () => ++count === 1 ? failure(503) : failure(409) }); await submit("transfers", fetcher); await userEvent.click(screen.getByRole("button", { name: "Retry same submission" })); await waitFor(() => expect(posts(fetcher)).toHaveLength(2)); expect(screen.getByRole("button", { name: "Retry same submission" })).toBeVisible(); });
it("permits correction after a definitive first conflict", async () => { const fetcher = mount({ write: async () => failure(409) }); await userEvent.click(await screen.findByRole("button", { name: "Submit transfer" })); await userEvent.type(await screen.findByLabelText("Transfer ID"), id); await userEvent.click(screen.getByRole("button", { name: "Submit transfer" })); await screen.findByText(/server rejected this submission/); expect(screen.getByLabelText("Transfer ID")).not.toBeDisabled(); expect(posts(fetcher)).toHaveLength(1); });
