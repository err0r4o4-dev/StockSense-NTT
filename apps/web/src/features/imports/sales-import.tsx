import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field, Page, fieldClass, useOrganization } from "../../app";
import { ApiError, apiRequest, list } from "../../lib/api";
import { ReferenceSelect } from "../reference-selects";
import { MAX_CSV_BYTES, parseSalesCSVBytes, reviewSalesCSV, salesFields, type ParsedSalesCSV, type SalesMapping, type SalesRow } from "./csv";
import { loadProductReferences, resolveProductReferences, type ProductReferenceIndex, type ProductReferenceKind } from "./product-references";
import { ImportHistory } from "./import-history";
import "./sales-import.css";

const labels = { source_id: "Source row ID", product_id: "Product UUID", date: "Sale date", quantity_milli: "Quantity (thousandths)" };
const emptyMapping = (): SalesMapping => ({ source_id: -1, product_id: -1, date: -1, quantity_milli: -1 });
const resultSchema = z.object({ id: z.string().min(1), inserted: z.number().int().nonnegative(), duplicates: z.number().int().nonnegative() });

export function SalesImport() {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", "") });
  const role = organizations.data?.items.find((organization) => organization.id === organizationId)?.role;
  const canImport = organizations.isSuccess && Boolean(role && ["organization_admin", "branch_manager", "inventory_operator"].includes(role));
  return <Page title={tr("Sales import")} description={tr("Map and review sales observations before the API validates and saves them. Sales imports never change inventory balances.")}>
    {organizations.isPending && <p role="status"><Text value="Checking import permissions…" /></p>}
    {organizations.isError && <div role="alert"><p><Text value="Unable to verify import permissions." /></p><button onClick={() => void organizations.refetch()}><Text value="Retry permissions" /></button></div>}
    {organizations.isSuccess && !canImport && <p><Text value="Stock permission is required to import sales. Select an authorized organization or ask its administrator." /></p>}
    {canImport && <ImportWorkspace key={organizationId} organizationId={organizationId} />}
    {organizations.isSuccess && role && <ImportHistory key={`history:${organizationId}`} organizationId={organizationId} />}
  </Page>;
}

