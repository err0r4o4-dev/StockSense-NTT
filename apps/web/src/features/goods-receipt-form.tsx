import { useDocumentProductLabels } from "./products/product-identity";
import { PackageCheck } from "lucide-react";
import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "../ui/action-dialog";
import { Select } from "../ui/select";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { InfoDetails } from "../ui/info-details";
import { useEffect, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import { receiptSchema as schema } from "./receipt-line-contract";
import { scaledToInput } from "../lib/decimal-input";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../app";
import { ApiError, apiRequest, list } from "../lib/api";
import { stockAccess } from "./inventory-access";
import { useReceivingDocuments, SavedDocumentQuantities } from "./receiving-documents";
import { ReferenceSelect } from "./reference-selects";
import { PaginationBar } from "../ui/operational-primitives";

const resultSchema = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), status: z.enum(["partially_received", "completed"]), created_at: z.string().datetime({ offset: true }) });
type Input = z.output<typeof schema>;
type Attempt = { input: Input; key: string; uncertain?: boolean };
type Noun = "purchase-orders" | "transfers";
const defaults = () => ({ id: "", items: [{ product_id: "", quantity_milli: "0", rejected_milli: "0", rejection_reason: "" }] });

export function GoodsReceiptForm({ noun, selectDocument = false }: { noun: Noun; selectDocument?: boolean }) {
  const { organizationId } = useOrganization();
  return <ActionDialog placement="page" icon={PackageCheck} variant="primary" key={`${organizationId}:${noun}`} title={noun === "transfers" ? "Receive transfer" : "Receive order"} triggerLabel={noun === "transfers" ? "Receive transfer" : "Receive order"} size="large"><ReceiptAccess organizationId={organizationId} noun={noun} selectDocument={selectDocument} /></ActionDialog>;
}

function ReceiptAccess({ organizationId, noun, selectDocument }: { organizationId: string; noun: Noun; selectDocument: boolean }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const denialKey = ["receipt-access-denied", organizationId, noun];
  const denial = useQuery({ queryKey: denialKey, queryFn: () => false, initialData: false, enabled: false, gcTime: Infinity });
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", ""), retry: false });
  const canSubmit = () => {
    const current = client.getQueryState(["organizations"]);
    return Boolean(organizationId && !client.getQueryData(denialKey) && current?.status === "success" && current.fetchStatus === "idle" && stockAccess(current.data, organizationId));
  };
  const canManage = Boolean(organizationId && !denial.data && organizations.isSuccess && organizations.fetchStatus === "idle" && stockAccess(organizations.data, organizationId));
  if (canManage) return <ReceiptForm organizationId={organizationId} noun={noun} selectDocument={selectDocument} canSubmit={canSubmit} onDenied={() => { client.setQueryData(denialKey, true); void client.invalidateQueries({ queryKey: ["organizations"] }); }} />;
  return <section className="panel" aria-label={tr("{p0} receiving access", { p0: noun === "transfers" ? "Transfer" : "Purchase" })}>
    <h2>{noun === "transfers" ? tr("Receive transfer") : tr("Receive order")}</h2>
    <p role={organizations.fetchStatus !== "idle" ? "status" : undefined}>{organizations.fetchStatus !== "idle" ? tr("Checking current receiving access…") : tr("Current stock permission is required to record or retry receipts. Saved receipt history remains read-only.")}</p>
    {denial.data && <p className="form-error" role="alert"><Text value="The server denied receiving. Refresh your access and check the document branch before retrying." /></p>}
    <button className="secondary-button" disabled={organizations.fetchStatus !== "idle"} onClick={() => { client.setQueryData(denialKey, false); void client.invalidateQueries({ queryKey: ["organizations"] }); }}><Text value="Refresh receiving access" /></button>
  </section>;
}

