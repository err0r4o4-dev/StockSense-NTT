import { FileUp } from "lucide-react";
import { Select } from "../../ui/select";
import { Link } from "react-router-dom";
import { DialogLifecycle, DialogSubmit } from "../../ui/action-dialog";
import { RoutedActionDialog } from "../../ui/routed-action-dialog";
import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { formatQuantity } from "../../i18n/core";
import { Text } from "../../i18n/text";
import { InfoDetails } from "../../ui/info-details";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Field, Page, fieldClass, useOrganization } from "../../app";
import { apiRequest, list } from "../../lib/api";
import { ReferenceSelect } from "../reference-selects";
import { MAX_CSV_BYTES, parseSalesCSVBytes, reviewSalesCSV, salesFields, type ParsedSalesCSV, type SalesMapping, type SalesQuantityUnit, type SalesRow } from "./csv";
import { MAX_EXCEL_BYTES, parseSalesExcelBytes, type ParsedSalesExcel } from "./excel";
import { loadProductReferences, resolveProductReferences, type ProductReferenceIndex, type ProductReferenceKind } from "./product-references";
import { ImportHistory } from "./import-history";
import { useSalesImportRecovery } from "./sales-import-recovery";
import "./sales-import.css";
import { LiveRefresh } from "../realtime/live-data";

const labels = { source_id: "Source row ID", product_id: "Product UUID", date: "Sale date", quantity_milli: "Quantity" };
const emptyMapping = (): SalesMapping => ({ source_id: -1, product_id: -1, date: -1, quantity_milli: -1 });
const isExcelFile = (name: string) => /\.xlsx$/i.test(name);
const formatFileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export function SalesImport({ view }: { view?: string } = {}) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", "") });
  const role = organizations.data?.items.find((organization) => organization.id === organizationId)?.role;
  const canImport = organizations.isSuccess && Boolean(role && ["organization_admin", "branch_manager", "inventory_operator"].includes(role));
  const me = useQuery({ queryKey: ["me"], queryFn: ({ signal }) => apiRequest<{ subject?: unknown }>("/me", { signal }), enabled: canImport, retry: false });
  const subject = typeof me.data?.subject === "string" ? me.data.subject : "";
  return <Page title={view === "new" ? "Import sales data" : view === "history" ? "Sales import history" : tr("Sales import")} description={tr("Map and review sales observations before the API validates and saves them. Sales imports never change inventory balances.")}>
    {organizations.isPending && <p role="status"><Text value="Checking import permissions…" /></p>}
    {organizations.isError && <div role="alert"><p><Text value="Unable to verify import permissions." /></p><button onClick={() => void organizations.refetch()}><Text value="Retry permissions" /></button></div>}
    {view !== "history" && organizations.isSuccess && !canImport && <p><Text value="Stock permission is required to import sales. Select an authorized organization or ask its administrator." /></p>}
    {canImport && <RoutedActionDialog placement="page" icon={FileUp} variant="primary" key={`${organizationId}:${subject}`} title="Import sales data" triggerLabel="Import sales data" size="large" direct={view === "new"} returnTo="/sales/history"><ImportWorkspace organizationId={organizationId} subject={subject} historyLink={view === "new"} /></RoutedActionDialog>}
    {organizations.isSuccess && role && <ImportHistory key={`history:${organizationId}`} organizationId={organizationId} />}
  </Page>;
}

