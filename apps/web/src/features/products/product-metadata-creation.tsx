import { useEffect, useRef } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass } from "../../app";
import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { ApiError, apiRequest } from "../../lib/api";
import { useCatalogEditAccess } from "./catalog-edit-recovery";
import { ActionDialog, DialogForm, DialogSubmit } from "../../ui/action-dialog";

type Kind = "barcode" | "unit";
type Attempt = { input: Record<string, string>; body: Record<string, unknown>; key: string; uncertain: boolean };
const conversionMessage = "Enter an integer from 1 to 1000000000000.";
const definitions: Record<Kind, { resource: "product-barcodes" | "product-units"; schema: z.ZodType<Record<string, unknown>, z.ZodTypeDef, Record<string, string>>; fields: { name: string; label: string; numeric?: boolean }[]; button: string; retry: string; refresh: string }> = {
  barcode: {
    resource: "product-barcodes",
    schema: z.object({ barcode: z.string().min(1, "Enter a barcode.").max(128).refine((value) => !/\s/.test(value), "Barcodes cannot contain whitespace.") }),
    fields: [{ name: "barcode", label: "Barcode" }], button: "Add barcode", retry: "Retry same barcode creation", refresh: "Refresh barcode creation access",
  },
  unit: {
    resource: "product-units",
    schema: z.object({ name: z.string().trim().min(1, "Enter a unit name.").max(30), conversion: z.string().max(32, conversionMessage).regex(/^\d+$/, conversionMessage).transform(Number).refine((value) => Number.isSafeInteger(value) && value >= 1 && value <= 1000000000000, conversionMessage) }),
    fields: [{ name: "name", label: "Unit name" }, { name: "conversion", label: "Conversion (thousandths)", numeric: true }], button: "Add unit", retry: "Retry same unit creation", refresh: "Refresh unit creation access",
  },
};
const persisted = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), product_id: z.string().uuid(), created_at: z.string().datetime({ offset: true }) });
const responseSchemas = {
  barcode: persisted.extend({ barcode: z.string().min(1).max(128).refine((value) => !/\s/.test(value) && Array.from(value).every((character) => {
    const code = character.charCodeAt(0);
    return code > 31 && (code < 127 || code > 159);
  })) }),
  unit: persisted.extend({ name: z.string().min(1).max(30).refine((value) => value === value.trim()), conversion_milli: z.number().int().safe().min(1).max(1_000_000_000_000) }),
};

