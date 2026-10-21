import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useOrganization } from "../app";
import { ApiError, apiRequest } from "../lib/api";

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

export function GoodsReceiptsHistory() {
  const { organizationId } = useOrganization();
  return <ReceiptHistory key={organizationId} organizationId={organizationId} />;
}

function ReceiptHistory({ organizationId }: { organizationId: string }) {
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["receipts", organizationId, offset], enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = receiptsPage.safeParse(await apiRequest<unknown>(`/receipts?limit=20&offset=${offset}`, { organizationId, signal }));
      if (!parsed.success) throw new Error("Invalid receipt snapshot.");
      const result = parsed.data;
      if ((result.next_offset !== null && (result.next_offset !== offset + 20 || result.items.length !== 20))
          || new Set(result.items.map((item) => item.id)).size !== result.items.length
          || result.items.some((receipt) => receipt.organization_id !== organizationId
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
    void client.invalidateQueries({ queryKey: ["receipts", organizationId, 0], exact: true, refetchType: "all" });
  };
  const denied = query.error instanceof ApiError && query.error.status === 403;
  const busy = query.isPending || query.fetchStatus !== "idle";
  return <section className="panel receipt-history" aria-label="Goods receipts history">
    <h2>Goods receipts history</h2>
    <p className="field-help">Saved accepted and rejected quantities are integer thousandths, not current stock. Go enforces receipt access. New receipts can shift offset pages; this is not a complete export or a stable snapshot.</p>
    {!organizationId ? <p>Select an organization to inspect saved receipts.</p> : <>
      <button className="secondary-button" disabled={busy} onClick={refresh}>Refresh latest receipts</button>
      {busy ? <p role="status">Loading saved receipts…</p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? "Receipt history is not permitted for your current membership." : "Unable to load saved receipts. Try again or contact your administrator."}</p><button className="secondary-button" onClick={() => void query.refetch()}>Retry receipts</button></div>
          : <>
            {!query.data?.items.length ? <p>No saved receipts on this page.</p> : <>
              <p aria-live="polite">Receipts {offset + 1}–{offset + query.data.items.length} in server order. No total count is provided.</p>
              {query.data.items.map((receipt) => <details key={receipt.id}>
                <summary>Receipt {receipt.id}</summary>
                <dl><dt>Document type</dt><dd>{receipt.document_type === "purchase" ? "Purchase" : "Transfer"}</dd><dt>Document ID</dt><dd>{receipt.document_id}</dd><dt>Receiver</dt><dd>{receipt.actor}</dd><dt>Saved at (server timestamp)</dt><dd><time dateTime={receipt.created_at}>{receipt.created_at}</time></dd></dl>
                {!receipt.items.length ? <p>No saved receipt lines were returned.</p> : <div className="table-wrap" role="region" tabIndex={0} aria-label={`Scroll saved lines for receipt ${receipt.id}`}><table aria-label={`Saved lines for receipt ${receipt.id}`}>
                  <thead><tr>{["Product ID", "Accepted (thousandths)", "Rejected (thousandths)", "Saved rejection reason"].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                  <tbody>{receipt.items.map((item, index) => <tr key={item.id ?? index}><td>{item.product_id}</td><td>{item.accepted_milli}</td><td>{item.rejected_milli}</td><td>{item.rejection_reason ?? "No saved rejection reason"}</td></tr>)}</tbody>
                </table></div>}
              </details>)}
            </>}
            <nav className="count-actions" aria-label="Receipt history pages">
              <button className="secondary-button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}>Newer receipts</button>
              <button className="secondary-button" disabled={query.data?.next_offset == null || offset >= 100_000} onClick={() => { if (query.data?.next_offset != null) setOffset(Math.min(100_000, query.data.next_offset)); }}>Older receipts</button>
            </nav>
            {offset >= 100_000 && <p>The server offset limit is reached. This view cannot browse further receipts.</p>}
          </>}
    </>}
  </section>;
}
