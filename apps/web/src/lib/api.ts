export class ApiError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number) { super(message); }
}

type RequestOptions = Omit<RequestInit, "body" | "headers"> & { body?: unknown; organizationId?: string; idempotencyKey?: string; fetcher?: typeof fetch };

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, organizationId, idempotencyKey, fetcher = fetch, method = "GET", ...init } = options;
  const headers = new Headers({ Accept: "application/json" });
  if (organizationId) headers.set("X-Organization-ID", organizationId);
  if (method !== "GET" && method !== "HEAD") headers.set("Idempotency-Key", idempotencyKey ?? crypto.randomUUID());
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetcher(`/api/v1${path}`, { ...init, method, credentials: "include", headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: { code?: string; message?: string } };
    throw new ApiError(payload.error?.code ?? "request_failed", payload.error?.message ?? "The request could not be completed.", response.status);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const list = <T>(path: string, organizationId: string) => apiRequest<{ items: T[] }>(path, { organizationId });
