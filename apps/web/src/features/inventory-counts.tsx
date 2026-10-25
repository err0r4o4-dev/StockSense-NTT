import { ActionDialog, DialogForm, DialogLifecycle, DialogSubmit } from "../ui/action-dialog";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { useEffect, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../app";
import { ApiError, apiRequest, list } from "../lib/api";
import { ReferenceSelect } from "./reference-selects";
import { stockAccess } from "./inventory-access";
import { InventoryCountHistory } from "./inventory-count-history";
import { countResultSchema } from "./inventory-count-result";
import { SectionHeader } from "../ui/operational-primitives";

const schema = z.object({
  location_id: z.string().uuid("Choose a saved location."),
  reason: z.string().min(3),
  items: z.array(z.object({
    product_id: z.string().uuid("Choose a saved product."),
    counted_milli: z.string()
      .max(32, "Enter a whole number of thousandths from 0 to 1000000000000.")
      .regex(/^\d+$/, "Enter a whole number of thousandths from 0 to 1000000000000.")
      .transform(Number)
      .refine((value) => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000_000, "Enter a whole number of thousandths from 0 to 1000000000000."),
  })).min(1),
});
type CountInput = z.output<typeof schema>;
type CountAttempt = { key: string; uncertain?: boolean } & ({ operation: "create"; input: CountInput } | { operation: "apply" | "cancel"; id: string });
const blank = { location_id: "", reason: "", items: [{ product_id: "", counted_milli: "" }] };

export function InventoryCounts({ view = "all" }: { view?: "all" | "counts" | "history" } = {}) {
  const { organizationId } = useOrganization();
  return <CountWorkspace key={`${organizationId}:${view}`} organizationId={organizationId} view={view} />;
}

function CountWorkspace({ organizationId, view }: { organizationId: string; view: "all" | "counts" | "history" }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const attemptKey = ["inventory-count-attempt", organizationId];
  const [attempt, setAttempt] = useState<CountAttempt | null>(() => {
    const recovered = client.getQueryData<CountAttempt>(attemptKey);
    return recovered ? { ...recovered, uncertain: true } : null;
  });
  const pendingWrites = useIsMutating({ mutationKey: ["inventory-count-write", organizationId], exact: true });
  const denialKey = ["inventory-count-access-denied", organizationId];
  const denial = useQuery({ queryKey: denialKey, queryFn: () => false, initialData: false, enabled: false, gcTime: Infinity });
  const denied = denial.data;
  const [accessError, setAccessError] = useState(false);
  const [selection, setSelection] = useState<{ id: string; operation: "apply" | "cancel" } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const mounted = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => client.getQueryCache().subscribe((event) => {
    if (event.type === "removed" && event.query.queryKey[0] === "inventory-count-attempt" && event.query.queryKey[1] === organizationId) {
      const settled = event.query.state.data as CountAttempt | undefined;
      setAttempt((current) => current?.key === settled?.key ? null : current);
    }
  }), [client, organizationId]);
  const organizations = useQuery({
    queryKey: ["organizations"],
    queryFn: () => list<{ id: string; role?: string }>("/organizations", ""),
  });
  const canManage = !denied && organizations.isSuccess && organizations.fetchStatus === "idle" && stockAccess(organizations.data, organizationId);
  const currentStockAccess = () => {
    const current = client.getQueryState(["organizations"]);
    return Boolean(organizationId && !client.getQueryData(denialKey) && current?.status === "success" && current.fetchStatus === "idle" && stockAccess(current.data, organizationId));
  };
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: attempt?.operation === "create" ? { ...attempt.input, items: attempt.input.items.map((item) => ({ ...item, counted_milli: String(item.counted_milli) })) } : blank,
  });
  const clearAttempt = (current: CountAttempt) => {
    if (client.getQueryData<CountAttempt>(attemptKey)?.key === current.key) client.removeQueries({ queryKey: attemptKey, exact: true });
    if (mounted.current) setAttempt(null);
  };
  const mutation = useMutation({
    mutationKey: ["inventory-count-write", organizationId], retry: false,
    mutationFn: async (current: CountAttempt) => {
      if (!currentStockAccess()) throw new Error("Stock access must be verified again before changing counts.");
      const path = current.operation === "create" ? "/inventory/counts" : `/inventory/counts/${current.id}/${current.operation}`;
      const raw = await apiRequest<unknown>(path, { method: "POST", body: current.operation === "create" ? current.input : {}, organizationId, idempotencyKey: current.key });
      const parsed = countResultSchema.safeParse(raw);
      const expectedStatus = current.operation === "create" ? "draft" : current.operation === "apply" ? "applied" : "cancelled";
      if (!parsed.success || parsed.data.organization_id !== organizationId || parsed.data.status !== expectedStatus) throw new Error("Unconfirmed count response.");
      if (current.operation === "create") {
        if (parsed.data.location_id !== current.input.location_id || parsed.data.reason !== current.input.reason || parsed.data.source !== null || parsed.data.snapshot_id !== null || parsed.data.observed_at !== null || parsed.data.items.length !== current.input.items.length
            || current.input.items.some((item) => !parsed.data.items.some((saved) => saved.product_id === item.product_id && saved.counted_milli === item.counted_milli))) throw new Error("Unconfirmed count response.");
      } else if (parsed.data.id !== current.id) throw new Error("Unconfirmed count response.");
      return parsed.data;
    },
    onSuccess: (_result, current) => {
      inFlight.current = false;
      if (mounted.current) {
        clearAttempt(current);
        if (current.operation === "create") form.reset(blank);
      } else if (client.getQueryData<CountAttempt>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, { ...current, uncertain: true });
      for (const prefix of ["inventory-counts", "inventory", "movements"]) void client.invalidateQueries({ queryKey: [prefix, organizationId] });
    },
    onError: (error, current) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        client.setQueryData(denialKey, true);
        void client.invalidateQueries({ queryKey: ["organizations"] });
        void client.invalidateQueries({ queryKey: ["inventory-counts", organizationId] });
      }
      const cached = client.getQueryData<CountAttempt>(attemptKey);
      const priorUncertainty = current.uncertain || (cached?.key === current.key && cached.uncertain);
      const rejected = !priorUncertainty && error instanceof ApiError && ((error.status === 422 && error.code === "validation_error") || (error.status === 409 && error.code === "conflict"));
      if (rejected) clearAttempt(current);
      else {
        const retained = { ...current, uncertain: true };
        if (client.getQueryData<CountAttempt>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, retained);
        if (mounted.current) setAttempt(retained);
      }
    },
  });
  const send = (current: CountAttempt) => {
    if (inFlight.current || !mounted.current || client.isMutating({ mutationKey: ["inventory-count-write", organizationId], exact: true }) > 0) return;
    if (!currentStockAccess()) { setAccessError(true); return; }
    setAccessError(false);
    const cached = client.getQueryData<CountAttempt>(attemptKey);
    const pending = cached?.key === current.key ? { ...current, uncertain: current.uncertain || cached.uncertain } : current;
    inFlight.current = true;
    setAttempt(pending);
    client.setQueryDefaults(["inventory-count-attempt"], { gcTime: Infinity });
    client.setQueryData(attemptKey, pending);
    mutation.mutate(pending);
  };
  const working = mutation.isPending || pendingWrites > 0;
  const uncertain = Boolean(attempt) && !working;

  return <section className="panel" aria-label={tr("Stock count reconciliation")}>
    <SectionHeader title={<Text value="Stock count & reconciliation" />} description={<Text value="A count records the observed snapshot. Applying it is never additive and succeeds only while the server confirms balances are unchanged." />} />
    {organizations.isPending && <p role="status"><Text value="Checking stock permissions…" /></p>}
    {organizations.isError && <div role="alert"><p><Text value="Unable to verify stock permissions." /></p><button onClick={() => void organizations.refetch()}><Text value="Retry permissions" /></button></div>}
    {organizations.isSuccess && !canManage && <p><Text value="Stock permission is required to create, apply or cancel counts. Existing counts are read-only." /></p>}
    {denied && <button className="secondary-button" onClick={() => { client.setQueryData(denialKey, false); void organizations.refetch(); }}><Text value="Refresh count access" /></button>}
    {accessError && <p className="form-error" role="alert"><Text value="Stock access must be verified again before changing counts." /></p>}
    {(view !== "history" || attempt?.operation === "create") && canManage && <ActionDialog placement="page" title="Save count draft" triggerLabel="Save count draft" size="large" initialOpen={attempt?.operation === "create"}><DialogForm state={{ dirty: form.formState.isDirty, busy: (working && attempt?.operation === "create") || form.formState.isSubmitting, uncertain: uncertain && attempt?.operation === "create", onDiscard: () => form.reset(blank), success: mutation.isSuccess && mutation.variables?.operation === "create", successMessage: "" }} className="form-panel" noValidate onSubmit={form.handleSubmit((input) => { if (!attempt) send({ operation: "create", input, key: crypto.randomUUID() }); })}>
      <fieldset className="inventory-count-inputs" disabled={Boolean(attempt)} aria-label={tr("Count draft inputs")}>
      <ReferenceSelect resource="locations" label={tr("Count location")} name="location_id" register={form.register} error={form.formState.errors.location_id?.message as string} />
      <ReferenceSelect resource="products" label={tr("Counted product")} name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} />
      <Field label={tr("Counted quantity (thousandths)")} error={form.formState.errors.items?.[0]?.counted_milli?.message as string}><input className={fieldClass} type="text" inputMode="numeric" {...form.register("items.0.counted_milli")} /></Field>
      <Field label={tr("Reconciliation reason")} error={form.formState.errors.reason?.message as string}><input className={fieldClass} {...form.register("reason")} /></Field>
      </fieldset>
      <DialogSubmit className="button" disabled={working || Boolean(attempt)}>{working ? tr("Saving count…") : tr("Save count draft")}</DialogSubmit>
      {attempt?.operation === "create" && uncertain && <DialogSubmit type="button" className="button" onClick={() => send(attempt)}><Text value="Retry same count operation" /></DialogSubmit>}
      {uncertain ? <p className="form-error" role="alert"><Text value="The count outcome is unconfirmed. Retry the same operation to reconcile it; do not create a replacement. Details remain in this session only; after a reload, inspect saved history before submitting again." /></p> : mutation.isError && <p className="form-error" role="alert"><Text value="The server rejected this count operation. Check quantities, saved counts and references before trying again." /></p>}
    </DialogForm></ActionDialog>}
    {canManage && (selection || attempt && attempt.operation !== "create") && <ActionDialog title={selection?.operation === "cancel" || attempt?.operation === "cancel" ? "Cancel draft" : "Apply snapshot"} triggerLabel={uncertain ? "Retry same count operation" : undefined} size="small" open={confirming} onOpenChange={setConfirming}>
      <DialogLifecycle dirty={false} busy={working} uncertain={uncertain} success={mutation.isSuccess && mutation.variables?.operation !== "create"} successMessage="" />
      <p className="resource-id">{attempt && attempt.operation !== "create" ? attempt.id : selection?.id}</p>
      <p><Text value="A count records the observed snapshot. Applying it is never additive and succeeds only while the server confirms balances are unchanged." /></p>
      {uncertain ? <p className="form-error" role="alert"><Text value="The count outcome is unconfirmed. Retry the same operation to reconcile it; do not create a replacement. Details remain in this session only; after a reload, inspect saved history before submitting again." /></p> : mutation.isError && <p className="form-error" role="alert"><Text value="The server rejected this count operation. Check quantities, saved counts and references before trying again." /></p>}
      <DialogSubmit type="button" className={selection?.operation === "cancel" || attempt?.operation === "cancel" ? "button button-danger" : "button"} disabled={working} onClick={() => { if (attempt) send(attempt); else if (selection && currentStockAccess()) send({ ...selection, key: crypto.randomUUID() }); else setAccessError(true); }}>{tr(uncertain ? "Retry same count operation" : selection?.operation === "cancel" ? "Cancel draft" : "Apply snapshot")}</DialogSubmit>
    </ActionDialog>}
    {working && <p role="status"><Text value="Saving count operation. Do not submit a replacement until its outcome is known." /></p>}
    {mutation.isSuccess && <p role="status"><Text value="Count operation accepted by the server. Saved history and inventory are refreshing." /></p>}
    {view !== "counts" && <InventoryCountHistory organizationId={organizationId} canManage={canManage && !attempt} isActing={working} onAction={(id, operation) => { if (!attempt) { if (!currentStockAccess()) { setAccessError(true); return; } setSelection({ id, operation }); setConfirming(true); } }} />}
  </section>;
}
