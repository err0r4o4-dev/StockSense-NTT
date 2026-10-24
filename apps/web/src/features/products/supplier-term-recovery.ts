import { useEffect, useRef } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest, list } from "../../lib/api";
import { persistedSupplierTerms } from "./supplier-terms-contract";

export type SupplierTermsDraft = { product_id: string; unit_cost_minor: string; moq_milli: string; pack_milli: string };
type TermSnapshot = { id: string; supplier_id: string; product_id: string; product_name: string; sku: string; unit_cost_minor: number; moq_milli: number; pack_milli: number };
type TermsBody = { supplier_id: string; product_id: string; unit_cost_minor: number; moq_milli: number; pack_milli: number };
type Attempt = { input: SupplierTermsDraft; body: TermsBody; term: TermSnapshot | null; key: string; uncertain: boolean };
export const supplierTermAttemptKey = (organizationId: string, supplierID: string) => ["supplier-term-attempt", organizationId, supplierID];
const membershipsSchema = z.object({ items: z.array(z.object({ id: z.string().uuid(), role: z.string().optional() })).max(500) });
function hasAuthority(snapshot: unknown, organizationId: string) {
  const result = membershipsSchema.safeParse(snapshot);
  if (!result.success || new Set(result.data.items.map((item) => item.id)).size !== result.data.items.length) return false;
  const role = result.data.items.find((item) => item.id === organizationId)?.role;
  return role === "organization_admin" || role === "purchasing_manager";
}

export function useSupplierTermAttempt(organizationId: string, supplierID: string) {
  return useQuery<Attempt | null>({ queryKey: supplierTermAttemptKey(organizationId, supplierID), queryFn: () => null, initialData: null, enabled: false, gcTime: Infinity });
}

export function useSupplierTermsRecovery({ organizationId, supplierID, canWrite, term, readReady, canStart, onConfirmed }: { organizationId: string; supplierID: string; canWrite: boolean; term: TermSnapshot | null; readReady: () => boolean; canStart: (productID: string) => boolean; onConfirmed: () => void }) {
  const client = useQueryClient();
  const attemptKey = supplierTermAttemptKey(organizationId, supplierID);
  const mutationKey = ["supplier-term-save", organizationId, supplierID];
  const denialKey = ["supplier-term-access-denied", organizationId, supplierID];
  const recovery = useSupplierTermAttempt(organizationId, supplierID);
  const denial = useQuery({ queryKey: denialKey, initialData: false, queryFn: () => false, enabled: false, gcTime: Infinity });
  const memberships = useQuery({ queryKey: ["organizations"], queryFn: () => list("/organizations", ""), enabled: false });
  const canSubmit = () => {
    const state = client.getQueryState(["organizations"]);
    return Boolean(canWrite && organizationId && !client.getQueryData(denialKey) && state?.status === "success" && state.fetchStatus === "idle" && hasAuthority(state.data, organizationId));
  };
  const pending = useIsMutating({ mutationKey, exact: true });
  const mounted = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const clear = (attempt: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === attempt.key) client.setQueryData(attemptKey, null); };
  const retain = (attempt: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === attempt.key) client.setQueryData(attemptKey, { ...attempt, uncertain: true }); };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (attempt: Attempt) => {
      if (!readReady() || !canSubmit() || (!attempt.uncertain && !canStart(attempt.body.product_id))) throw new Error("Current supplier terms permission and eligible data are required.");
      const saved = persistedSupplierTerms.safeParse(await apiRequest<unknown>("/supplier-products", { method: "POST", organizationId, body: attempt.body, idempotencyKey: attempt.key }));
      if (!saved.success || saved.data.organization_id !== organizationId || saved.data.id !== attempt.body.product_id || Object.entries(attempt.body).some(([key, value]) => saved.data[key as keyof typeof saved.data] !== value)) throw new Error("Unconfirmed supplier terms response.");
    },
    onSuccess: (_saved, attempt) => {
      inFlight.current = false;
      if (mounted.current && readReady() && canSubmit()) { clear(attempt); onConfirmed(); } else retain(attempt);
      void client.invalidateQueries({ queryKey: ["supplier-products", organizationId, supplierID] });
      void client.invalidateQueries({ queryKey: ["recommendations", organizationId] });
    },
    onError: (error, attempt) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) { client.setQueryData(denialKey, true); void client.invalidateQueries({ queryKey: ["organizations"] }); }
      const cached = client.getQueryData<Attempt | null>(attemptKey);
      const uncertain = attempt.uncertain || (cached?.key === attempt.key && cached.uncertain);
      const rejected = !uncertain && error instanceof ApiError && ((error.status === 409 && error.code === "conflict") || (error.status === 422 && error.code === "validation_error"));
      if (rejected) clear(attempt); else retain(attempt);
    },
  });
  const send = (attempt: Attempt) => {
    if (!mounted.current || inFlight.current || !readReady() || !canSubmit() || client.isMutating({ mutationKey, exact: true }) > 0) return;
    const cached = client.getQueryData<Attempt | null>(attemptKey);
    if (cached && cached.key !== attempt.key) return;
    const current = { ...attempt, uncertain: attempt.uncertain || Boolean(cached?.uncertain) };
    if (!current.uncertain && !canStart(current.body.product_id)) return;
    inFlight.current = true;
    client.setQueryData(attemptKey, current);
    mutation.mutate(current);
  };
  const working = mutation.isPending || pending > 0;
  return {
    attempt: recovery.data, working, locked: Boolean(recovery.data) || working,
    uncertain: Boolean(recovery.data) && !working, error: mutation.error,
    allowed: canWrite && !denial.data && memberships.isSuccess && memberships.fetchStatus === "idle" && hasAuthority(memberships.data, organizationId),
    checking: memberships.fetchStatus !== "idle", denied: denial.data,
    submit: (input: SupplierTermsDraft) => {
      if (!client.getQueryData(attemptKey) && canStart(input.product_id)) send({ input: { ...input }, body: { supplier_id: supplierID, product_id: input.product_id, unit_cost_minor: Number(input.unit_cost_minor), moq_milli: Number(input.moq_milli), pack_milli: Number(input.pack_milli) }, term: term ? { ...term } : null, key: crypto.randomUUID(), uncertain: false });
    },
    retry: () => { const attempt = client.getQueryData<Attempt | null>(attemptKey); if (attempt) send({ ...attempt, uncertain: true }); },
    refreshAccess: async () => {
      try {
        const fresh = await client.fetchQuery({ queryKey: ["organizations"], queryFn: () => list("/organizations", ""), staleTime: 0 });
        if (hasAuthority(fresh, organizationId)) client.setQueryData(denialKey, false);
      } catch { /* Keep quarantine and retained attempt. */ }
    },
  };
}
