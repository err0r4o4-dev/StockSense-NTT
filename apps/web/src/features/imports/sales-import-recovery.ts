import { useEffect, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest, list } from "../../lib/api";
import type { SalesRow } from "./csv";

const roles = z.enum(["organization_admin", "purchasing_manager", "branch_manager", "inventory_operator", "viewer"]);
const identitySchema = z.object({ subject: z.string().min(1).refine((value) => Boolean(value.trim())), memberships: z.array(z.object({
  organization_id: z.string().uuid(), id: z.string().uuid().optional(), role: roles, branch_ids: z.array(z.string().uuid()).max(500),
})).max(500) }).refine((value) => new Set(value.memberships.map((item) => item.organization_id)).size === value.memberships.length
  && value.memberships.every((item) => (!item.id || item.id === item.organization_id) && new Set(item.branch_ids).size === item.branch_ids.length));
const organizationsSchema = z.object({ items: z.array(z.object({ id: z.string().uuid(), role: roles.optional() })).max(500) })
  .refine((value) => new Set(value.items.map((item) => item.id)).size === value.items.length);
const resultSchema = z.object({ id: z.string().uuid(), inserted: z.number().int().safe().nonnegative(), duplicates: z.number().int().safe().nonnegative() });
type ImportResult = z.infer<typeof resultSchema>;
type ImportBody = { source: string; rows: SalesRow[] };
type Attempt = { body: ImportBody; subject: string; key: string; uncertain: boolean };

function authority(identity: unknown, organizations: unknown, organizationId: string) {
  const me = identitySchema.safeParse(identity);
  const directory = organizationsSchema.safeParse(organizations);
  if (!me.success || !directory.success) return undefined;
  const membership = me.data.memberships.find((item) => item.organization_id === organizationId);
  const role = directory.data.items.find((item) => item.id === organizationId)?.role;
  return membership && role === membership.role && ["organization_admin", "branch_manager", "inventory_operator"].includes(role)
    ? { subject: me.data.subject, branches: membership.branch_ids } : undefined;
}