function ImportWorkspace({ organizationId }: { organizationId: string }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const form = useForm<{ branch_id: string }>({ defaultValues: { branch_id: "" } });
  const branch = form.watch("branch_id");
  const [source, setSource] = useState("");
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<ParsedSalesCSV>();
  const [mapping, setMapping] = useState<SalesMapping>(emptyMapping);
  const [referenceKind, setReferenceKind] = useState<ProductReferenceKind>("uuid");
  const referenceKindRef = useRef<ProductReferenceKind>("uuid");
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const [reviewOffset, setReviewOffset] = useState(0);
  const [review, setReview] = useState<{ signature: string; rows: SalesRow[]; issues: string[]; referenceIndex?: ProductReferenceIndex }>();
  const readSequence = useRef(0);
  useEffect(() => () => { readSequence.current++; }, []);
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
  const signature = JSON.stringify([source, branch, mapping, fileName, referenceKind, referenceKind === "uuid" ? 0 : references.dataUpdatedAt]);
  const currentReferenceIndex = referenceKind === "uuid" ? undefined : references.data;
  const currentReview = referencesReady && review?.signature === signature && review.referenceIndex === currentReferenceIndex ? review : undefined;
  const mutation = useMutation({
    mutationFn: async (snapshot: { source: string; rows: SalesRow[]; signature: string }) => {
      const response = await apiRequest("/sales/import", { method: "POST", organizationId, body: { source: snapshot.source, rows: snapshot.rows } });
      const result = resultSchema.parse(response);
      if (result.inserted + result.duplicates !== snapshot.rows.length) throw new Error("The API returned an inconsistent import result. Review the server job before retrying.");
      return result;
    },
    onSuccess: () => {
      setReview(undefined);
      void client.invalidateQueries({ queryKey: ["imports", organizationId] });
      void client.invalidateQueries({ queryKey: ["forecasts", organizationId] });
      void client.invalidateQueries({ queryKey: ["risks", organizationId] });
      void client.invalidateQueries({ queryKey: ["recommendations", organizationId] });
    },
    onError: (error) => { if (error instanceof ApiError && error.status === 403) void client.invalidateQueries({ queryKey: ["organizations"] }); },
  });
  const currentResult = mutation.variables?.signature === signature;

  async function readFile(file?: File) {
    const sequence = ++readSequence.current;
    setParsed(undefined);
    setReview(undefined);
    setMapping(emptyMapping());
    setFileError("");
    setFileName(file?.name ?? "");
    mutation.reset();
    setReading(false);
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) { setFileError("Export your spreadsheet as UTF-8 CSV before importing. Native Excel files are not supported yet."); return; }
    if (file.size > MAX_CSV_BYTES) { setFileError("CSV file size must not exceed 1 MiB."); return; }
    setReading(true);
    try {
      const buffer = await file.arrayBuffer();
      if (sequence !== readSequence.current) return;
      const next = parseSalesCSVBytes(new Uint8Array(buffer));
      const currentKind = referenceKindRef.current;
      setParsed(next);
      setMapping(Object.fromEntries(salesFields.map((field) => [field, next.headers.indexOf(field === "product_id" && currentKind !== "uuid" ? currentKind : field)])) as SalesMapping);
    } catch (error) {
      if (sequence === readSequence.current) setFileError(error instanceof Error ? error.message : "Unable to read this CSV. Choose the file again.");
    } finally { if (sequence === readSequence.current) setReading(false); }
  }

  function reviewRows() {
    if (!parsed || !referencesReady) return;
    mutation.reset();
    const resolution = referenceKind !== "uuid" && references.data ? resolveProductReferences(parsed, mapping, references.data) : { parsed, issues: [] };
    const result = reviewSalesCSV(resolution.parsed, mapping, branch);
    const issues = [...resolution.issues, ...result.issues].map((issue) => `Row ${issue.row} · ${issue.field}: ${issue.message}`);
    if (!source.trim() || source.length > 200) issues.unshift("Enter an import source label of 1–200 characters.");
    if (new TextEncoder().encode(JSON.stringify({ source, rows: result.rows })).length > 2_097_152) issues.unshift("These mapped rows exceed the 2 MiB API request limit after JSON encoding. Split the source file into smaller batches and review each separately.");
    setReviewOffset(0);
    setReview({ signature, rows: result.rows, issues, referenceIndex: currentReferenceIndex });
  }

  return <section className="panel sales-import" aria-label={tr("Sales CSV review")}>
    <h2><Text value="Review a sales export" /></h2>
    <p className="field-help"><Text value="Use a UTF-8 CSV with a header row, up to 1 MiB, 10,000 rows and 50 columns. Choose saved product UUIDs, exact SKUs or barcodes. Quantities are integer thousandths: 1000 means one unit; an explicit 0 records zero sales." /></p>
    <fieldset className="sales-import-fields" disabled={mutation.isPending}>
      <legend><Text value="Import context" /></legend>
      <ReferenceSelect resource="branches" label={tr("Import branch")} name="branch_id" register={form.register} paginated />
      <Field label={tr("Product reference type")}><select className={fieldClass} value={referenceKind} onChange={(event) => {
        const next = event.target.value as ProductReferenceKind;
        referenceKindRef.current = next;
        setReferenceKind(next);
        setReview(undefined);
        if (parsed) setMapping({ ...mapping, product_id: parsed.headers.indexOf(next === "uuid" ? "product_id" : next) });
        mutation.reset();
      }}><option value="uuid"><Text value="Saved product UUID" /></option><option value="sku"><Text value="Exact saved SKU" /></option><option value="barcode"><Text value="Exact saved barcode" /></option></select></Field>
      <Field label={tr("Import source label")}><input className={fieldClass} value={source} maxLength={200} onChange={(event) => { setSource(event.target.value); mutation.reset(); }} /></Field>
      <Field label={tr("Sales CSV file")}><input className={fieldClass} type="file" accept=".csv,text/csv" onChange={(event) => void readFile(event.target.files?.[0])} /></Field>
    </fieldset>
    {referenceKind !== "uuid" && <div>
      {references.isFetching && <p role="status"><Text value="Loading saved product references…" /></p>}
      {references.isError && <div role="alert"><p>{<ErrorText error={references.error} />}</p><button className="secondary-button" disabled={mutation.isPending || references.isFetching} onClick={() => { setReview(undefined); void references.refetch(); }}><Text value="Retry product references" /></button></div>}
      {references.isSuccess && !references.isFetching && <><p className="field-help">{references.data.size} {" "}<Text value="exact saved references loaded. Matching preserves case and leading zeros. Review resolves each reference to a UUID; the API revalidates ownership, not the catalog snapshot." /></p><button className="secondary-button" disabled={mutation.isPending} onClick={() => { setReview(undefined); void references.refetch(); }}><Text value="Refresh product references" /></button></>}
    </div>}
    {reading && <p role="status"><Text value="Reading sales CSV…" /></p>}
    {fileError && <p className="form-error" role="alert">{tr(fileError)}</p>}
    {!parsed && !reading && !fileError && <p className="field-help"><Text value="Choose a sales CSV to map its columns. Nothing is uploaded until you confirm the reviewed rows." /></p>}
    {parsed && <>
      <p>{fileName}: {parsed.records.length} {" "}<Text value="data rows ready for review." /></p>
      <fieldset className="sales-import-fields" disabled={mutation.isPending}>
        <legend><Text value="Column mapping" /></legend>
        {salesFields.map((field) => <Field key={field} label={tr("{p0} column", { p0: tr(field === "product_id" && referenceKind !== "uuid" ? referenceKind === "sku" ? "Product SKU" : "Product barcode" : labels[field]) })}><select className={fieldClass} value={mapping[field]} onChange={(event) => { setMapping({ ...mapping, [field]: Number(event.target.value) }); setReview(undefined); mutation.reset(); }}>
          <option value={-1}><Text value="Choose a CSV column" /></option>
          {parsed.headers.map((header, index) => <option key={index} value={index}>{header}</option>)}
        </select></Field>)}
      </fieldset>
      <button className="secondary-button" disabled={mutation.isPending || reading || !referencesReady} onClick={reviewRows}><Text value="Review sales rows" /></button>
    </>}
    {currentReview && (currentReview.issues.length ? <div className="sales-import-issues form-error" role="alert"><h3><Text value="Resolve data quality issues before importing" /></h3><p>{currentReview.issues.length} {" "}<Text value="issues found. Correct the CSV or mapping, then review again." /></p><ul>{currentReview.issues.slice(0, 100).map((issue, index) => <li key={index}>{tr(issue.replace(/^(Row \d+ · [^:]+: )(.*)$/, (_match, prefix: string, message: string) => prefix.replace("Row", tr("Row")) + tr(message)))}</li>)}</ul>{currentReview.issues.length > 100 && <p><Text value="Showing the first 100 issues." /></p>}</div> : <div className="sales-import-review">
      <h3><Text value="Confirm" />{" "}{currentReview.rows.length} {" "}<Text value="reviewed rows" /></h3>
      <p><Text value="Inspect every page before confirming. The API revalidates every row, branch access and product ownership atomically. Source IDs are deduplicated across this organization, not just this source label." /></p>
      <p aria-live="polite"><Text value="Rows" />{" "}{reviewOffset + 1}–{Math.min(reviewOffset + 20, currentReview.rows.length)} {" "}<Text value="of" />{" "}{currentReview.rows.length}</p>
      <div className="table-wrap"><table aria-label={tr("Reviewed sales rows")}><thead><tr>{referenceKind !== "uuid" && <th scope="col"><Text value="CSV product reference" /></th>}{salesFields.map((field) => <th scope="col" key={field}>{tr(labels[field])}</th>)}</tr></thead><tbody>{currentReview.rows.slice(reviewOffset, reviewOffset + 20).map((row, index) => <tr key={index}>{referenceKind !== "uuid" && <td>{parsed?.records[reviewOffset + index][mapping.product_id]}</td>}{salesFields.map((field) => <td key={field}>{row[field]}</td>)}</tr>)}</tbody></table></div>
      {currentReview.rows.length > 20 && <nav className="sales-import-pagination" aria-label={tr("Sales review pages")}>
        <button className="secondary-button" disabled={mutation.isPending || reviewOffset === 0} onClick={() => setReviewOffset(Math.max(0, reviewOffset - 20))}><Text value="Previous review rows" /></button>
        <button className="secondary-button" disabled={mutation.isPending || reviewOffset + 20 >= currentReview.rows.length} onClick={() => setReviewOffset(reviewOffset + 20)}><Text value="Next review rows" /></button>
      </nav>}
      <button className="button" disabled={mutation.isPending} onClick={() => mutation.mutate({ source, rows: currentReview.rows, signature })}>{mutation.isPending ? tr("Importing…") : tr("Import reviewed rows")}</button>
    </div>)}
    {currentResult && mutation.isError && <p className="form-error" role="alert">{<ErrorText error={mutation.error} />}</p>}
    {currentResult && mutation.isSuccess && <p className="success" role="status"><Text value="Import" />{" "}{mutation.data.id}: {mutation.data.inserted} {" "}<Text value="inserted," />{" "}{mutation.data.duplicates} {" "}<Text value="duplicates. Inventory balances were not changed." /></p>}
  </section>;
}
