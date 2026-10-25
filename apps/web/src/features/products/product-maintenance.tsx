import { formatQuantity } from "../../i18n/core";
import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass } from "../../app";
import { apiRequest } from "../../lib/api";
import { quantityText, scaledToInput } from "../../lib/decimal-input";
import { CatalogEditAccessNotice, CatalogEditRetry, editAttemptKey, useCatalogEditAccess, useCatalogEditRecovery, type EditAttempt } from "./catalog-edit-recovery";
import { currentCatalogDetailReady, productDetailSchema, readCatalogDetail } from "./catalog-detail-contract";
import type { ProductReadContext } from "./product-metadata-selection";
import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "../../ui/action-dialog";

export type MaintainedProduct = { id: string; sku: string; name: string; unit: string; safety_stock_milli: number; category_id?: string | null; archived_at?: string | null; lifecycle_version?: number };
const text = (maximum: number) => z.string().trim().min(1, "Enter a value.").refine((value) => [...value].length <= maximum, `Use at most ${maximum} characters.`);
const schema = z.object({ sku: text(80), name: text(200), safety: quantityText() });
type Input = z.output<typeof schema>;
type FormInput = z.input<typeof schema>;

export function ProductMaintenance({ organizationId, productID, canWrite, onSaved, readContext }: { organizationId: string; productID: string; canWrite: boolean; onSaved: (product: MaintainedProduct) => void; readContext?: ProductReadContext }) {
  return <ProductWorkspace key={`${organizationId}:${productID}`} organizationId={organizationId} productID={productID} canWrite={canWrite} onSaved={onSaved} readContext={readContext} />;
}

