import { useEffect, useRef } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../../app";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { ApiError, apiRequest, list } from "../../lib/api";
import { quantityText, scaledToInput } from "../../lib/decimal-input";
import { nonnegativeIntegerText } from "../../lib/integer-text";
import "./catalog-create.css";
import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "../../ui/action-dialog";
import { SectionHeader } from "../../ui/operational-primitives";

type Noun = "product" | "supplier";
type Attempt = { input: Record<string, unknown>; key: string; uncertain: boolean };
const membershipsSchema = z.object({ items: z.array(z.object({ id: z.string().uuid(), role: z.string().optional() })).max(500) });
const definitions: Record<Noun, { title: string; resource: string; schema: z.ZodType<Record<string, unknown>, z.ZodTypeDef, Record<string, string>>; fields: Array<{ name: string; label: string; numeric?: boolean }> }> = {
  product: {
    title: "Create product", resource: "products",
    schema: z.object({ sku: z.string().min(1), name: z.string().min(1), unit: z.string().min(1), safety_stock_milli: quantityText() }),
    fields: [{ name: "sku", label: "SKU" }, { name: "name", label: "Product name" }, { name: "unit", label: "Unit" }, { name: "safety_stock_milli", label: "Safety stock (product units)", numeric: true }],
  },
  supplier: {
    title: "Create supplier", resource: "suppliers",
    schema: z.object({ name: z.string().min(1), lead_time_days: nonnegativeIntegerText(365) }),
    fields: [{ name: "name", label: "Supplier name" }, { name: "lead_time_days", label: "Lead time (days)", numeric: true }],
  },
};
const savedSchema = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), name: z.string().min(1), created_at: z.string().datetime({ offset: true }) });
const resultSchemas = {
  product: savedSchema.extend({ sku: z.string().min(1), unit: z.string().min(1), safety_stock_milli: z.number().int().safe().min(0).max(1_000_000_000_000) }),
  supplier: savedSchema.extend({ lead_time_days: z.number().int().safe().min(0).max(365) }),
};

function catalogAccess(snapshot: unknown, organizationId: string) {
  const parsed = membershipsSchema.safeParse(snapshot);
  if (!parsed.success || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length) return false;
  const role = parsed.data.items.find((item) => item.id === organizationId)?.role;
  return role === "organization_admin" || role === "purchasing_manager";
}

export function CatalogCreation({ noun }: { noun?: Noun } = {}) {
  const { organizationId } = useOrganization();
  if (!noun) return <div className="two-col">{(["product", "supplier"] as const).map((kind) => <ActionDialog key={`${organizationId}:${kind}`} title={kind === "product" ? "Add product" : "Add supplier"} triggerLabel={kind === "product" ? "Add product" : "Add supplier"}><CreationAccess organizationId={organizationId} noun={kind} /></ActionDialog>)}</div>;
  return <CreationAccess key={`${organizationId}:${noun}`} organizationId={organizationId} noun={noun} />;
}

function CreationAccess({ organizationId, noun }: { organizationId: string; noun?: Noun }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const denialKey = ["catalog-create-access-denied", organizationId];
  const denial = useQuery({ queryKey: denialKey, queryFn: () => false, initialData: false, enabled: false, gcTime: Infinity });
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", ""), retry: false });
  const canSubmit = () => {
    const current = client.getQueryState(["organizations"]);
    return Boolean(organizationId && !client.getQueryData(denialKey) && current?.status === "success" && current.fetchStatus === "idle" && catalogAccess(current.data, organizationId));
  };
  const onDenied = () => { client.setQueryData(denialKey, true); void client.invalidateQueries({ queryKey: ["organizations"] }); };
  const refreshAccess = async () => {
    try {
      const fresh = await client.fetchQuery({ queryKey: ["organizations"], queryFn: () => list("/organizations", ""), staleTime: 0, retry: false });
      if (catalogAccess(fresh, organizationId)) client.setQueryData(denialKey, false);
    } catch { /* A failed or untrusted read must not release the denial quarantine. */ }
  };
  if (organizationId && !denial.data && organizations.isSuccess && organizations.fetchStatus === "idle" && catalogAccess(organizations.data, organizationId)) {
    return <div className="two-col">{noun !== "supplier" && <CreationForm organizationId={organizationId} noun="product" canSubmit={canSubmit} onDenied={onDenied} />}{noun !== "product" && <CreationForm organizationId={organizationId} noun="supplier" canSubmit={canSubmit} onDenied={onDenied} />}</div>;
  }
  return <section className="panel" aria-label={tr("Catalog creation access")}>
    <p role={organizations.isFetching ? "status" : undefined}>{organizations.isFetching ? tr("Checking catalog permissions…") : tr("Current catalog permission is required to create products and suppliers.")}</p>
    {organizations.isError && <p role="alert"><Text value="Unable to verify catalog permissions." /></p>}
    {denial.data && <p role="alert"><Text value="The server denied catalog creation. Refresh access before retrying." /></p>}
    <button type="button" disabled={organizations.isFetching} onClick={() => void refreshAccess()}><Text value="Refresh catalog creation access" /></button>
  </section>;
}

