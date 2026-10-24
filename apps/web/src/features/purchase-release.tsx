import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "../ui/action-dialog";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { InfoDetails } from "../ui/info-details";
import { useEffect, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../app";
import { ApiError, apiRequest, list } from "../lib/api";

const inputSchema = z.object({ id: z.string().uuid("Enter a UUID from a saved resource.") });
const resultSchema = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), status: z.literal("released"), created_at: z.string().datetime({ offset: true }) });
type Input = z.input<typeof inputSchema>;
type Attempt = { input: Input; key: string; uncertain: boolean };

function ReleaseAccess({ organizationId, documentId }: { organizationId: string; documentId?: string }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const denialKey = ["purchase-release-access-denied", organizationId];
  const denial = useQuery({ queryKey: denialKey, queryFn: () => false, initialData: false, enabled: false, gcTime: Infinity });
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", ""), retry: false });
  const canRelease = () => {
    const current = client.getQueryState(["organizations"]);
    const membership = client.getQueryData<{ items?: Array<{ id: string; role?: string }> }>(["organizations"]);
    const role = membership?.items?.find((item) => item.id === organizationId)?.role;
    return Boolean(organizationId && !client.getQueryData(denialKey) && current?.status === "success" && current.fetchStatus === "idle" && (role === "organization_admin" || role === "purchasing_manager"));
  };
  const role = organizations.data?.items.find((item) => item.id === organizationId)?.role;
  const allowed = Boolean(organizationId && !denial.data && organizations.isSuccess && organizations.fetchStatus === "idle" && (role === "organization_admin" || role === "purchasing_manager"));
  if (allowed) return <ReleaseForm organizationId={organizationId} documentId={documentId} canRelease={canRelease} onDenied={() => { client.setQueryData(denialKey, true); void client.invalidateQueries({ queryKey: ["organizations"] }); }} />;
  return <section className="panel" aria-label={tr("Purchase release access")}>
    <h2><Text value="Release order" /></h2>
    <p role={organizations.fetchStatus !== "idle" ? "status" : undefined}>{organizations.fetchStatus !== "idle" ? tr("Checking current purchase access…") : tr("Current purchase permission is required to release orders. Saved approvals remain read-only.")}</p>
    {denial.data && <p className="form-error" role="alert"><Text value="The server denied release. Refresh your access and check the document branch before retrying." /></p>}
    <button className="secondary-button" disabled={organizations.fetchStatus !== "idle"} onClick={() => { client.setQueryData(denialKey, false); void client.invalidateQueries({ queryKey: ["organizations"] }); }}><Text value="Refresh purchase access" /></button>
  </section>;
}

