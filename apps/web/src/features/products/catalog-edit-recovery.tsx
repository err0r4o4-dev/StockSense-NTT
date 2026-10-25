import { useEffect, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest, list } from "../../lib/api";
import { Text } from "../../i18n/text";
import { DialogSubmit } from "../../ui/action-dialog";

type Resource = "products" | "suppliers" | "product-metadata";
export type EditAttempt<Input, RecordType> = { input: Input; original: RecordType; body: Record<string, unknown>; key: string; uncertain: boolean };
const membershipSchema = z.object({ items: z.array(z.object({ id: z.string().uuid(), role: z.string().optional() })).max(500) });
const lifecycleSchema = z.object({ lifecycle_version: z.number().int().safe().min(1) });
export const editAttemptKey = (org: string, resource: Resource, id: string) => ["catalog-edit-attempt", org, resource, id];

function catalogAuthority(snapshot: unknown, org: string) {
  const parsed = membershipSchema.safeParse(snapshot);
  if (!parsed.success || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length) return false;
  const role = parsed.data.items.find((item) => item.id === org)?.role;
  return role === "organization_admin" || role === "purchasing_manager";
}

export function useCatalogEditAccess(org: string, resource: Resource | "product-barcodes" | "product-units" | "product-categories", id: string, canWrite: boolean) {
  const client = useQueryClient();
  const denialKey = ["catalog-edit-access-denied", org, resource, id];
  const denial = useQuery({ queryKey: denialKey, initialData: false, queryFn: () => false, enabled: false, gcTime: Infinity });
  // The catalog workspace owns loading memberships. Observe its current snapshot, never infer authority from a prop alone.
  const memberships = useQuery({ queryKey: ["organizations"], queryFn: () => list("/organizations", ""), enabled: false });
  const canSubmit = () => {
    const current = client.getQueryState(["organizations"]);
    return Boolean(canWrite && org && !client.getQueryData(denialKey) && current?.status === "success" && current.fetchStatus === "idle" && catalogAuthority(current.data, org));
  };
  return {
    allowed: canWrite && !denial.data && memberships.isSuccess && memberships.fetchStatus === "idle" && catalogAuthority(memberships.data, org),
    checking: memberships.fetchStatus !== "idle", denied: denial.data, canSubmit,
    onDenied: () => { client.setQueryData(denialKey, true); void client.invalidateQueries({ queryKey: ["organizations"] }); },
    refresh: async () => {
      // Keep quarantine until an explicit fresh read succeeds, including a same-role membership response.
      try {
        const fresh = await client.fetchQuery({ queryKey: ["organizations"], queryFn: () => list("/organizations", ""), staleTime: 0 });
        if (catalogAuthority(fresh, org)) client.setQueryData(denialKey, false);
      } catch { /* Keep the failed membership state and quarantine visible. */ }
    },
  };
}

export function CatalogEditAccessNotice({ access }: { access: ReturnType<typeof useCatalogEditAccess> }) {
  return <div>
    <p role={access.checking ? "status" : undefined}>{access.checking ? <Text value="Checking catalog permissions…" /> : <Text value="Current catalog permission is required to edit these details." />}</p>
    {access.denied && <p role="alert"><Text value="The server denied this detail update. Refresh access before retrying." /></p>}
    <button type="button" disabled={access.checking} onClick={() => void access.refresh()}><Text value="Refresh detail update access" /></button>
  </div>;
}

