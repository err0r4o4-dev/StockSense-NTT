import { useEffect, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Text } from "../../i18n/text";
import { ApiError, apiRequest } from "../../lib/api";
import { ActionDialog, DialogLifecycle, DialogSubmit } from "../../ui/action-dialog";

type Resource = "products" | "suppliers";
type Action = "archive" | "restore";
type Attempt = { action: Action; expectedVersion: number; subject: string; key: string; uncertain: boolean };
const saved = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), name: z.string().min(1), archived_at: z.string().datetime({ offset: true }).nullable(), lifecycle_version: z.number().int().safe().min(1) });
const authority = z.object({ subject: z.string().refine((value) => Boolean(value.trim())), memberships: z.array(z.object({ organization_id: z.string().uuid(), role: z.string(), branch_ids: z.array(z.string().uuid()) })).max(500) }).refine((value) => new Set(value.memberships.map((item) => item.organization_id)).size === value.memberships.length);

function useLifecycleAccess(organizationId: string, resource: Resource, id: string) {
  const client = useQueryClient();
  const denialKey = ["catalog-lifecycle-denied", organizationId, resource, id];
  const denial = useQuery({ queryKey: denialKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity });
  const identity = useQuery({ queryKey: ["me"], queryFn: ({ signal }) => apiRequest<unknown>("/me", { signal }), enabled: Boolean(organizationId), retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, notifyOnChangeProps: "all" });
  const current = () => {
    const state = client.getQueryState(["me"]);
    if (!organizationId || client.getQueryData<number>(denialKey) || state?.status !== "success" || state.fetchStatus !== "idle") return undefined;
    const parsed = authority.safeParse(state.data);
    if (!parsed.success) return undefined;
    const member = parsed.data.memberships.find((item) => item.organization_id === organizationId);
    return member?.role === "organization_admin" || member?.role === "purchasing_manager" ? parsed.data.subject : undefined;
  };
  const refreshSequence = useRef(0);
  return {
    current, allowed: Boolean(current()), denied: denial.data > 0, checking: identity.isPending || identity.fetchStatus !== "idle",
    canSubmit: (subject?: string) => { const actor = current(); return Boolean(actor && (!subject || actor === subject)); },
    onDenied: () => client.setQueryData<number>(denialKey, (value = 0) => value + 1),
    refresh: async () => {
      const sequence = ++refreshSequence.current;
      const generation = client.getQueryData<number>(denialKey);
      const before = authority.safeParse(client.getQueryData(["me"]));
      try {
        const snapshot = await apiRequest<unknown>("/me");
        const fresh = authority.parse(snapshot);
        const live = authority.safeParse(client.getQueryData(["me"]));
        if (sequence === refreshSequence.current && client.getQueryData<number>(denialKey) === generation
          && (!before.success || before.data.subject === fresh.subject) && (!live.success || live.data.subject === fresh.subject)
          && fresh.memberships.some((item) => item.organization_id === organizationId && (item.role === "organization_admin" || item.role === "purchasing_manager"))) {
          client.setQueryData(["me"], snapshot);
          client.setQueryData(denialKey, 0);
        }
      } catch { /* Retain denied access without putting SessionGate into an error state. */ }
    },
  };
}

const readable = () => true;
export function CatalogLifecycleAction({ organizationId, resource, id, archived, version, readReady = readable }: { organizationId: string; resource: Resource; id: string; archived: boolean; version?: number; readReady?: () => boolean }) {
  if (version === undefined) return <td />;
  return <LifecycleAction organizationId={organizationId} resource={resource} id={id} archived={archived} version={version} readReady={readReady} />;
}

