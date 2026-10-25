import { apiRequest } from "../../lib/api";

/** Bound scope probes independently of the long-lived workspace connection. */
export async function readCurrentAccess(signal: AbortSignal): Promise<[unknown, unknown]> {
  const probe = new AbortController();
  const abort = () => probe.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 10_000);
  try {
    if (signal.aborted) probe.abort();
    return await Promise.all([
      apiRequest<unknown>("/me", { signal: probe.signal }),
      apiRequest<unknown>("/organizations", { signal: probe.signal }),
    ]);
  } finally {
    clearTimeout(timer); signal.removeEventListener("abort", abort); probe.abort();
  }
}