function ImportWorkspace({ organizationId, subject, historyLink }: { organizationId: string; subject: string; historyLink: boolean }) {
  const { t: tr, locale } = useI18n();
  const form = useForm<{ branch_id: string }>({ defaultValues: { branch_id: "" } });
  const branch = form.watch("branch_id");
  const [source, setSource] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState(0);
  const [parsed, setParsed] = useState<ParsedSalesCSV | ParsedSalesExcel>();
  const [mapping, setMapping] = useState<SalesMapping>(emptyMapping);
  const [quantityUnit, setQuantityUnit] = useState<SalesQuantityUnit>("product");
  const [referenceKind, setReferenceKind] = useState<ProductReferenceKind>("uuid");
  const referenceKindRef = useRef<ProductReferenceKind>("uuid");
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const [reviewOffset, setReviewOffset] = useState(0);
  const [review, setReview] = useState<{ signature: string; subject: string; rows: SalesRow[]; issues: string[]; referenceIndex?: ProductReferenceIndex }>();
  const recovery = useSalesImportRecovery(organizationId, () => discard());
  const fileInput = useRef<HTMLInputElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const readSequence = useRef(0);
  const readAbort = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => { readSequence.current++; readAbort.current?.abort(); }, []);
  const references = useQuery({
    queryKey: ["sales-import-references", organizationId, referenceKind],
    enabled: referenceKind !== "uuid",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: ({ signal }) => {
      if (referenceKind === "uuid") throw new Error("UUID references do not require catalog resolution.");
      return loadProductReferences(organizationId, referenceKind, signal);
    },
  });
  const referencesReady = referenceKind === "uuid" || references.isSuccess && !references.isFetching;
  const signature = JSON.stringify([source, branch, mapping, quantityUnit, fileName, referenceKind, referenceKind === "uuid" ? 0 : references.dataUpdatedAt]);
  const currentReferenceIndex = referenceKind === "uuid" ? undefined : references.data;
  const currentReview = referencesReady && review?.signature === signature && review.referenceIndex === currentReferenceIndex ? review : undefined;
  const sourceHasIssue = Boolean(currentReview?.issues.some((issue) => issue === "Enter an import source label of 1–200 characters."));
  useEffect(() => {
    if (currentReview) reviewHeading.current?.focus();
  }, [currentReview]);

  async function readFile(file?: File) {
    if (recovery.locked || !recovery.allowed) return;
    const sequence = ++readSequence.current;
    readAbort.current?.abort();
    const abort = new AbortController();
    readAbort.current = abort;
    setParsed(undefined);
    setReview(undefined);
    setMapping(emptyMapping());
    setFileError("");
    setFileName(file?.name ?? "");
    setFileSize(file?.size ?? 0);
    setReading(false);
    if (!file) return;
    const isCsv = /\.csv$/i.test(file.name);
    const isExcel = /\.xlsx$/i.test(file.name);
    if (!isCsv && !isExcel) { setFileError("Choose a UTF-8 CSV or XLSX workbook. Macro-enabled Excel files are not supported."); return; }
    if (file.size > (isExcel ? MAX_EXCEL_BYTES : MAX_CSV_BYTES)) { setFileError(isExcel ? "Excel file size must not exceed 4 MiB." : "CSV file size must not exceed 1 MiB."); return; }
    setReading(true);
    try {
      const buffer = await file.arrayBuffer();
      if (sequence !== readSequence.current) return;
      const next = isExcel ? await parseSalesExcelBytes(new Uint8Array(buffer), { signal: abort.signal }) : parseSalesCSVBytes(new Uint8Array(buffer));
      const currentKind = referenceKindRef.current;
      const quantityColumn = next.headers.indexOf("quantity") >= 0 ? next.headers.indexOf("quantity") : next.headers.indexOf("quantity_milli");
      setParsed(next);
      setQuantityUnit(next.headers[quantityColumn] === "quantity_milli" ? "milli" : "product");
      setMapping(Object.fromEntries(salesFields.map((field) => [field, field === "quantity_milli" ? quantityColumn : next.headers.indexOf(field === "product_id" && currentKind !== "uuid" ? currentKind : field)])) as SalesMapping);
    } catch (error) {
      if (sequence === readSequence.current && !abort.signal.aborted) setFileError(error instanceof Error ? error.message : "Unable to read this file. Choose it again.");
    } finally { if (sequence === readSequence.current) setReading(false); }
  }

  function reviewRows() {
    if (!parsed || !referencesReady || recovery.locked || !recovery.current()) return;
    const resolution = referenceKind !== "uuid" && references.data ? resolveProductReferences(parsed, mapping, references.data) : { parsed, issues: [] };
    const result = reviewSalesCSV(resolution.parsed, mapping, branch, undefined, quantityUnit);
    const issues = [...resolution.issues, ...result.issues].map((issue) => `Row ${issue.row} · ${issue.field === "mapping" ? "Column mapping" : issue.field === "branch_id" ? "Import branch" : labels[issue.field]}: ${issue.message}`);
    if (!source.trim() || source.length > 200) issues.unshift("Enter an import source label of 1–200 characters.");
    if (new TextEncoder().encode(JSON.stringify({ source, rows: result.rows })).length > 2_097_152) issues.unshift("These mapped rows exceed the 2 MiB API request limit after JSON encoding. Split the source file into smaller batches and review each separately.");
    setReviewOffset(0);
    setReview({ signature, subject, rows: result.rows, issues, referenceIndex: currentReferenceIndex });
  }

  const discard = () => {
    readSequence.current++; readAbort.current?.abort();
    form.reset(); setSource(""); setFileName(""); setFileSize(0); setParsed(undefined);
    setMapping(emptyMapping()); setQuantityUnit("product"); setReferenceKind("uuid"); referenceKindRef.current = "uuid";
    setFileError(""); setReading(false); setReviewOffset(0); setReview(undefined);
    if (fileInput.current) fileInput.current.value = "";
  };
  return <section data-navigation-draft data-navigation-dirty={Boolean(fileName || source || branch)} className="panel sales-import" aria-label={tr("Sales CSV review")}>
    <DialogLifecycle dirty={Boolean(fileName || source || branch)} busy={reading || recovery.working} uncertain={Boolean(recovery.attempt)} onDiscard={discard} success={Boolean(recovery.result)} successMessage={recovery.result ? tr("Import {p0}: {p1} inserted, {p2} duplicates.", { p0: recovery.result.id, p1: recovery.result.inserted, p2: recovery.result.duplicates }) : undefined} />
    <h2><Text value="Review a sales export" /></h2>
    <p className="field-help"><Text value="Upload a CSV or XLSX file, review the rows, then confirm the import." /></p>
    <InfoDetails summary="About this import"><ul><li><Text value="Supported files: CSV up to 1 MiB or XLSX up to 4 MiB." /></li><li><Text value="Files can contain up to 10,000 rows and 50 columns." /></li><li><Text value="Use product quantities such as 1 or 1.25. Review always shows product units." /></li><li><Text value="Nothing is uploaded before you confirm the reviewed rows." /></li></ul></InfoDetails>
    <fieldset className="sales-import-fields" disabled={recovery.locked || !recovery.allowed}>
      <legend><Text value="Import context" /></legend>
      <ReferenceSelect resource="branches" label={tr("Import branch")} name="branch_id" register={form.register} paginated />
      <Field label={tr("Product reference type")}><Select className={fieldClass} value={referenceKind} onChange={(event) => {
        const next = event.target.value as ProductReferenceKind;
        referenceKindRef.current = next;
        setReferenceKind(next);
        setReview(undefined);
        if (parsed) setMapping({ ...mapping, product_id: parsed.headers.indexOf(next === "uuid" ? "product_id" : next) });
      }}><option value="uuid"><Text value="Saved product UUID" /></option><option value="sku"><Text value="Exact saved SKU" /></option><option value="barcode"><Text value="Exact saved barcode" /></option></Select></Field>
      <Field label={tr("Import source label")} error={sourceHasIssue ? "Enter an import source label of 1–200 characters." : undefined}><input className={fieldClass} value={source} maxLength={200} onChange={(event) => { setSource(event.target.value); }} /></Field>
      <Field label={tr("Sales CSV file")}><input ref={fileInput} className={`${fieldClass} sales-file-input`} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => void readFile(event.target.files?.[0])} /></Field>
      <p className="sales-file-state" aria-live="polite">
        {fileName ? <>{!parsed && <strong>{fileName}</strong>}{parsed && <span>{isExcelFile(fileName) ? "XLSX" : "CSV"} · {parsed.records.length} <Text value="row ready for review" /></span>}{fileSize > 0 && <span className="sales-file-size">{formatFileSize(fileSize)}</span>}</> : <Text value="No file selected" />}
      </p>
    </fieldset>
    {referenceKind !== "uuid" && <div>
      {references.isFetching && <p role="status"><Text value="Loading saved product references…" /></p>}
      {references.isError && <div role="alert"><p>{<ErrorText error={references.error} />}</p><button className="secondary-button" disabled={recovery.locked || references.isFetching} onClick={() => { setReview(undefined); void references.refetch(); }}><Text value="Retry product references" /></button></div>}
      {references.isSuccess && !references.isFetching && <><p className="field-help">{references.data.size} {" "}<Text value="saved product references loaded." /></p><InfoDetails summary="About product references"><ul><li><Text value="Matching preserves case and leading zeros." /></li><li><Text value="Ownership is checked again when the import is saved." /></li></ul></InfoDetails><LiveRefresh className="secondary-button" disabled={recovery.locked} onClick={() => { setReview(undefined); void references.refetch(); }}><Text value="Refresh product references" /></LiveRefresh></>}
    </div>}
    {reading && <p role="status"><Text value="Reading sales file…" /></p>}
    {fileError && <p className="form-error" role="alert">{tr(fileError)}</p>}
    {!parsed && !reading && !fileError && <p className="field-help"><Text value="Choose a CSV or XLSX file to map its columns." /></p>}
    {parsed && <>
      <p>{fileName}{"sheet" in parsed && parsed.sheet ? ` · ${parsed.sheet}` : ""}: {parsed.records.length} {" "}<Text value="data rows ready for review." /></p>
      <fieldset className="sales-import-fields" disabled={recovery.locked || !recovery.allowed}>
        <legend><Text value="Column mapping" /></legend>
        {salesFields.map((field) => <Field key={field} label={tr("{p0} column", { p0: tr(field === "product_id" && referenceKind !== "uuid" ? referenceKind === "sku" ? "Product SKU" : "Product barcode" : labels[field]) })}><Select className={fieldClass} value={mapping[field]} onChange={(event) => {
          const column = Number(event.target.value);
          setMapping({ ...mapping, [field]: column });
          if (field === "quantity_milli") setQuantityUnit(parsed.headers[column] === "quantity_milli" ? "milli" : "product");
          setReview(undefined);
        }}>
          <option value={-1}><Text value="Choose a CSV column" /></option>
          {parsed.headers.map((header, index) => <option key={index} value={index}>{header}</option>)}
        </Select></Field>)}
        <Field label={tr("Quantity values in file")}><Select className={fieldClass} value={quantityUnit} aria-describedby="sales-quantity-help" onChange={(event) => { setQuantityUnit(event.target.value as SalesQuantityUnit); setReview(undefined); }}>
          <option value="product"><Text value="Product units (1 = one unit)" /></option>
          <option value="milli"><Text value="Thousandths (1000 = one unit)" /></option>
        </Select></Field>
        <p id="sales-quantity-help" className="field-help"><Text value={quantityUnit === "product" ? "Enter quantities in product units, for example 1 or 1.25. Up to 3 decimal places are supported." : "This file uses thousandths: 1000 = 1 product unit. Review converts these values to product units."} /></p>
      </fieldset>
      <p className="field-help"><Text value="Column names match your file's header row." /></p>
      {!currentReview && <DialogSubmit type="button" className="button" disabled={recovery.locked || !recovery.allowed || reading || !referencesReady} onClick={reviewRows}><Text value="Review sales rows" /></DialogSubmit>}
      {currentReview && <button type="button" className="secondary-button" disabled={recovery.locked || !recovery.allowed || reading || !referencesReady} onClick={reviewRows}><Text value="Review sales rows" /></button>}
    </>}
    {currentReview && (currentReview.issues.length ? <div className="sales-import-issues form-error" role="alert"><h3 ref={reviewHeading} tabIndex={-1}><Text value="Resolve data quality issues before importing" /></h3><p>{currentReview.issues.length} {" "}<Text value="issues found. Correct the CSV or mapping, then review again." /></p><ul>{currentReview.issues.slice(0, 100).map((issue, index) => <li key={index}>{tr(issue.replace(/^Row (\d+) · ([^:]+): (.*)$/, (_match, row: string, field: string, message: string) => `${tr("Row")} ${row} · ${tr(field)}: ${tr(message)}`))}</li>)}</ul>{currentReview.issues.length > 100 && <p><Text value="Showing the first 100 issues." /></p>}</div> : <div className="sales-import-review">
      <h3 ref={reviewHeading} tabIndex={-1}><Text value="Confirm" />{" "}{currentReview.rows.length} {" "}<Text value="reviewed rows" /></h3>
      <p><Text value="Inspect every page before confirming. The API revalidates every row, branch access and product ownership atomically. Source IDs are deduplicated across this organization, not just this source label." /></p>
      <p aria-live="polite"><Text value="Rows" />{" "}{reviewOffset + 1}–{Math.min(reviewOffset + 20, currentReview.rows.length)} {" "}<Text value="of" />{" "}{currentReview.rows.length}</p>
      <div className="table-wrap"><table aria-label={tr("Reviewed sales rows")}><thead><tr>{referenceKind !== "uuid" && <th scope="col"><Text value="CSV product reference" /></th>}{salesFields.map((field) => <th scope="col" key={field}>{tr(field === "quantity_milli" ? "Quantity (product units)" : labels[field])}</th>)}</tr></thead><tbody>{currentReview.rows.slice(reviewOffset, reviewOffset + 20).map((row, index) => <tr key={index}>{referenceKind !== "uuid" && <td>{parsed?.records[reviewOffset + index][mapping.product_id]}</td>}{salesFields.map((field) => <td key={field}>{field === "quantity_milli" ? formatQuantity(row.quantity_milli, locale) : row[field]}</td>)}</tr>)}</tbody></table></div>
      {currentReview.rows.length > 20 && <nav className="sales-import-pagination" aria-label={tr("Sales review pages")}>
        <button className="secondary-button" disabled={recovery.working || reviewOffset === 0} onClick={() => setReviewOffset(Math.max(0, reviewOffset - 20))}><Text value="Previous review rows" /></button>
        <button className="secondary-button" disabled={recovery.working || reviewOffset + 20 >= currentReview.rows.length} onClick={() => setReviewOffset(reviewOffset + 20)}><Text value="Next review rows" /></button>
      </nav>}
      <DialogSubmit type="button" className="button" disabled={recovery.locked || !recovery.allowed} onClick={() => recovery.submit({ source, rows: currentReview.rows }, currentReview.subject)}>{recovery.working ? tr("Importing…") : tr("Import reviewed rows")}</DialogSubmit>
    </div>)}
    {recovery.locked && <div className="sales-import-recovery">
      <p><Text value="The original import is retained until its outcome is confirmed. Retry it before starting another import." /></p>
      {recovery.attempt && <p>{recovery.attempt.body.source}: {recovery.attempt.body.rows.length} <Text value="reviewed rows" /></p>}
      <DialogSubmit type="button" className="button" disabled={recovery.working || !recovery.allowed || recovery.checking} onClick={recovery.retry}><Text value="Retry original import" /></DialogSubmit>
    </div>}
    {(!recovery.allowed || recovery.denied) && <div><p><Text value="Current import permission is required." /></p><button className="secondary-button" disabled={recovery.working || recovery.checking} onClick={() => void recovery.refreshAccess()}><Text value="Refresh import permissions" /></button></div>}
    {recovery.error && <p className="form-error" role="alert"><ErrorText error={recovery.error} /></p>}
    {historyLink && recovery.result && <p><Link to="/sales/history"><Text value="Sales import history" /></Link></p>}
    {recovery.result && <p className="success" role="status"><Text value="Import" />{" "}{recovery.result.id}: {recovery.result.inserted} {" "}<Text value="inserted," />{" "}{recovery.result.duplicates} {" "}<Text value="duplicates. Inventory balances were not changed." /></p>}
  </section>;
}