function CreationForm({ organizationId, noun, canSubmit, onDenied }: { organizationId: string; noun: Noun; canSubmit: () => boolean; onDenied: () => void }) {
  const { formId } = useActionDialog();
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const definition = definitions[noun];
  const attemptKey = ["catalog-create-attempt", organizationId, noun];
  const mutationKey = ["catalog-create", organizationId, noun];
  // Session-memory only. A remount observes the same immutable attempt, including late outcomes.
  const recovery = useQuery<Attempt | null>({ queryKey: attemptKey, queryFn: () => null, initialData: null, enabled: false, gcTime: Infinity });
  const attempt = recovery.data;
  const blank = Object.fromEntries(definition.fields.map((field) => [field.name, ""]));
  const form = useForm<Record<string, string>, unknown, Record<string, unknown>>({ resolver: zodResolver(definition.schema), defaultValues: attempt ? Object.fromEntries(Object.entries(attempt.input).map(([key, value]) => [key, key === "safety_stock_milli" ? scaledToInput(Number(value)) : String(value)])) : blank });
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const pending = useIsMutating({ mutationKey, exact: true });
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const clear = (current: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, null); };
  const retain = (current: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, { ...current, uncertain: true }); };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (current: Attempt) => {
      if (!canSubmit()) throw new Error("Current catalog permission is required.");
      const parsed = resultSchemas[noun].safeParse(await apiRequest<unknown>(`/${definition.resource}`, { method: "POST", body: current.input, organizationId, idempotencyKey: current.key }));
      if (!parsed.success || parsed.data.organization_id !== organizationId || Object.entries(current.input).some(([key, value]) => (parsed.data as Record<string, unknown>)[key] !== value)) throw new Error("Unconfirmed catalog creation response.");
      return parsed.data;
    },
    onSuccess: (_saved, current) => {
      inFlight.current = false;
      if (mounted.current && canSubmit()) { clear(current); form.reset(blank); } else retain(current);
      void client.invalidateQueries({ queryKey: [definition.resource, organizationId] });
    },
    onError: (error, current) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onDenied();
      const cached = client.getQueryData<Attempt | null>(attemptKey);
      const uncertain = current.uncertain || (cached?.key === current.key && cached.uncertain);
      const rejected = !uncertain && error instanceof ApiError && ((error.status === 409 && error.code === "conflict") || (error.status === 422 && error.code === "validation_error"));
      if (rejected) clear(current); else retain(current);
    },
  });
  const send = (current: Attempt) => {
    if (!mounted.current || inFlight.current || !canSubmit() || client.isMutating({ mutationKey, exact: true }) > 0) return;
    const cached = client.getQueryData<Attempt | null>(attemptKey);
    if (cached && cached.key !== current.key) return;
    const next = { ...current, uncertain: current.uncertain || Boolean(cached?.uncertain) };
    inFlight.current = true;
    client.setQueryData(attemptKey, next);
    mutation.mutate(next);
  };
  const working = mutation.isPending || pending > 0;
  const uncertain = Boolean(attempt) && !working;
  useDialogForm({ dirty: form.formState.isDirty, busy: working || form.formState.isSubmitting, uncertain, onDiscard: () => form.reset(blank), success: mutation.isSuccess && !attempt && canSubmit(), successMessage: "Creation confirmed by the server." });
  return <form id={formId} className="panel form-panel" aria-label={tr(definition.title)} noValidate onSubmit={form.handleSubmit((input) => {
    if (!client.getQueryData(attemptKey)) send({ input: { ...input }, key: crypto.randomUUID(), uncertain: false });
  })}>
    {!formId && <SectionHeader title={tr(definition.title)} />}
    <fieldset className="catalog-create-fields" aria-label={tr(definition.title)} disabled={Boolean(attempt) || working}>
      {definition.fields.map((field) => <Field key={field.name} label={tr(field.label)} error={form.formState.errors[field.name]?.message as string}>
        <input className={fieldClass} type="text" inputMode={field.numeric ? "decimal" : undefined} placeholder={field.name === "unit" ? "each" : undefined} {...form.register(field.name)} />
      </Field>)}
    </fieldset>
    {working && <p role="status"><Text value="Saving catalog record. Wait for confirmation before creating another." /></p>}
    {uncertain && <p role="alert"><Text value="The creation outcome is unconfirmed. Retry the same creation to reconcile it. Recovery remains in this session only; after a reload, inspect saved catalog records before creating another." /></p>}
    {mutation.isError && !uncertain && <p role="alert"><Text value="The server rejected this creation. Correct the draft before trying again." /></p>}
    {uncertain ? <DialogSubmit className="button" type="button" onClick={() => attempt && send({ ...attempt, uncertain: true })}><Text value="Retry same creation" /></DialogSubmit> : <DialogSubmit className="button" disabled={working}>{working ? tr("Saving…") : tr(definition.title)}</DialogSubmit>}
    {mutation.isSuccess && !attempt && <p role="status"><Text value="Creation confirmed by the server." /></p>}
  </form>;
}