export function ProductMetadataCreation({ kind, organizationId, productID, canWrite, busy, readable, readReady, startReady }: { kind: Kind; organizationId: string; productID: string; canWrite: boolean; busy: boolean; readable: boolean; readReady: () => boolean; startReady: () => boolean }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const definition = definitions[kind];
  const attemptKey = ["catalog-metadata-create-attempt", organizationId, productID, kind];
  const groupKey = ["catalog-metadata-create", organizationId, productID];
  const mutationKey = [...groupKey, kind];
  const access = useCatalogEditAccess(organizationId, definition.resource, productID, canWrite);
  const canStart = () => !busy && readReady() && startReady() && access.canSubmit();
  const recovery = useQuery<Attempt | null>({ queryKey: attemptKey, queryFn: () => null, initialData: null, enabled: false, gcTime: Infinity });
  const blank = Object.fromEntries(definition.fields.map(({ name }) => [name, ""]));
  const form = useForm<Record<string, string>, unknown, Record<string, unknown>>({ resolver: zodResolver(definition.schema), defaultValues: recovery.data?.input ?? blank });
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const pending = useIsMutating({ mutationKey, exact: true });
  const groupPending = useIsMutating({ mutationKey: groupKey });
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const clear = (attempt: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === attempt.key) client.setQueryData(attemptKey, null); };
  const retain = (attempt: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === attempt.key) client.setQueryData(attemptKey, { ...attempt, uncertain: true }); };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (attempt: Attempt) => {
      if (!readReady() || !access.canSubmit() || (!attempt.uncertain && !startReady())) throw new Error("Current product metadata is unavailable.");
      const parsed = responseSchemas[kind].safeParse(await apiRequest<unknown>(`/${definition.resource}`, { method: "POST", organizationId, body: attempt.body, idempotencyKey: attempt.key }));
      if (!parsed.success || parsed.data.organization_id !== organizationId || parsed.data.product_id !== productID || Object.entries(attempt.body).some(([key, value]) => (parsed.data as Record<string, unknown>)[key] !== value)) throw new Error("Unconfirmed catalog metadata creation response.");
    },
    onSuccess: (_saved, attempt) => {
      inFlight.current = false;
      if (mounted.current && readReady() && access.canSubmit()) { clear(attempt); form.reset(blank); } else retain(attempt);
      void client.invalidateQueries({ queryKey: [`product-metadata-${kind === "barcode" ? "barcodes" : "units"}`, organizationId, productID] });
      void client.invalidateQueries({ queryKey: ["products", organizationId] });
      void client.invalidateQueries({ queryKey: ["product", organizationId, productID] });
    },
    onError: (error, attempt) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) access.onDenied();
      const cached = client.getQueryData<Attempt | null>(attemptKey);
      const uncertain = attempt.uncertain || (cached?.key === attempt.key && cached.uncertain);
      const rejected = !uncertain && error instanceof ApiError && ((error.status === 409 && error.code === "conflict") || (error.status === 422 && error.code === "validation_error"));
      if (rejected) clear(attempt); else retain(attempt);
    },
  });
  const send = (attempt: Attempt) => {
    if (!mounted.current || inFlight.current || busy || !readReady() || !access.canSubmit() || client.isMutating({ mutationKey: groupKey }) > 0 || client.isMutating({ mutationKey: ["catalog-edit", organizationId, "product-metadata", productID], exact: true }) > 0) return;
    const cached = client.getQueryData<Attempt | null>(attemptKey);
    if (cached && cached.key !== attempt.key) return;
    const current = { ...attempt, uncertain: attempt.uncertain || Boolean(cached?.uncertain) };
    if (!current.uncertain && !startReady()) return;
    inFlight.current = true;
    client.setQueryData(attemptKey, current);
    mutation.mutate(current);
  };
  const working = mutation.isPending || pending > 0;
  const uncertain = Boolean(recovery.data) && !working;
  const locked = Boolean(recovery.data) || groupPending > 0 || busy || !access.allowed || !startReady();
  if (!readable) return null;
  const canConfirm = mutation.isSuccess && !recovery.data && access.canSubmit();
  const content = <DialogForm state={{ dirty: form.formState.isDirty, busy: working || form.formState.isSubmitting, uncertain, onDiscard: () => form.reset(blank), success: canConfirm, successMessage: "Saved. The server returned the persisted metadata." }} className="metadata-inline-form" aria-label={tr(definition.button)} noValidate onSubmit={(event) => {
    if (!canStart()) { event.preventDefault(); return; }
    void form.handleSubmit((values) => {
      if (client.getQueryData(attemptKey) || !canStart()) return;
      const body = kind === "barcode" ? { product_id: productID, barcode: values.barcode } : { product_id: productID, name: values.name, conversion_milli: values.conversion };
      send({ input: { ...form.getValues() }, body, key: crypto.randomUUID(), uncertain: false });
    })(event);
  }}>
    {definition.fields.map((field) => <Field key={field.name} label={tr(field.label)} error={form.formState.errors[field.name]?.message as string}>
      <input className={fieldClass} type="text" inputMode={field.numeric ? "numeric" : undefined} disabled={locked} {...form.register(field.name)} />
    </Field>)}
    {kind === "unit" && <p className="field-help"><Text value="Descriptive only. Saving this does not change stock quantities, the base unit, or pricing." /></p>}
    <DialogSubmit className="button" disabled={locked}>{tr(definition.button)}</DialogSubmit>
    {working && <p role="status"><Text value="Saving product metadata…" /></p>}
    {uncertain && <div><p role="alert"><Text value="The metadata creation is unconfirmed. Retry the same creation before changing the draft. Recovery remains in this session only; after a reload, inspect saved metadata before creating another." /></p><DialogSubmit type="button" className="button" disabled={!access.allowed || busy || groupPending > 0} onClick={() => { const attempt = client.getQueryData<Attempt | null>(attemptKey); if (attempt) send({ ...attempt, uncertain: true }); }}>{tr(definition.retry)}</DialogSubmit></div>}
    {!access.allowed && <div><p><Text value="Current catalog permission is required to create product metadata." /></p><button type="button" disabled={access.checking} onClick={() => void access.refresh()}>{tr(definition.refresh)}</button></div>}
    {mutation.isSuccess && !recovery.data && access.canSubmit() && <p className="success" role="status"><Text value="Saved. The server returned the persisted metadata." /></p>}
    {mutation.error && <p className="form-error" role="alert"><ErrorText error={mutation.error} /></p>}
    </DialogForm>;
  return <><ActionDialog title={definition.button} triggerLabel={locked && !recovery.data ? undefined : recovery.data ? definition.retry : definition.button} initialOpen={Boolean(recovery.data)}>{content}</ActionDialog>{locked && !recovery.data && <button type="button" className="button task-create-trigger" disabled>{tr(definition.button)}</button>}</>;
}
