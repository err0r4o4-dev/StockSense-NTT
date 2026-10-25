import { describe, expect, it, vi } from "vitest";
import { connectRealtime, readRevisionJSON, readRevisionStream } from "./transport";

const snapshot = { revision: "a".repeat(64), scope: "b".repeat(64) };
const frame = (value = snapshot) => `event: revision\r\ndata: ${JSON.stringify(value)}\r\n\r\n`;
const stream = (parts: string[]) => new ReadableStream<Uint8Array>({ start(controller) { for (const part of parts) controller.enqueue(new TextEncoder().encode(part)); controller.close(); } });

describe("revision stream", () => {
  it("parses arbitrarily split CRLF frames and ignores heartbeat comments", async () => {
    const values: unknown[] = [];
    const raw = `: heartbeat\r\n\r\n${frame()}${frame({ ...snapshot, revision: "c".repeat(64) })}`;
    await readRevisionStream(stream(Array.from(raw)), (value) => values.push(value), new AbortController().signal);
    expect(values).toEqual([snapshot, { ...snapshot, revision: "c".repeat(64) }]);
  });
  it.each([`event: revision\ndata: {"revision":"bad"}\n\n`, `event: revision\ndata: ${"x".repeat(17_000)}`, "event: revision\ndata: {}"])("rejects malformed, oversized or incomplete frames", async (raw) => {
    await expect(readRevisionStream(stream([raw]), () => undefined, new AbortController().signal)).rejects.toThrow();
  });
  it("propagates access denial without accepting later data", async () => {
    const values: unknown[] = [];
    await expect(readRevisionStream(stream([`event: access-denied\ndata: {"status":403}\n\n${frame()}`]), (value) => values.push(value), new AbortController().signal)).rejects.toMatchObject({ status: 403 });
    expect(values).toEqual([]);
  });
});

describe("workspace connection", () => {
  it("bounds chunked JSON before consuming the whole response and cancels its reader", async () => {
    let reads = 0; let cancelled = false;
    const body = new ReadableStream<Uint8Array>({ pull(controller) { reads++; controller.enqueue(new Uint8Array(9000)); }, cancel() { cancelled = true; } });
    await expect(readRevisionJSON(body, new AbortController().signal)).rejects.toThrow("too large");
    expect(reads).toBeLessThan(5); expect(cancelled).toBe(true);
  });
  it("sends the organization header and cookie credentials and cancels on abort", async () => {
    const controller = new AbortController();
    const values: unknown[] = [];
    let request: RequestInit | undefined;
    const fetcher: typeof fetch = async (url, init) => {
      expect(url).toBe("/api/v1/realtime"); request = init;
      return new Response(stream([frame()]), { headers: { "Content-Type": "text/event-stream" } });
    };
    await connectRealtime({ organizationId: "org", signal: controller.signal, fetcher, onState: () => undefined, onSnapshot: (value) => { values.push(value); controller.abort(); } });
    expect(new Headers(request?.headers).get("X-Organization-ID")).toBe("org");
    expect(new Headers(request?.headers).get("Accept")).toBe("text/event-stream");
    expect(request?.credentials).toBe("include");
    expect(values).toEqual([snapshot]);
  });
  it("uses explicitly labelled JSON polling only when streaming is unsupported", async () => {
    const controller = new AbortController(); const states: string[] = []; const accepts: string[] = [];
    const fetcher: typeof fetch = async (_url, init) => {
      accepts.push(new Headers(init?.headers).get("Accept")!);
      return accepts.length === 1 ? new Response("", { status: 501 }) : Response.json(snapshot);
    };
    await connectRealtime({ organizationId: "org", signal: controller.signal, fetcher, onState: (value) => states.push(value), onSnapshot: () => { controller.abort(); } });
    expect(accepts).toEqual(["text/event-stream", "application/json"]);
    expect(states).toContain("polling"); expect(states).not.toContain("live");
  });
  it.each([401, 403])("stops on HTTP %s without automatic retries", async (status) => {
    const states: string[] = []; const onDenied = vi.fn();
    await connectRealtime({ organizationId: "org", signal: new AbortController().signal, fetcher: async () => new Response("", { status }), onState: (value) => states.push(value), onSnapshot: () => { throw new Error("must not receive data"); }, onDenied });
    expect(states.at(-1)).toBe("denied"); expect(onDenied).toHaveBeenCalledWith(status);
  });
});
