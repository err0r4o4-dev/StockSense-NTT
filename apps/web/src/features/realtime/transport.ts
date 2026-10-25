export type RevisionSnapshot = { revision: string; scope: string };
import { ApiError } from "../../lib/api";
export type ConnectionState = "connecting" | "live" | "polling" | "reconnecting" | "denied";
type Options = { organizationId: string; signal: AbortSignal; fetcher?: typeof fetch; onState: (state: ConnectionState) => void; onSnapshot: (snapshot: RevisionSnapshot, resync: boolean) => void; onDenied?: (status: number) => void };

function snapshot(value: unknown): RevisionSnapshot {
  if (!value || typeof value !== "object" || !("revision" in value) || !("scope" in value)
    || typeof value.revision !== "string" || typeof value.scope !== "string"
    || !/^[a-f0-9]{64}$/.test(value.revision) || !/^[a-f0-9]{64}$/.test(value.scope)) throw new Error("Invalid live data response");
  return { revision: value.revision, scope: value.scope };
}

export async function readRevisionStream(body: ReadableStream<Uint8Array>, onSnapshot: (snapshot: RevisionSnapshot) => void, signal: AbortSignal): Promise<void> {
  const reader = body.getReader(); const decoder = new TextDecoder("utf-8", { fatal: true });
  let pending = ""; let received = false;
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    while (!signal.aborted) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const part = await Promise.race([
        reader.read(),
        new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { abort(); reject(new Error("Live data heartbeat timed out")); }, 10_000); }),
      ]).finally(() => clearTimeout(timer));
      if (signal.aborted) return;
      pending += decoder.decode(part.value, { stream: !part.done });
      // Keep a trailing CR until the next chunk so CRLF split across reads stays intact.
      pending = pending.replace(/\r\n/g, "\n").replace(/\r(?!$)/g, "\n");
      let end: number;
      while ((end = pending.indexOf("\n\n")) !== -1) {
        const raw = pending.slice(0, end); pending = pending.slice(end + 2);
        if (raw.length > 16_384) throw new Error("Live data frame is too large");
        let event = "message"; const data: string[] = [];
        for (const line of raw.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trimStart();
          if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        if (event === "revision") { onSnapshot(snapshot(JSON.parse(data.join("\n")))); received = true; }
        else if (event === "access-denied") {
          const denied = JSON.parse(data.join("\n")) as { status?: unknown };
          if (denied.status !== 401 && denied.status !== 403) throw new Error("Invalid access status");
          throw new ApiError("forbidden", "Live data access is unavailable", denied.status);
        }
      }
      if (pending.length > 16_384) throw new Error("Live data frame is too large");
      if (part.done) {
        if (pending.trim() || !received) throw new Error("Incomplete live data stream");
        return;
      }
    }
  } finally {
    signal.removeEventListener("abort", abort);
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function readRevisionJSON(body: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<RevisionSnapshot> {
  const reader = body.getReader(); const decoder = new TextDecoder("utf-8", { fatal: true });
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", abort, { once: true });
  let bytes = 0; let text = "";
  try {
    while (!signal.aborted) {
      const part = await reader.read();
      if (signal.aborted) break;
      bytes += part.value?.byteLength ?? 0;
      if (bytes > 16_384) throw new Error("Live data response is too large");
      text += decoder.decode(part.value, { stream: !part.done });
      if (part.done) return snapshot(JSON.parse(text));
    }
    throw new DOMException("Aborted", "AbortError");
  } finally {
    signal.removeEventListener("abort", abort); await reader.cancel().catch(() => undefined); reader.releaseLock();
  }
}

function delay(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) { resolve(); return; }
    const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
    const timer = setTimeout(done, milliseconds);
    signal.addEventListener("abort", done, { once: true });
  });
}

export async function connectRealtime({ organizationId, signal, fetcher = fetch, onState, onSnapshot, onDenied }: Options): Promise<void> {
  let polling = false; let failures = 0; let resync = true;
  while (!signal.aborted) {
    const request = new AbortController();
    const abort = () => request.abort(); signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 28_000);
    try {
      onState(failures ? "reconnecting" : "connecting");
      const response = await fetcher("/api/v1/realtime", {
        credentials: "include", cache: "no-store", signal: request.signal,
        headers: { Accept: polling ? "application/json" : "text/event-stream", "X-Organization-ID": organizationId },
      });
      if (signal.aborted) return;
      if (response.status === 501 && !polling) { polling = true; await response.body?.cancel(); continue; }
      if (!response.ok) throw new ApiError("realtime_unavailable", "Live data is unavailable", response.status);
      const receive = (value: RevisionSnapshot) => {
        if (signal.aborted) return;
        failures = 0; onState(polling ? "polling" : "live"); onSnapshot(value, resync); resync = false;
      };
      if (polling) {
        if (Number(response.headers.get("content-length")) > 16_384) throw new Error("Live data response is too large");
        if (!response.body) throw new Error("Live data response is empty");
        receive(await readRevisionJSON(response.body, request.signal));
      } else {
        if (!response.headers.get("content-type")?.startsWith("text/event-stream") || !response.body) throw new Error("Live data streaming is unavailable");
        await readRevisionStream(response.body, receive, request.signal);
        if (request.signal.aborted && !signal.aborted) throw new Error("Live data request timed out");
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && [401, 403].includes(error.status)) { onState("denied"); onDenied?.(error.status); return; }
      failures++; resync = true; onState("reconnecting");
    } finally {
      clearTimeout(timer); signal.removeEventListener("abort", abort); request.abort();
    }
    await delay(failures ? Math.min(30_000, 1000 * 2 ** Math.min(failures - 1, 5)) : polling ? 5000 : 250, signal);
  }
}