function ReleaseForm({ organizationId, documentId, canRelease, onDenied }: { organizationId: string; documentId?: string; canRelease: () => boolean; onDenied: () => void }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const attemptKey = ["purchase-release-attempt", organizationId];
  const mutationKey = ["purchase-release", organizationId];
  const [attempt, setAttempt] = useState<Attempt | null>(() => { const recovered = client.getQueryData<Attempt>(attemptKey); return recovered ? { ...recovered, uncertain: true } : null; });
  const form = useForm<Input>({ resolver: zodResolver(inputSchema), defaultValues: attempt?.input ?? { id: documentId ?? "" } });
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const pendingWrites = useIsMutating({ mutationKey, exact: true });
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const clearAttempt = (current: Attempt) => { if (client.getQueryData<Attempt>(attemptKey)?.key === current.key) client.removeQueries({ queryKey: attemptKey, exact: true }); if (mounted.current) setAttempt(null); };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (current: Attempt) => {
      if (!canRelease()) throw new Error("Current purchase permission is required to release.");
      const parsed = resultSchema.safeParse(await apiRequest<unknown>(`/purchase-orders/${current.input.id}/release`, { method: "POST", body: {}, organizationId, idempotencyKey: current.key }));
      if (!parsed.success || parsed.data.id !== current.input.id || parsed.data.organization_id !== organizationId) throw new Error("Unconfirmed release response.");
      return parsed.data;
    },
    onSuccess: (_result, current) => { inFlight.current = false; if (mounted.current) { clearAttempt(current); form.reset({ id: documentId ?? "" }); } else if (client.getQueryData<Attempt>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, { ...current, uncertain: true }); void client.invalidateQueries({ queryKey: ["purchase-orders", organizationId] }); void client.invalidateQueries({ queryKey: ["approvals", organizationId] }); },
    onError: (error, current) => { inFlight.current = false; if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onDenied(); const cached = client.getQueryData<Attempt>(attemptKey); const priorUncertainty = current.uncertain || (cached?.key === current.key && cached.uncertain); const rejected = !priorUncertainty && error instanceof ApiError && ((error.status === 422 && error.code === "validation_error") || (error.status === 409 && error.code === "conflict")); if (rejected) clearAttempt(current); else { const retained = { ...current, uncertain: true }; if (cached?.key === current.key) client.setQueryData(attemptKey, retained); if (mounted.current) setAttempt(retained); } },
  });
  const send = (current: Attempt) => { if (inFlight.current || !mounted.current || !canRelease() || client.isMutating({ mutationKey, exact: true }) > 0) return; const cached = client.getQueryData<Attempt>(attemptKey); const pending = cached?.key === current.key ? { ...current, uncertain: current.uncertain || cached.uncertain } : current; inFlight.current = true; setAttempt(pending); client.setQueryDefaults(["purchase-release-attempt"], { gcTime: Infinity }); client.setQueryData(attemptKey, pending); mutation.mutate(pending); };
  const working = mutation.isPending || pendingWrites > 0;
  const uncertain = Boolean(attempt) && !working;
  const dialog = useActionDialog();
  useDialogForm({ dirty: form.formState.isDirty, busy: working, uncertain, onDiscard: () => form.reset(), success: mutation.isSuccess, successMessage: "Release confirmed by the server. Saved orders and approvals are refreshing." });
  return <form id={dialog.formId} className="panel form-panel" noValidate onSubmit={form.handleSubmit((input) => { if (!attempt) send({ input, key: crypto.randomUUID(), uncertain: false }); })}>
    <h2><Text value="Release order" /></h2>
    <p className="field-help"><Text value="Release the current approved purchase order." /></p>
    <InfoDetails summary="About releasing an order"><ul><li><Text value="The current approval and access are checked when releasing." /></li></ul></InfoDetails>
    {documentId && attempt && attempt.input.id !== documentId && <p role="status"><Text value="An earlier operation for another document must be reconciled first." /></p>}<fieldset disabled={Boolean(attempt) || working}><Field label={tr("Purchase order ID")} error={form.formState.errors.id?.message}><input className={fieldClass} readOnly={Boolean(documentId)} {...form.register("id")} /></Field></fieldset>
    {working && <p role="status"><Text value="Releasing the order. Do not submit a replacement while its outcome is unknown." /></p>}
    {(mutation.isError || uncertain) && <p className="form-error" role="alert">{uncertain ? tr("The release outcome is unconfirmed. Retry the same release to reconcile it; do not create a replacement. Recovery details remain in this session only; after a reload, inspect saved orders before submitting again.") : tr("The server rejected this release. Check the saved order and approval before trying again.")}</p>}
    {uncertain ? <DialogSubmit className="button" type="button" onClick={() => attempt && send(attempt)}><Text value="Retry same release" /></DialogSubmit> : <DialogSubmit className="button" disabled={working}>{working ? tr("Processing…") : tr("Release order")}</DialogSubmit>}
    {mutation.isSuccess && <p role="status"><Text value="Release confirmed by the server. Saved orders and approvals are refreshing." /></p>}
  </form>;
}

export function PurchaseRelease({ documentId }: { documentId?: string } = {}) { const { organizationId } = useOrganization(); return <ActionDialog triggerIcon={false} key={`${organizationId}:${documentId}`} title={"Release order"} triggerLabel={"Release order"} size="small"><ReleaseAccess organizationId={organizationId} documentId={documentId} /></ActionDialog>; }
