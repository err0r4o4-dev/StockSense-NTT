import { ProductIdentity } from "./products/product-identity";
import { LiveRefresh } from "./realtime/live-data";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { CopyValue, DetailFields, RecordDetails } from "../ui/table-content";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useOrganization } from "../app";
import { ApiError, apiRequest } from "../lib/api";
import { formatDate, formatNumber, formatQuantity } from "../i18n/core";
import { InfoDetails } from "../ui/info-details";
import { PaginationBar } from "../ui/operational-primitives";

const quantity = z.number().int().safe().min(0).max(1_000_000_000_000);
const timestamp = z.string().datetime({ offset: true });
const receiptLine = z.object({
  id: z.string().uuid().optional(), organization_id: z.string().uuid().optional(), goods_receipt_id: z.string().uuid().optional(),
  product_id: z.string().uuid(), accepted_milli: quantity, rejected_milli: quantity,
  rejection_reason: z.string().nullable().optional(), created_at: timestamp.optional(),
}).refine((item) => item.accepted_milli + item.rejected_milli > 0 && (item.rejected_milli === 0 || Boolean(item.rejection_reason?.trim())));
const receiptsPage = z.object({
  items: z.array(z.object({
    id: z.string().uuid(), organization_id: z.string().uuid(), document_id: z.string().uuid(),
    document_type: z.enum(["purchase", "transfer"]), actor: z.string().min(1), created_at: timestamp,
    items: z.array(receiptLine),
  })).max(20),
  next_offset: z.number().int().safe().min(0).max(100_020).nullable(),
});

export function GoodsReceiptsHistory({ documentType }: { documentType?: "purchase" | "transfer" } = {}) {
  const { organizationId } = useOrganization();
  return <ReceiptHistory key={`${organizationId}:${documentType}`} organizationId={organizationId} documentType={documentType} />;
}

