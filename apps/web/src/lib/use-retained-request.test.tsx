import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useRetainedRequest } from "./use-retained-request";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("blocks an overlapping original request after its workspace remounts", async () => {
  const client = new QueryClient();
  let release!: (response: Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }));
  vi.stubGlobal("fetch", fetcher);
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const first = renderHook(() => useRetainedRequest(["org", "create"]), { wrapper });
  let pending!: Promise<unknown>;
  act(() => { pending = first.result.current.request("/documents", { method: "POST", organizationId: "org", body: { quantity: 1 } }); });
  first.unmount();
  const second = renderHook(() => useRetainedRequest(["org", "create"]), { wrapper });
  await expect(second.result.current.request("/documents", { method: "POST", organizationId: "org", body: { quantity: 2 } })).rejects.toThrow("already being confirmed");
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => { release(new Response(JSON.stringify({ id: "confirmed" }))); await pending; });
  await waitFor(() => expect(second.result.current.locked).toBe(false));
});

it("keeps the original endpoint, version, body and key across network loss, remount and later conflict", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let calls = 0;
  const fetcher = vi.fn(async () => {
    if (++calls === 1) throw new TypeError("Connection lost");
    if (calls === 2) return new Response(JSON.stringify({ error: { code: "conflict" } }), { status: 409 });
    return new Response(JSON.stringify({ id: "confirmed" }));
  });
  vi.stubGlobal("fetch", fetcher);
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const first = renderHook(() => useRetainedRequest(["org", "review", "document"]), { wrapper });
  await act(async () => { await expect(first.result.current.request("/documents/one/approve", { method: "POST", organizationId: "org", body: { version: 3, reason: "Reviewed" } })).rejects.toThrow(); });
  first.unmount();
  const second = renderHook(() => useRetainedRequest(["org", "review", "document"]), { wrapper });
  expect(second.result.current.uncertain).toBe(true);
  await act(async () => { await expect(second.result.current.request("/documents/one/reject", { method: "POST", organizationId: "org", body: { version: 4, reason: "Changed" } })).rejects.toThrow(); });
  expect(second.result.current.locked).toBe(true);
  await act(async () => { await second.result.current.request("/ignored", { method: "PATCH", organizationId: "other", body: {} }); });
  const requests = fetcher.mock.calls as unknown as Array<[string, RequestInit]>;
  expect(requests).toHaveLength(3);
  for (const [url, request] of requests) {
    expect(url).toBe("/api/v1/documents/one/approve");
    expect(request.body).toBe(JSON.stringify({ version: 3, reason: "Reviewed" }));
    expect(new Headers(request.headers).get("Idempotency-Key")).toBe(new Headers(requests[0][1].headers).get("Idempotency-Key"));
    expect(new Headers(request.headers).get("X-Organization-ID")).toBe("org");
  }
});
