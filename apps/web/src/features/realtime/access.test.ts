import { afterEach, expect, it, vi } from "vitest";
import { readCurrentAccess } from "./access";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("aborts both hanging scope probes after ten seconds so recovery can retry", async () => {
  vi.useFakeTimers(); const signals: AbortSignal[] = [];
  vi.stubGlobal("fetch", (_url: string, options: RequestInit) => new Promise((_resolve, reject) => {
    const signal = options.signal!; signals.push(signal);
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  }));
  const pending = readCurrentAccess(new AbortController().signal);
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await vi.advanceTimersByTimeAsync(10_000); await rejected;
  expect(signals).toHaveLength(2); expect(signals.every((signal) => signal.aborted)).toBe(true);
});

it("cancels scope probes when their workspace is disposed", async () => {
  const lifetime = new AbortController(); const signals: AbortSignal[] = [];
  vi.stubGlobal("fetch", (_url: string, options: RequestInit) => new Promise((_resolve, reject) => {
    const signal = options.signal!; signals.push(signal);
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  }));
  const pending = readCurrentAccess(lifetime.signal);
  lifetime.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(signals.every((signal) => signal.aborted)).toBe(true);
});