function ReceiptHistory({ organizationId, documentType }: { organizationId: string; documentType?: "purchase" | "transfer" }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const queryKey = documentType ? ["receipts", organizationId, documentType, offset] : ["receipts", organizationId, offset];
  const query = useQuery({
    queryKey, enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = receiptsPage.safeParse(await apiRequest<unknown>(`/receipts?limit=20&offset=${offset}${documentType ? `&document_type=${documentType}` : ""}`, { organizationId, signal }));
      if (!parsed.success) throw new Error("Invalid receipt snapshot.");
      const result = parsed.data;
      if ((result.next_offset !== null && (result.next_offset !== offset + 20 || result.items.length !== 20))
          || new Set(result.items.map((item) => item.id)).size !== result.items.length
          || result.items.some((receipt) => (documentType && receipt.document_type !== documentType) || receipt.organization_id !== organizationId
            || receipt.items.some((item) => (item.organization_id !== undefined && item.organization_id !== organizationId)
              || (item.goods_receipt_id !== undefined && item.goods_receipt_id !== receipt.id))
            || new Set(receipt.items.flatMap((item) => item.id ? [item.id] : [])).size !== receipt.items.filter((item) => item.id).length)) {
        throw new Error("Invalid receipt snapshot.");
      }
      return result;
    },
  });
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: documentType ? ["receipts", organizationId, documentType, 0] : ["receipts", organizationId, 0], exact: true, refetchType: "all" });
  };
  const denied = query.error instanceof ApiError && query.error.status === 403;
  const busy = query.isPending || query.fetchStatus !== "idle";
  return <section className="panel receipt-history" aria-label={tr("Goods receipts history")}>
    <h2><Text value="Goods receipts history" /></h2>
    <p className="field-help"><Text value="Review saved receipt quantities." /></p>
    <InfoDetails summary="About receipt history"><ul><li><Text value="Receipt quantities are records, not current stock." /></li><li><Text value="New receipts can change the page order." /></li></ul></InfoDetails>
    {!organizationId ? <p><Text value="Select an organization to inspect saved receipts." /></p> : <>
      <LiveRefresh className="secondary-button" disabled={busy} onClick={refresh}><Text value="Refresh latest receipts" /></LiveRefresh>
      {busy ? <p role="status"><Text value="Loading saved receipts…" /></p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? tr("Receipt history is not permitted for your current membership.") : tr("Unable to load saved receipts. Try again or contact your administrator.")}</p><button className="secondary-button" onClick={() => void query.refetch()}><Text value="Retry receipts" /></button></div>
          : <>
            {!query.data?.items.length ? <p><Text value="No saved receipts on this page." /></p> : <>
              <p aria-live="polite"><Text value="Receipts" />{" "}{formatNumber(offset + 1, locale)}–{formatNumber(offset + query.data.items.length, locale)} {" "}<Text value="in server order. No total count is provided." /></p>
              {query.data.items.map((receipt) => <details key={receipt.id} onToggle={(event) => { const open = event.currentTarget.open; setExpanded((current) => ({ ...current, [receipt.id]: open })); }}>
                <summary><Text value="Receipt" />{" · "}{receipt.document_type === "purchase" ? tr("Purchase") : tr("Transfer")} · {formatDate(receipt.created_at, locale)}</summary>
                <dl><dt><Text value="Document type" /></dt><dd>{receipt.document_type === "purchase" ? tr("Purchase") : tr("Transfer")}</dd><dt><Text value="Document ID" /></dt><dd><CopyValue value={receipt.document_id} label="Document ID" /></dd><dt><Text value="Receiver" /></dt><dd>{receipt.actor}</dd><dt><Text value="Saved at (server timestamp)" /></dt><dd><time dateTime={receipt.created_at}>{formatDate(receipt.created_at, locale)}</time></dd><dt>{tr("Receipt ID")}</dt><dd><CopyValue value={receipt.id} label="Receipt ID" /></dd></dl>
                {!receipt.items.length ? <p><Text value="No saved receipt lines were returned." /></p> : <div className="table-wrap" role="region" tabIndex={0} aria-label={`${tr("Scroll saved receipt lines")} · ${receipt.document_type === "purchase" ? tr("Purchase") : tr("Transfer")} · ${formatDate(receipt.created_at, locale)}`}><table aria-label={`${tr("Saved receipt lines")} · ${receipt.document_type === "purchase" ? tr("Purchase") : tr("Transfer")} · ${formatDate(receipt.created_at, locale)}`}>
                  <thead><tr>{["Product", "Accepted", "Rejected", "Saved rejection reason", "Details"].map((label) => <th scope="col" key={label}>{tr(label)}</th>)}</tr></thead>
                  <tbody>{receipt.items.map((item, index) => <tr key={item.id ?? index}><td>{expanded[receipt.id] && <ProductIdentity id={item.product_id} />}</td><td className="numeric-cell">{formatQuantity(item.accepted_milli, locale)} {tr("product units")}</td><td className="numeric-cell">{formatQuantity(item.rejected_milli, locale)} {tr("product units")}</td><td><span className="table-summary">{item.rejection_reason ?? tr("No saved rejection reason")}</span></td><td><RecordDetails title="Receipt line details"><DetailFields fields={[["Product ID", <CopyValue value={item.product_id} label="Product ID" />], ["Accepted (raw thousandths)", formatNumber(item.accepted_milli, locale)], ["Rejected (raw thousandths)", formatNumber(item.rejected_milli, locale)], ["Saved rejection reason", item.rejection_reason ?? tr("No saved rejection reason")]]} /></RecordDetails></td></tr>)}</tbody>
                </table></div>}
              </details>)}
            </>}
            <PaginationBar label={tr("Receipt history pages")} page={Math.floor(offset / 20) + 1} previousDisabled={offset === 0} nextDisabled={query.data?.next_offset == null || offset >= 100_000} onPrevious={() => setOffset(Math.max(0, offset - 20))} onNext={() => { if (query.data?.next_offset != null) setOffset(Math.min(100_000, query.data.next_offset)); }} previousLabel={<Text value="Newer receipts" />} nextLabel={<Text value="Older receipts" />} pageLabel={<Text value="Page" />} />
            {offset >= 100_000 && <p><Text value="The server offset limit is reached. This view cannot browse further receipts." /></p>}
          </>}
    </>}
  </section>;
}
