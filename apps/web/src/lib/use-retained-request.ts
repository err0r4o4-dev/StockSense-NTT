import { useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiRequest } from "./api";

type Write = { path: string; method: "POST" | "PATCH"; body: unknown; organizationId: string; key: string; uncertain: boolean; pending?: boolean };

/** Retain the exact request across concealment/remount until the server confirms it. */
export function useRetainedRequest(scope: readonly unknown[]) {
  const client = useQueryClient();
  const queryKey = ["retained-action-request", ...scope];
  const cached = useQuery<Write | null>({ queryKey, queryFn: () => null, initialData: null, enabled: false, gcTime: Infinity });
  const sending = useRef(false);
  const request = async <T,>(path: string, options: { method: "POST" | "PATCH"; body: unknown; organizationId: string }): Promise<T> => {
    if (sending.current || client.getQueryData<Write | null>(queryKey)?.pending) throw new Error("A request is already being confirmed.");
    const original = client.getQueryData<Write | null>(queryKey) ?? { path, ...options, body: structuredClone(options.body), key: crypto.randomUUID(), uncertain: false };
    sending.current = true;
    client.setQueryData(queryKey, { ...original, pending: true });
    try {
      const result = await apiRequest<T>(original.path, { method: original.method, body: original.body, organizationId: original.organizationId, idempotencyKey: original.key });
      client.setQueryData(queryKey, null);
      return result;
    } catch (error) {
      const rejected = !original.uncertain && error instanceof ApiError && ((error.status === 409 && error.code === "conflict") || (error.status === 422 && error.code === "validation_error"));
      client.setQueryData(queryKey, rejected ? null : { ...original, pending: false, uncertain: true });
      throw error;
    } finally { sending.current = false; }
  };
  return { request, locked: Boolean(cached.data), pending: Boolean(cached.data?.pending), uncertain: Boolean(cached.data?.uncertain) };
}