export function useSalesImportRecovery(organizationId: string, onConfirmed: () => void) {
  const client = useQueryClient();
  const attemptKey = ["sales-import-attempt", organizationId];
  const denialKey = ["sales-import-access-denied", organizationId];
  const mutationKey = ["sales-import-save", organizationId];
  const recovery = useQuery<Attempt | null>({ queryKey: attemptKey, queryFn: () => null, initialData: null, enabled: false, gcTime: Infinity });
  const denial = useQuery({ queryKey: denialKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity });
  const me = useQuery({ queryKey: ["me"], queryFn: ({ signal }) => apiRequest<unknown>("/me", { signal }), enabled: false });
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list("/organizations", ""), enabled: false });
  const pending = useIsMutating({ mutationKey, exact: true });
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const refreshSequence = useRef(0);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => {
    if (!organizationId || (client.getQueryData<number>(denialKey) ?? 0) > 0) return undefined;
    const identity = client.getQueryState(["me"]);
    const directory = client.getQueryState(["organizations"]);
    if (identity?.status !== "success" || identity.fetchStatus !== "idle" || directory?.status !== "success" || directory.fetchStatus !== "idle") return undefined;
    return authority(identity.data, directory.data, organizationId);
  };
  const permits = (attempt: Pick<Attempt, "subject" | "body">) => {
    const access = current();
    return Boolean(access && access.subject === attempt.subject && attempt.body.rows.length > 0
      && attempt.body.rows.every((row) => access.branches.length === 0 || access.branches.includes(row.branch_id)));
  };
  const clear = (attempt: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === attempt.key) client.setQueryData(attemptKey, null); };
  const retain = (attempt: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === attempt.key) client.setQueryData(attemptKey, { ...attempt, uncertain: true }); };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (attempt: Attempt) => {
      if (!permits(attempt)) throw new Error("Current import permission is required.");
      const result = resultSchema.safeParse(await apiRequest<unknown>("/sales/import", { method: "POST", organizationId, body: attempt.body, idempotencyKey: attempt.key }));
      if (!result.success || result.data.inserted + result.data.duplicates !== attempt.body.rows.length) throw new Error("Unconfirmed import response. Retry the original import to reconcile its saved result.");
      return result.data;
    },
    onSuccess: (_result: ImportResult, attempt) => {
      inFlight.current = false;
      if (mounted.current && permits(attempt)) { clear(attempt); onConfirmed(); } else retain(attempt);
      for (const resource of ["imports", "forecasts", "risks", "recommendations"]) void client.invalidateQueries({ queryKey: [resource, organizationId] });
    },
    onError: (error, attempt) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        client.setQueryData<number>(denialKey, (value = 0) => value + 1);
        void client.invalidateQueries({ queryKey: ["organizations"] });
      }
      const cached = client.getQueryData<Attempt | null>(attemptKey);
      const uncertain = attempt.uncertain || (cached?.key === attempt.key && cached.uncertain);
      const rejected = !uncertain && error instanceof ApiError && ((error.status === 409 && error.code === "conflict") || (error.status === 422 && error.code === "validation_error"));
      if (rejected) clear(attempt); else retain(attempt);
    },
  });
  const send = (attempt: Attempt) => {
    if (!mounted.current || inFlight.current || client.isMutating({ mutationKey, exact: true }) > 0 || !permits(attempt)) return;
    const cached = client.getQueryData<Attempt | null>(attemptKey);
    if (cached && cached.key !== attempt.key) return;
    const original = { ...attempt, uncertain: attempt.uncertain || Boolean(cached?.uncertain) };
    inFlight.current = true;
    client.setQueryData(attemptKey, original);
    mutation.mutate(original);
  };
  const live = current();
  const working = mutation.isPending || pending > 0;
  const attempt = recovery.data;
  const identity = identitySchema.safeParse(client.getQueryData(["me"]));
  const sameSubject = !attempt || identity.success && identity.data.subject === attempt.subject;
  return {
    attempt: sameSubject ? attempt : null, working, locked: Boolean(attempt) || working,
    allowed: Boolean(live && sameSubject && (!attempt || permits(attempt))), denied: denial.data > 0,
    checking: refreshing || me.isPending || me.fetchStatus !== "idle" || organizations.fetchStatus !== "idle",
    error: mutation.error, result: !attempt && mutation.isSuccess && mutation.variables && permits(mutation.variables) ? mutation.data : undefined,
    current,
    submit: (body: ImportBody, subject: string) => {
      if (!client.getQueryData(attemptKey)) send({ body: { source: body.source, rows: body.rows.map((row) => ({ ...row })) }, subject, key: crypto.randomUUID(), uncertain: false });
    },
    retry: () => { const original = client.getQueryData<Attempt | null>(attemptKey); if (original) send({ ...original, uncertain: true }); },
    refreshAccess: async () => {
      const sequence = ++refreshSequence.current;
      const generation = client.getQueryData<number>(denialKey);
      const before = identitySchema.safeParse(client.getQueryData(["me"]));
      const original = client.getQueryData<Attempt | null>(attemptKey);
      setRefreshing(true);
      try {
        const [fresh, directory] = await Promise.all([apiRequest<unknown>("/me"), list("/organizations", "")]);
        const access = authority(fresh, directory, organizationId);
        const liveIdentity = identitySchema.safeParse(client.getQueryData(["me"]));
        if (access && before.success && liveIdentity.success && access.subject === before.data.subject && access.subject === liveIdentity.data.subject
          && (!original || original.subject === access.subject && original.body.rows.every((row) => access.branches.length === 0 || access.branches.includes(row.branch_id)))
          && sequence === refreshSequence.current && client.getQueryData<number>(denialKey) === generation) {
          client.setQueryData(["me"], fresh);
          client.setQueryData(["organizations"], directory);
          client.setQueryData(denialKey, 0);
        }
      } catch { /* Keep denial and the original attempt after an unavailable permission read. */ }
      finally { if (mounted.current && sequence === refreshSequence.current) setRefreshing(false); }
    },
  };
}