function ProductWorkspace({ organizationId, productID, canWrite, onSaved, readContext }: { organizationId: string; productID: string; canWrite: boolean; onSaved: (product: MaintainedProduct) => void; readContext?: ProductReadContext }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [editorRecord, setEditorRecord] = useState<MaintainedProduct | null>(() => client.getQueryData<EditAttempt<Input, MaintainedProduct>>(editAttemptKey(organizationId, "products", productID))?.original ?? null);
  const access = useCatalogEditAccess(organizationId, "products", productID, canWrite);
  const product = useQuery({
    queryKey: ["product", organizationId, productID],
    enabled: !readContext,
    queryFn: ({ signal }) => apiRequest<unknown>(`/products/${encodeURIComponent(productID)}`, { organizationId, signal }),
    // Validate both network responses and shared detail-cache entries.
    select: (value) => readCatalogDetail(value, productDetailSchema, organizationId, productID),
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const busy = product.isPending || product.fetchStatus !== "idle";
  const readable = product.isSuccess && !busy && (readContext?.readable ?? true);
  const ready = (activeOnly = false) => (readContext?.ready() ?? true) && currentCatalogDetailReady(client.getQueryState(["product", organizationId, productID]), productDetailSchema, organizationId, productID, { activeOnly });
  const writeAccess = { ...access, canSubmit: () => readable && ready() && access.canSubmit(), canStart: () => readable && ready(true) && access.canSubmit() };
  return <section className="product-maintenance" aria-label={tr("Product details")}>
    <h3><Text value="Product details and safety stock" /></h3>
    {!readContext && (busy ? <p role="status"><Text value="Loading product details…" /></p> : product.isError && <div role="alert"><p>{<ErrorText error={product.error} />}</p><button type="button" onClick={() => void product.refetch()}><Text value="Retry product details" /></button></div>)}
    {readable && product.data && <>
      <p>{product.data.sku} · {product.data.name}</p>
      <p><Text value="Base unit:" />{" "}{product.data.unit}. <Text value="Safety stock" />: {formatQuantity(product.data.safety_stock_milli, locale)}{" "}{product.data.unit}</p>
      <p><Text value="Editing keeps the product identity, base unit, balances and history. Safety stock affects current planning; changing a SKU changes future catalog lookup, not historical records." /></p>
      {product.data.archived_at ? <p role="status"><Text value="This catalog record is archived. Restore it before editing." /></p> : access.allowed ? (!editorRecord && <button type="button" onClick={() => { if (writeAccess.canStart()) setEditorRecord(product.data); }}><Text value="Edit product details" /></button>) : <CatalogEditAccessNotice access={access} />}
    </>}
    {editorRecord && access.allowed && <ActionDialog title="Edit product details" triggerLabel="Edit product details" triggerIcon={false} initialOpen><ProductEditor organizationId={organizationId} product={editorRecord} access={writeAccess} concealed={!readable} onSaved={(updated) => { setEditorRecord(null); onSaved(updated); }} onReload={async () => { setEditorRecord(null); if (readContext) await readContext.retry(); else await product.refetch(); }} /></ActionDialog>}
  </section>;
}

function ProductEditor({ organizationId, product, access, concealed, onSaved, onReload }: { organizationId: string; product: MaintainedProduct; access: ReturnType<typeof useCatalogEditAccess> & { canStart: () => boolean }; concealed: boolean; onSaved: (product: MaintainedProduct) => void; onReload: () => Promise<void> }) {
  const { formId, close } = useActionDialog();
  const { t: tr } = useI18n();
  const save = useCatalogEditRecovery<Input, MaintainedProduct>({
    organizationId, resource: "products", id: product.id, record: product, canSubmit: access.canSubmit, canStart: access.canStart, onDenied: access.onDenied,
    body: (values, original) => ({ sku: values.sku, name: values.name, safety_stock_milli: Number(values.safety), expected_sku: original.sku, expected_name: original.name, expected_safety_stock_milli: original.safety_stock_milli }),
    parse: (value, current) => {
      const parsed = productDetailSchema.safeParse(value);
      return parsed.success && parsed.data.id === product.id && parsed.data.organization_id === organizationId && parsed.data.unit === current.original.unit && parsed.data.sku === current.body.sku && parsed.data.name === current.body.name && parsed.data.safety_stock_milli === current.body.safety_stock_milli ? parsed.data : null;
    },
    onConfirmed: onSaved, invalidate: ["products", "supplier-products", "inventory", "movements", "forecasts", "risks", "recommendations"],
  });
  const defaults = (record: MaintainedProduct): FormInput => ({ sku: record.sku, name: record.name, safety: scaledToInput(record.safety_stock_milli) });
  const form = useForm<FormInput, unknown, Input>({ resolver: zodResolver(schema), defaultValues: save.attempt ? { ...save.attempt.input, safety: scaledToInput(save.attempt.input.safety) } : defaults(save.original) });
  useDialogForm({ dirty: form.formState.isDirty, busy: save.working || form.formState.isSubmitting, uncertain: save.uncertain, onDiscard: () => form.reset(defaults(save.original)) });
  // Keep the form controller and immutable attempt mounted while concealing its
  // fields. A recovering read must not replace an unsaved draft or expectations.
  if (concealed) return null;
  return <form id={formId} className="metadata-inline-form" aria-label={tr("Edit product details")} noValidate onSubmit={(event) => {
    if (!access.canStart()) { event.preventDefault(); return; }
    void form.handleSubmit(save.submit)(event);
  }}>
    <fieldset className="product-maintenance-fields" disabled={save.locked || !access.canStart()}>
      <legend><Text value="Product identity and safety policy" /></legend>
      <Field label={tr("Product SKU")} error={form.formState.errors.sku?.message}><input className={fieldClass} {...form.register("sku")} /></Field>
      <Field label={tr("Product display name")} error={form.formState.errors.name?.message}><input className={fieldClass} {...form.register("name")} /></Field>
      <Field label={tr("Product safety stock (product units)")} error={form.formState.errors.safety?.message}><input className={fieldClass} type="text" inputMode="decimal" {...form.register("safety")} /></Field>
      <DialogSubmit className="button" disabled={save.locked || !access.canStart()}>{save.working ? tr("Saving product details…") : tr("Save product details")}</DialogSubmit>
    </fieldset>
    <button type="button" disabled={save.locked} onClick={close}><Text value="Discard product detail edits" /></button>
    <CatalogEditRetry uncertain={save.uncertain} retry={save.retry} />
    {save.error && !save.attempt && <div role="alert"><p><ErrorText error={save.error} /></p>{save.canReload && <button type="button" onClick={() => void onReload()}><Text value="Reload latest product details" /></button>}</div>}
  </form>;
}