function ReceiptForm({ organizationId, noun, selectDocument, canSubmit, onDenied }: { organizationId: string; noun: Noun; selectDocument: boolean; canSubmit: () => boolean; onDenied: () => void }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const attemptKey = ["receipt-attempt", organizationId, noun];
  const mutationKey = ["receive-goods", organizationId, noun];
  const [attempt, setAttempt] = useState<Attempt | null>(() => {
    const recovered = client.getQueryData<Attempt>(attemptKey);
    return recovered ? { ...recovered, uncertain: true } : null;
  });
  const form = useForm<z.input<typeof schema>, unknown, Input>({ resolver: zodResolver(schema), defaultValues: attempt ? { id: attempt.input.id, items: attempt.input.items.map((item) => ({ ...item, quantity_milli: scaledToInput(item.quantity_milli), rejected_milli: scaledToInput(item.rejected_milli) })) } : defaults() });
  const [status, setStatus] = useState(noun === "purchase-orders" ? "released" : "in_transit");
  const [offset, setOffset] = useState(0);
  const documents = useReceivingDocuments(organizationId, noun, status, offset, selectDocument);
  const documentID = form.watch("id");
  const lines = useFieldArray({ control: form.control, name: "items" });
  const values = form.watch("items");
  const resetLines = () => lines.replace(defaults().items);
  const selected = documents.isSuccess && documents.fetchStatus === "idle" ? documents.data.items.find((item) => item.id === documentID) : undefined;
  const productLabels = useDocumentProductLabels(selected?.items.map((item) => item.product_id) ?? []);
  const selectionCurrent = (input: Input) => {
    if (!selectDocument) return true;
    const current = client.getQueryState<NonNullable<typeof documents.data>>([noun, organizationId, "receiving", status, offset]);
    return current?.status === "success" && current.fetchStatus === "idle" && current.data?.items.some((document) => document.id === input.id && input.items.every((line) => document.items.some((item) => item.product_id === line.product_id)));
  };
  const pendingWrites = useIsMutating({ mutationKey, exact: true });
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => client.getQueryCache().subscribe((event) => {
    if (event.type === "removed" && event.query.queryKey[0] === "receipt-attempt" && event.query.queryKey[1] === organizationId && event.query.queryKey[2] === noun) {
      const settled = event.query.state.data as Attempt | undefined;
      setAttempt((current) => current?.key === settled?.key ? null : current);
    }
  }), [client, organizationId, noun]);
  const clearAttempt = (current: Attempt) => {
    if (client.getQueryData<Attempt>(attemptKey)?.key === current.key) client.removeQueries({ queryKey: attemptKey, exact: true });
    if (mounted.current) setAttempt(null);
  };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (current: Attempt) => {
      if (!canSubmit()) throw new Error("Current stock permission is required.");
      const parsed = resultSchema.safeParse(await apiRequest<unknown>(`/${noun}/${current.input.id}/receive`, { method: "POST", body: { items: current.input.items }, organizationId, idempotencyKey: current.key }));
      if (!parsed.success || parsed.data.id !== current.input.id || parsed.data.organization_id !== organizationId) throw new Error("Unconfirmed receiving response.");
      return parsed.data;
    },
    onSuccess: (_result, current) => {
      inFlight.current = false;
      if (mounted.current) { clearAttempt(current); form.reset(defaults()); }
      else if (client.getQueryData<Attempt>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, { ...current, uncertain: true });
      for (const prefix of [noun, "receipts", "inventory", "movements", "inventory-counts", "dashboard"]) void client.invalidateQueries({ queryKey: [prefix, organizationId] });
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
    if (inFlight.current || !mounted.current || !canSubmit() || client.isMutating({ mutationKey, exact: true }) > 0) return;
    const cached = client.getQueryData<Attempt>(attemptKey);
    const pending = cached?.key === current.key ? { ...current, uncertain: current.uncertain || cached.uncertain } : current;
    inFlight.current = true;
    setAttempt(pending);
    client.setQueryDefaults(["receipt-attempt"], { gcTime: Infinity });
    client.setQueryData(attemptKey, pending);
    mutation.mutate(pending);
  };
  const working = mutation.isPending || pendingWrites > 0;
  const uncertain = Boolean(attempt) && !working;
  const dialog = useActionDialog();
  useDialogForm({ dirty: form.formState.isDirty, busy: working || form.formState.isSubmitting, uncertain, onDiscard: () => form.reset(defaults()), success: mutation.isSuccess, successMessage: "Receipt accepted by the server. Saved document, receipt history and inventory are refreshing." });
  return <form id={dialog.formId} data-navigation-dirty={form.formState.isDirty} className="panel form-panel" noValidate onSubmit={form.handleSubmit((input) => { if (!attempt && selectionCurrent(input)) send({ input, key: crypto.randomUUID() }); })}>
    <p className="field-help"><Text value="Record accepted or rejected quantities for a saved document." /></p>
    <InfoDetails summary="About receipt quantities"><ul><li><Text value="Receipt quantities are records, not current stock." /></li><li><Text value="Remaining quantities, including rejected goods, are checked when saving." /></li></ul></InfoDetails>
    <fieldset className="receipt-inputs" aria-label={tr("Receipt inputs")} disabled={Boolean(attempt) || working}>
      {selectDocument ? <>
      <Field label="Receiving status"><Select className={fieldClass} value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0); form.setValue("id", ""); resetLines(); }}><option value={noun === "purchase-orders" ? "released" : "in_transit"}>{tr(noun === "purchase-orders" ? "released" : "in_transit")}</option><option value="partially_received">{tr("partially_received")}</option></Select></Field>
      {documents.isFetching && <p role="status"><Text value="Loading receiving documents…" /></p>}
      {documents.isError && <div role="alert"><Text value="Unable to load receiving documents." /><button type="button" onClick={() => void documents.refetch()}><Text value="Retry" /></button></div>}
      <Field label={noun === "transfers" ? tr("Transfer ID") : tr("Purchase order ID")} error={form.formState.errors.id?.message}><Select className={fieldClass} {...form.register("id", { onChange: () => resetLines() })}><option value="">{tr("Choose a saved document")}</option>{documentID && !selected && <option value={documentID}>{tr("Saved document")}</option>}{documents.isSuccess && documents.fetchStatus === "idle" && documents.data.items.map((item) => <option key={item.id} value={item.id}>{item.supplier_name || item.source_name || tr("Location name unavailable")} → {item.location_name || item.destination_name || tr("Location name unavailable")} · {tr(item.status)}</option>)}</Select></Field>
      <PaginationBar label={tr("Receiving document pages")} page={Math.floor(offset / 20) + 1} previousDisabled={!offset || documents.isFetching} nextDisabled={documents.isFetching || documents.data?.next_offset == null || offset >= 100000} onPrevious={() => { setOffset(Math.max(0, offset - 20)); form.setValue("id", ""); resetLines(); }} onNext={() => { if (documents.data?.next_offset != null) { setOffset(documents.data.next_offset); form.setValue("id", ""); } }} previousLabel={<Text value="Previous page" />} nextLabel={<Text value="Next page" />} pageLabel={<Text value="Page" />} />
      {selected && <><details><summary>{tr("Technical details")}</summary><p className="resource-id">{tr("Document ID")}: {selected.id}</p></details><SavedDocumentQuantities items={selected.items} /></>}
    </> : <Field label={noun === "transfers" ? tr("Transfer ID") : tr("Purchase order ID")} error={form.formState.errors.id?.message}><input className={fieldClass} {...form.register("id")} /></Field>}
      {lines.fields.map((line, index) => {
        const productID = values[index]?.product_id;
        const error = form.formState.errors.items?.[index];
        return <fieldset className="approval-step" key={line.id}>
          <legend>{tr("Item")} {index + 1}</legend>
          {selectDocument ? <Field label={index ? tr("Received product {p0}", { p0: index + 1 }) : tr("Received product")} error={error?.product_id?.message}><Select className={fieldClass} {...form.register(`items.${index}.product_id`)}><option value="">{tr("Select a product")}</option>{productID && !selected?.items.some((item) => item.product_id === productID) && <option value={productID}>{tr("Saved product")}</option>}{selected?.items.map((item) => <option key={item.product_id} value={item.product_id}>{productLabels.get(item.product_id) ?? tr("Product details unavailable")}</option>)}</Select></Field> : <ReferenceSelect resource="products" label={index ? tr("Received product {p0}", { p0: index + 1 }) : tr("Received product")} name={`items.${index}.product_id`} register={form.register as never} error={error?.product_id?.message} paginated current={productID ? { id: productID, name: tr("Saved product") } : undefined} />}
          <Field label={index ? tr("Accepted quantity {p0} (product units)", { p0: index + 1 }) : tr("Accepted quantity (product units)")} error={error?.quantity_milli?.message}><input className={fieldClass} type="text" inputMode="decimal" {...form.register(`items.${index}.quantity_milli`)} /></Field>
          <Field label={index ? tr("Damaged / rejected quantity {p0} (product units)", { p0: index + 1 }) : tr("Damaged / rejected quantity (product units)")} error={error?.rejected_milli?.message}><input className={fieldClass} type="text" inputMode="decimal" {...form.register(`items.${index}.rejected_milli`)} /></Field>
          <Field label={index ? tr("Damage / rejection reason {p0}", { p0: index + 1 }) : tr("Damage / rejection reason")} error={error?.rejection_reason?.message}><input className={fieldClass} placeholder={tr("e.g. Broken packaging, moisture ingress")} {...form.register(`items.${index}.rejection_reason`)} /></Field>
          <button type="button" className="secondary-button" disabled={lines.fields.length === 1} onClick={() => lines.remove(index)}>{tr("Remove item")} {index + 1}</button>
        </fieldset>;
      })}
      <button type="button" className="secondary-button" disabled={lines.fields.length >= 100} onClick={() => lines.append(defaults().items[0])}>{tr("Add line item")}</button>
      {form.formState.errors.items?.root?.message && <p role="alert">{tr(form.formState.errors.items.root.message)}</p>}
    </fieldset>
    {working && <p role="status"><Text value="Saving the receipt. Do not submit a replacement while its outcome is unknown." /></p>}
    {(mutation.isError || uncertain) && <p className="form-error" role="alert">{uncertain ? tr("The receipt outcome is unconfirmed. Retry the same receipt to reconcile it; do not create a replacement. Recovery details remain in this session only; after a reload, inspect saved receipts before submitting again.") : tr("The server rejected this receipt. Check the saved document, product and quantities before trying again.")}</p>}
    {uncertain ? <DialogSubmit className="button" type="button" onClick={() => attempt && send(attempt)}><Text value="Retry same receipt" /></DialogSubmit> : <DialogSubmit className="button" disabled={working || (selectDocument && !selected)}>{working ? tr("Processing…") : noun === "transfers" ? tr("Receive transfer") : tr("Receive order")}</DialogSubmit>}
    {mutation.isSuccess && <p role="status"><Text value="Receipt accepted by the server. Saved document, receipt history and inventory are refreshing." /></p>}
  </form>;
}
