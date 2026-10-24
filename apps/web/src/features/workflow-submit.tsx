import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "../ui/action-dialog";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { useEffect, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../app";
import { ApiError, apiRequest, list } from "../lib/api";
import { stockAccess } from "./inventory-access";

type Noun = "purchase-orders" | "transfers";
const inputSchema = z.object({ id: z.string().uuid("Enter a UUID from a saved resource.") });
const resultSchema = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), status: z.literal("pending_approval"), created_at: z.string().datetime({ offset: true }) });
type Input = z.input<typeof inputSchema>;
type Attempt = { input: Input; key: string; uncertain: boolean };

function allowed(snapshot: unknown, organizationId: string, noun: Noun) {
  if (noun === "transfers") return stockAccess(snapshot, organizationId);
  const parsed = z.object({ items: z.array(z.object({ id: z.string().uuid(), role: z.string().optional() })).max(500) }).safeParse(snapshot);
  const role = parsed.success ? parsed.data.items.find((item) => item.id === organizationId)?.role : undefined;
  return role === "organization_admin" || role === "purchasing_manager";
}

function SubmitAccess({ organizationId, noun, documentId }: { organizationId: string; noun: Noun; documentId?: string }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const denialKey = ["workflow-submit-access-denied", organizationId, noun];
  const denial = useQuery({ queryKey: denialKey, queryFn: () => false, initialData: false, enabled: false, gcTime: Infinity });
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", ""), retry: false });
  const canSubmit = () => { const state = client.getQueryState(["organizations"]); return Boolean(organizationId && !client.getQueryData(denialKey) && state?.status === "success" && state.fetchStatus === "idle" && allowed(client.getQueryData(["organizations"]), organizationId, noun)); };
  if (organizationId && !denial.data && organizations.isSuccess && organizations.fetchStatus === "idle" && allowed(organizations.data, organizationId, noun)) return <SubmitForm organizationId={organizationId} noun={noun} documentId={documentId} canSubmit={canSubmit} onDenied={() => { client.setQueryData(denialKey, true); void client.invalidateQueries({ queryKey: ["organizations"] }); }} />;
  const label = noun === "transfers" ? "transfer" : "order";
  return <section className="panel" aria-label={tr("Submit {p0} access", { p0: tr(label) })}><h2>{tr("Submit {p0}", { p0: tr(label) })}</h2><p role={organizations.fetchStatus !== "idle" ? "status" : undefined}>{organizations.fetchStatus !== "idle" ? tr("Checking current submission access…") : tr("Current {p0} permission is required to submit {p1}s.", { p0: tr(noun === "transfers" ? "stock" : "purchase"), p1: tr(label) })}</p>{denial.data && <p className="form-error" role="alert"><Text value="The server denied submission. Refresh your access before retrying." /></p>}<button className="secondary-button" disabled={organizations.fetchStatus !== "idle"} onClick={() => { client.setQueryData(denialKey, false); void client.invalidateQueries({ queryKey: ["organizations"] }); }}><Text value="Refresh submission access" /></button></section>;
}