export function useCatalogEditRecovery<Input, RecordType>({ organizationId, resource, id, record, canSubmit, canStart = canSubmit, onDenied, body, parse, onConfirmed, invalidate }: {
  organizationId: string; resource: Resource; id: string; record: RecordType;
  canSubmit: () => boolean; onDenied: () => void;
  canStart?: () => boolean;
  body: (input: Input, original: RecordType) => Record<string, unknown>;
  parse: (value: unknown, attempt: EditAttempt<Input, RecordType>) => RecordType | null;
  onConfirmed: (updated: RecordType) => void; invalidate: string[];
}) {
  const client = useQueryClient();
  const attemptKey = editAttemptKey(organizationId, resource, id);
  const mutationKey = ["catalog-edit", organizationId, resource, id];
  const detailKey = resource === "suppliers" ? "supplier" : "product";
  const endpoint = resource === "product-metadata" ? `/products/${encodeURIComponent(id)}/metadata` : `/${resource}/${encodeURIComponent(id)}`;
  // Session-memory only. Queries and mutation keys serialize observers across route/permission remounts.
  const recovery = useQuery<EditAttempt<Input, RecordType> | null>({ queryKey: attemptKey, queryFn: () => null, initialData: null, enabled: false, gcTime: Infinity });
  const [original] = useState(() => recovery.data?.original ?? record);
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const pending = useIsMutating({ mutationKey, exact: true });
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const clear = (current: EditAttempt<Input, RecordType>) => { if (client.getQueryData<EditAttempt<Input, RecordType> | null>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, null); };
  const retain = (current: EditAttempt<Input, RecordType>) => { if (client.getQueryData<EditAttempt<Input, RecordType> | null>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, { ...current, uncertain: true }); };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (current: EditAttempt<Input, RecordType>) => {
      if (!canSubmit() || (!current.uncertain && !canStart())) throw new Error("Current catalog permission and eligible detail are required.");
      const saved = parse(await apiRequest<unknown>(endpoint, { method: "PATCH", organizationId, body: current.body, idempotencyKey: current.key }), current);
      if (!saved) throw new Error("Unconfirmed catalog detail response.");
      return saved;
    },
    onSuccess: (saved, current) => {
      inFlight.current = false;
      if (mounted.current && canSubmit()) {
        clear(current);
        const liveLifecycle = lifecycleSchema.safeParse(client.getQueryData([detailKey, organizationId, id]));
        const savedLifecycle = lifecycleSchema.safeParse(saved);
        // A replay confirms the original edit, not the current lifecycle state.
        if (!liveLifecycle.success || (savedLifecycle.success && savedLifecycle.data.lifecycle_version >= liveLifecycle.data.lifecycle_version)) {
          client.setQueryData([detailKey, organizationId, id], saved);
        }
        onConfirmed(saved);
      } else retain(current);
      // A replay confirms the saved operation, while a new read supplies any later remote changes.
      for (const key of [detailKey, ...invalidate]) void client.invalidateQueries({ queryKey: [key, organizationId] });
    },
    onError: (error, current) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onDenied();
      const cached = client.getQueryData<EditAttempt<Input, RecordType> | null>(attemptKey);
      const uncertain = current.uncertain || (cached?.key === current.key && cached.uncertain);
      const rejected = !uncertain && error instanceof ApiError && ((error.status === 409 && error.code === "conflict") || (error.status === 422 && error.code === "validation_error"));
      if (rejected) clear(current); else retain(current);
    },
  });
  const send = (current: EditAttempt<Input, RecordType>) => {
    if (!mounted.current || inFlight.current || !canSubmit() || client.isMutating({ mutationKey, exact: true }) > 0) return;
    const cached = client.getQueryData<EditAttempt<Input, RecordType> | null>(attemptKey);
    if (cached && cached.key !== current.key) return;
    const next = { ...current, uncertain: current.uncertain || Boolean(cached?.uncertain) };
    inFlight.current = true;
    client.setQueryData(attemptKey, next);
    mutation.mutate(next);
  };
  const working = mutation.isPending || pending > 0;
  return {
    original, attempt: recovery.data, working, locked: Boolean(recovery.data) || working,
    uncertain: Boolean(recovery.data) && !working,
    error: mutation.error,
    canReload: !recovery.data && !working && mutation.error instanceof ApiError && mutation.error.status === 409,
    resetError: () => { if (!client.getQueryData(attemptKey) && client.isMutating({ mutationKey, exact: true }) === 0) mutation.reset(); },
    submit: (input: Input) => { if (!client.getQueryData(attemptKey) && canStart()) send({ input, original, body: body(input, original), key: crypto.randomUUID(), uncertain: false }); },
    retry: () => { const current = client.getQueryData<EditAttempt<Input, RecordType> | null>(attemptKey); if (current) send({ ...current, uncertain: true }); },
  };
}

export function CatalogEditRetry({ uncertain, retry }: { uncertain: boolean; retry: () => void }) {
  return uncertain ? <div>
    <p role="alert"><Text value="The detail update is unconfirmed. Retry the same update before discarding or reloading. Recovery remains in this session only; after a reload, inspect saved details before editing again." /></p>
    <DialogSubmit className="button" type="button" onClick={retry}><Text value="Retry same detail update" /></DialogSubmit>
  </div> : null;
}
