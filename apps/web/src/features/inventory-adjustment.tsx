import { SlidersHorizontal } from "lucide-react";
import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "../ui/action-dialog";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { InfoDetails } from "../ui/info-details";
import { useEffect, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../app";
import { ApiError, apiRequest, list } from "../lib/api";
import { ReferenceSelect } from "./reference-selects";
import { stockAccess } from "./inventory-access";
import "./inventory-adjustment.css";

const schema = z.object({
  location_id: z.string().uuid("Choose a saved location."),
  product_id: z.string().uuid("Choose a saved product."),
  quantity_milli: z.string().max(32, "Enter a nonzero whole number between -1000000000000 and 1000000000000.").regex(/^[+-]?\d+$/, "Enter a nonzero whole number between -1000000000000 and 1000000000000.").transform(Number).refine((quantity) => Number.isSafeInteger(quantity) && quantity !== 0 && Math.abs(quantity) <= 1_000_000_000_000, "Enter a nonzero whole number between -1000000000000 and 1000000000000."),
  reason: z.string().trim().min(3, "Enter a reason of 3 to 500 characters.").max(500, "Enter a reason of 3 to 500 characters."),
});
const balanceSchema = z.object({
  organization_id: z.string().uuid(), product_id: z.string().uuid(), location_id: z.string().uuid(),
  on_hand_milli: z.number().int().safe().min(0).max(1_000_000_000_000),
  reserved_milli: z.number().int().safe().min(0).max(1_000_000_000_000), updated_at: z.string().datetime({ offset: true }),
}).refine((balance) => balance.reserved_milli <= balance.on_hand_milli);
type Input = z.infer<typeof schema>;
type Attempt = { input: Input; key: string; uncertain?: boolean };

export function InventoryAdjustment() {
  const { organizationId } = useOrganization();
  return <ActionDialog placement="page" icon={SlidersHorizontal} variant="primary" key={organizationId} title={"Record inventory adjustment"} triggerLabel={"Record inventory adjustment"}><AdjustmentWorkspace organizationId={organizationId} /></ActionDialog>;
}

function AdjustmentWorkspace({ organizationId }: { organizationId: string }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const denialKey = ["inventory-adjustment-access-denied", organizationId];
  const denial = useQuery({ queryKey: denialKey, queryFn: () => false, initialData: false, enabled: false, gcTime: Infinity });
  const denied = denial.data;
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", ""), retry: false });
  const canSubmit = () => {
    const current = client.getQueryState(["organizations"]);
    return Boolean(organizationId && !client.getQueryData(denialKey) && current?.status === "success" && current.fetchStatus === "idle" && stockAccess(current.data, organizationId));
  };
  const canManage = Boolean(organizationId && !denied && organizations.isSuccess && organizations.fetchStatus === "idle" && stockAccess(organizations.data, organizationId));
  return <section className="panel" aria-label={tr("Inventory adjustment")}>
    <h2><Text value="Record inventory adjustment" /></h2>
    <p className="field-help"><Text value="Add or subtract stock with a reason." /></p>
    <InfoDetails summary="About adjustments"><ul><li><Text value="The signed quantity is applied once." /></li><li><Text value="Access and stock limits are checked when saving." /></li></ul></InfoDetails>
    {canManage ? <AdjustmentForm organizationId={organizationId} canSubmit={canSubmit} onDenied={() => { client.setQueryData(denialKey, true); void client.invalidateQueries({ queryKey: ["organizations"] }); }} /> : <>
      <p role={organizations.isFetching ? "status" : undefined}>{organizations.isFetching ? tr("Checking current adjustment access…") : tr("Current stock permission is required to record adjustments. Saved balances and movement history remain read-only.")}</p>
      {denied && <p className="form-error" role="alert"><Text value="The server denied this adjustment. Refresh your access and check the selected branch before trying again." /></p>}
      <button className="secondary-button" disabled={organizations.isFetching} onClick={() => { client.setQueryData(denialKey, false); void client.invalidateQueries({ queryKey: ["organizations"] }); }}><Text value="Refresh adjustment access" /></button>
    </>}
  </section>;
}

function AdjustmentForm({ organizationId, canSubmit, onDenied }: { organizationId: string; canSubmit: () => boolean; onDenied: () => void }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const attemptKey = ["inventory-adjustment-attempt", organizationId];
  const [attempt, setAttempt] = useState<Attempt | null>(() => {
    const recovered = client.getQueryData<Attempt>(attemptKey);
    return recovered ? { ...recovered, uncertain: true } : null;
  });
  const pendingWrites = useIsMutating({ mutationKey: ["inventory-adjustment", organizationId], exact: true });
  const form = useForm<z.input<typeof schema>, unknown, Input>({ resolver: zodResolver(schema), defaultValues: attempt ? { ...attempt.input, quantity_milli: String(attempt.input.quantity_milli) } : { location_id: "", product_id: "", quantity_milli: "", reason: "" } });
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => client.getQueryCache().subscribe((event) => {
    if (event.type === "removed" && event.query.queryKey[0] === "inventory-adjustment-attempt" && event.query.queryKey[1] === organizationId) {
      const settled = event.query.state.data as Attempt | undefined;
      setAttempt((current) => current?.key === settled?.key ? null : current);
    }
  }), [client, organizationId]);
  const clearAttempt = (current: Attempt) => {
    if (client.getQueryData<Attempt>(attemptKey)?.key === current.key) client.removeQueries({ queryKey: attemptKey, exact: true });
    if (mounted.current) setAttempt(null);
  };
  const mutation = useMutation({
    mutationKey: ["inventory-adjustment", organizationId], retry: false,
    mutationFn: async (current: Attempt) => {
      if (!canSubmit()) throw new Error("Current stock permission is required.");
      const raw = await apiRequest<unknown>("/inventory/adjustments", { method: "POST", organizationId, body: current.input, idempotencyKey: current.key });
      const parsed = balanceSchema.safeParse(raw);
      if (!parsed.success || parsed.data.organization_id !== organizationId || parsed.data.location_id !== current.input.location_id || parsed.data.product_id !== current.input.product_id) throw new Error("Unconfirmed adjustment response.");
      return parsed.data;
    },
    onSuccess: (_balance, current) => {
      inFlight.current = false;
      if (mounted.current) {
        clearAttempt(current);
        form.reset({ location_id: "", product_id: "", quantity_milli: "", reason: "" });
      } else if (client.getQueryData<Attempt>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, { ...current, uncertain: true });
      for (const prefix of ["inventory", "movements", "inventory-counts"]) void client.invalidateQueries({ queryKey: [prefix, organizationId] });
    },
    onError: (error, current) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onDenied();
      const cached = client.getQueryData<Attempt>(attemptKey);
      const priorUncertainty = current.uncertain || (cached?.key === current.key && cached.uncertain);
      const rejected = !priorUncertainty && error instanceof ApiError && ((error.status === 422 && error.code === "validation_error") || (error.status === 409 && error.code === "conflict"));
      if (rejected) clearAttempt(current);
      else {
        const retained = { ...current, uncertain: true };
        if (cached?.key === current.key) client.setQueryData(attemptKey, retained);
        if (mounted.current) setAttempt(retained);
      }
    },
  });
  const send = (current: Attempt) => {
    if (inFlight.current || !mounted.current || !canSubmit() || client.isMutating({ mutationKey: ["inventory-adjustment", organizationId], exact: true }) > 0) return;
    const cached = client.getQueryData<Attempt>(attemptKey);
    const pending = cached?.key === current.key ? { ...current, uncertain: current.uncertain || cached.uncertain } : current;
    inFlight.current = true;
    setAttempt(pending);
    client.setQueryDefaults(["inventory-adjustment-attempt"], { gcTime: Infinity });
    client.setQueryData(attemptKey, pending);
    mutation.mutate(pending);
  };
  const working = mutation.isPending || pendingWrites > 0;
  const uncertain = Boolean(attempt) && !working;
  const dialog = useActionDialog();
  useDialogForm({ dirty: form.formState.isDirty, busy: working || form.formState.isSubmitting, uncertain, onDiscard: () => form.reset(), success: mutation.isSuccess, successMessage: "Adjustment accepted by the server. Saved balances and movements are refreshing." });
  return <form id={dialog.formId} className="form-panel" noValidate onSubmit={form.handleSubmit((input) => { if (!attempt) send({ input, key: crypto.randomUUID() }); })}>
    <fieldset className="inventory-adjustment-inputs" aria-label={tr("Adjustment inputs")} disabled={Boolean(attempt)}>
      <ReferenceSelect resource="locations" label={tr("Location")} name="location_id" register={form.register} error={form.formState.errors.location_id?.message} />
      <ReferenceSelect resource="products" label={tr("Product")} name="product_id" register={form.register} error={form.formState.errors.product_id?.message} />
      <Field label={tr("Signed quantity (thousandths)")} error={form.formState.errors.quantity_milli?.message}><input className={fieldClass} type="text" inputMode="decimal" autoComplete="off" {...form.register("quantity_milli")} /></Field>
      <Field label={tr("Reason")} error={form.formState.errors.reason?.message}><input className={fieldClass} maxLength={500} {...form.register("reason")} /></Field>
    </fieldset>
    {working && <p role="status"><Text value="Saving the adjustment. Do not submit a replacement or navigate away until its outcome is known." /></p>}
    {(mutation.isError || uncertain) && <p className="form-error" role="alert">{uncertain ? tr("The adjustment outcome is unconfirmed. Retry the same adjustment to reconcile it; do not create a replacement. Retry details remain in this session only; after a reload, inspect saved movements before submitting again.") : tr("The server rejected this adjustment. Check saved balances, quantities and references before trying again.")}</p>}
    {uncertain ? <DialogSubmit className="button" type="button" onClick={() => attempt && send(attempt)}><Text value="Retry same adjustment" /></DialogSubmit> : <DialogSubmit className="button" disabled={working}><Text value="Record inventory adjustment" /></DialogSubmit>}
    {mutation.isSuccess && <p role="status"><Text value="Adjustment accepted by the server. Saved balances and movements are refreshing." /></p>}
  </form>;
}