function SubmitForm({ organizationId, noun, documentId, canSubmit, onDenied }: { organizationId: string; noun: Noun; documentId?: string; canSubmit: () => boolean; onDenied: () => void }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const attemptKey = ["workflow-submit-attempt", organizationId, noun];
  const mutationKey = ["workflow-submit", organizationId, noun];
  const [attempt, setAttempt] = useState<Attempt | null>(() => { const recovered = client.getQueryData<Attempt>(attemptKey); return recovered ? { ...recovered, uncertain: true } : null; });
  const form = useForm<Input>({ resolver: zodResolver(inputSchema), defaultValues: attempt?.input ?? { id: documentId ?? "" } });
  const mounted = useRef(true); const inFlight = useRef(false); const pending = useIsMutating({ mutationKey, exact: true });
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const clear = (current: Attempt) => { if (client.getQueryData<Attempt>(attemptKey)?.key === current.key) client.removeQueries({ queryKey: attemptKey, exact: true }); if (mounted.current) setAttempt(null); };
  const mutation = useMutation({ mutationKey, retry: false, mutationFn: async (current: Attempt) => { if (!canSubmit()) throw new Error("Current permission is required to submit."); const parsed = resultSchema.safeParse(await apiRequest<unknown>(`/${noun}/${current.input.id}/submit`, { method: "POST", body: {}, organizationId, idempotencyKey: current.key })); if (!parsed.success || parsed.data.id !== current.input.id || parsed.data.organization_id !== organizationId) throw new Error("Unconfirmed submission response."); return parsed.data; }, onSuccess: (_result, current) => { inFlight.current = false; if (mounted.current) { clear(current); form.reset({ id: documentId ?? "" }); } else if (client.getQueryData<Attempt>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, { ...current, uncertain: true }); void client.invalidateQueries({ queryKey: [noun, organizationId] }); }, onError: (error, current) => { inFlight.current = false; if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onDenied(); const cached = client.getQueryData<Attempt>(attemptKey); const prior = current.uncertain || (cached?.key === current.key && cached.uncertain); const rejected = !prior && error instanceof ApiError && ((error.status === 422 && error.code === "validation_error") || (error.status === 409 && error.code === "conflict")); if (rejected) clear(current); else { const retained = { ...current, uncertain: true }; if (cached?.key === current.key) client.setQueryData(attemptKey, retained); if (mounted.current) setAttempt(retained); } } });
  const send = (current: Attempt) => { if (inFlight.current || !mounted.current || !canSubmit() || client.isMutating({ mutationKey, exact: true }) > 0) return; const cached = client.getQueryData<Attempt>(attemptKey); const next = cached?.key === current.key ? { ...current, uncertain: current.uncertain || cached.uncertain } : current; inFlight.current = true; setAttempt(next); client.setQueryDefaults(["workflow-submit-attempt"], { gcTime: Infinity }); client.setQueryData(attemptKey, next); mutation.mutate(next); };
  const label = noun === "transfers" ? "transfer" : "order"; const working = mutation.isPending || pending > 0; const uncertain = Boolean(attempt) && !working;
  const dialog = useActionDialog();
  useDialogForm({ dirty: form.formState.isDirty, busy: working, uncertain, onDiscard: () => form.reset(), success: mutation.isSuccess, successMessage: tr("Submission confirmed by the server. Saved {p0}s and approvals are refreshing.", { p0: tr(label) }) });
  return <form id={dialog.formId} className="panel form-panel" noValidate onSubmit={form.handleSubmit((input) => { if (!attempt) send({ input, key: crypto.randomUUID(), uncertain: false }); })}><h2>{tr("Submit {p0}", { p0: tr(label) })}</h2><p className="field-help">{tr("Submit a saved {p0} for approval.", { p0: tr(label) })}</p>{documentId && attempt && attempt.input.id !== documentId && <p role="status"><Text value="An earlier operation for another document must be reconciled first." /></p>}<fieldset disabled={Boolean(attempt) || working}><Field label={noun === "transfers" ? tr("Transfer ID") : tr("Purchase order ID")} error={form.formState.errors.id?.message}><input className={fieldClass} readOnly={Boolean(documentId)} {...form.register("id")} /></Field></fieldset>{working && <p role="status">{tr("Submitting the {p0}. Do not submit a replacement while its outcome is unknown.", { p0: tr(label) })}</p>}{(mutation.isError || uncertain) && <p className="form-error" role="alert">{uncertain ? tr("The submission outcome is unconfirmed. Retry the same {p0} to reconcile it; do not create a replacement. Recovery details remain in this session only; after a reload, inspect saved {p1} before submitting again.", { p0: tr(label), p1: tr(noun === "transfers" ? "transfers" : "orders") }) : tr("The server rejected this submission. Check the saved {p0} before trying again.", { p0: tr(label) })}</p>}{uncertain ? <DialogSubmit className="button" type="button" onClick={() => attempt && send(attempt)}><Text value="Retry same submission" /></DialogSubmit> : <DialogSubmit className="button" disabled={working}>{working ? tr("Processing…") : tr("Submit {p0}", { p0: tr(label) })}</DialogSubmit>}{mutation.isSuccess && <p role="status">{tr("Submission confirmed by the server. Saved {p0}s and approvals are refreshing.", { p0: tr(label) })}</p>}</form>;
}

export function WorkflowSubmit({ noun, documentId }: { noun: Noun; documentId?: string }) { const { organizationId } = useOrganization(); return <ActionDialog triggerIcon={false} key={`${organizationId}:${noun}:${documentId}`} title={noun === "transfers" ? "Submit transfer" : "Submit order"} triggerLabel={noun === "transfers" ? "Submit transfer" : "Submit order"} size="small"><SubmitAccess organizationId={organizationId} noun={noun} documentId={documentId} /></ActionDialog>; }