function LifecycleAction({ organizationId, resource, id, archived, version, readReady }: { organizationId: string; resource: Resource; id: string; archived: boolean; version: number; readReady: () => boolean }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const client = useQueryClient();
  const access = useLifecycleAccess(organizationId, resource, id);
  const attemptKey = ["catalog-lifecycle-attempt", organizationId, resource, id];
  const mutationKey = ["catalog-lifecycle", organizationId, resource, id];
  const recovery = useQuery<Attempt | null>({ queryKey: attemptKey, queryFn: () => null, initialData: null, enabled: false, gcTime: Infinity });
  const pending = useIsMutating({ mutationKey, exact: true });
  const mounted = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const clear = (current: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, null); };
  const retain = (current: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, { ...current, uncertain: true }); };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (current: Attempt) => {
      if (!readReady() || !access.canSubmit(current.subject)) throw new Error("Current catalog permission and readable record are required.");
      const value = saved.parse(await apiRequest<unknown>(`/${resource}/${encodeURIComponent(id)}/${current.action}`, { method: "POST", body: { expected_version: current.expectedVersion }, organizationId, idempotencyKey: current.key }));
      if (value.id !== id || value.organization_id !== organizationId || value.archived_at === null !== (current.action === "restore") || value.lifecycle_version !== current.expectedVersion + 1) throw new Error("Unconfirmed catalog lifecycle response.");
      return value;
    },
    onSuccess: (_value, current) => {
      inFlight.current = false;
      if (mounted.current && readReady() && access.canSubmit(current.subject)) { clear(current); setConfirmed(true); } else { retain(current); setConfirmed(false); }
      for (const key of [resource, resource === "products" ? "product" : "supplier", "recommendations", "supplier-products"]) void client.invalidateQueries({ queryKey: [key, organizationId] });
    },
    onError: (error, current) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) access.onDenied();
      const cached = client.getQueryData<Attempt | null>(attemptKey);
      const uncertain = current.uncertain || (cached?.key === current.key && cached.uncertain);
      const rejected = !uncertain && error instanceof ApiError && ((error.status === 409 && error.code === "conflict") || (error.status === 422 && error.code === "validation_error"));
      if (rejected) clear(current); else retain(current);
    },
  });
  const attempt = recovery.data;
  const working = mutation.isPending || pending > 0;
  const expected = attempt?.expectedVersion ?? version;
  const action: Action = archived ? "restore" : "archive";
  const submit = (current: Attempt) => {
    if (!mounted.current || inFlight.current || !readReady() || !access.canSubmit(current.subject) || client.isMutating({ mutationKey, exact: true }) > 0) return;
    const cached = client.getQueryData<Attempt | null>(attemptKey);
    if (cached && cached.key !== current.key) return;
    const next = { ...current, uncertain: current.uncertain || Boolean(cached?.uncertain) };
    setConfirmed(false);
    inFlight.current = true;
    client.setQueryData(attemptKey, next);
    mutation.mutate(next);
  };
  return <td>
    {access.allowed && !attempt && <button type="button" className="secondary-button" disabled={working || !readReady()} onClick={() => setConfirmOpen(true)}>{action === "archive" ? <Text value="Archive" /> : <Text value="Restore" />}</button>}
    <ActionDialog title={action === "archive" ? "Archive catalog record" : "Restore catalog record"} size="small" open={confirmOpen} onOpenChange={setConfirmOpen}>
      <LifecycleConfirmation action={action} working={working} confirmed={confirmed} uncertain={Boolean(attempt) && !working} allowed={attempt ? access.canSubmit(attempt.subject) : access.allowed} readReady={readReady()} onConfirm={() => { if (attempt) submit({ ...attempt, uncertain: true }); else { const subject = access.current(); if (subject) submit({ action, subject, expectedVersion: expected, key: crypto.randomUUID(), uncertain: false }); } }} />
    </ActionDialog>
    {!access.allowed && access.denied && <div><p role="alert"><Text value="Current catalog permission is required to change lifecycle state." /></p><button type="button" disabled={access.checking} onClick={() => void access.refresh()}><Text value="Refresh lifecycle access" /></button></div>}
    {attempt && !confirmOpen && <button type="button" className="secondary-button" disabled={working || !readReady() || !access.canSubmit(attempt.subject)} onClick={() => setConfirmOpen(true)}><Text value="Retry lifecycle request" /></button>}
    {mutation.isError && !attempt && <p role="alert"><Text value="The server rejected this lifecycle change. Refresh the catalog record before trying again." /></p>}
  </td>;
}

function LifecycleConfirmation({ action, working, confirmed, uncertain, allowed, readReady, onConfirm }: { action: Action; working: boolean; confirmed: boolean; uncertain: boolean; allowed: boolean; readReady: boolean; onConfirm: () => void }) {
  return <section>
    <DialogLifecycle dirty={false} busy={working} uncertain={uncertain} success={confirmed} successMessage="Catalog lifecycle change confirmed." />
    <p><Text value={action === "archive" ? "Archiving hides this record from active catalog workflows while retaining its history." : "Restoring makes this record available in active catalog workflows again."} /></p>
    {uncertain && <p role="alert"><Text value="The lifecycle outcome is unconfirmed. Retry the same request before changing catalog state." /></p>}
    <DialogSubmit type="button" className={action === "archive" ? "button button-danger" : "button"} disabled={working || !allowed || !readReady} onClick={onConfirm}><Text value={uncertain ? "Retry lifecycle request" : action === "archive" ? "Confirm archive" : "Confirm restore"} /></DialogSubmit>
  </section>;
}
