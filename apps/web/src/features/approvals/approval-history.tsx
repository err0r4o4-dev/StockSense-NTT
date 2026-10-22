import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { useState } from "react";
import { CollectionState, Pagination, dateTime, useCollection } from "./shared";

type Decision = {
  id: string;
  purchase_order_id?: string;
  transfer_order_id?: string;
  document_type?: string;
  actor: string;
  decision: string;
  document_version: number;
  step_index: number;
  reason: string;
  created_at: string;
};

export function ApprovalHistory({ orderId, transferId }: { orderId?: string; transferId?: string }) {
  const { t: tr, locale } = useI18n();
  const [offset, setOffset] = useState(0);
  const filter = orderId ? `purchase_order_id=${orderId}` : (transferId ? `transfer_order_id=${transferId}` : "");
  const history = useCollection<Decision>("approvals", offset, filter);
  return <section aria-label={tr("Approval history")}>
    <h2><Text value="Approval history" /></h2>
    <CollectionState query={history} empty={tr("No recorded decisions.")}>{(items) => <ol className="approval-history">{items.map((decision) => <li key={decision.id}>
      <div><strong>{tr(({ approve: "approved", reject: "rejected", request_changes: "Request changes" } as Record<string, string>)[decision.decision] ?? decision.decision)}</strong><time dateTime={decision.created_at}>{dateTime(decision.created_at, locale)}</time></div>
      <p><Text value="Version" />{" "}{decision.document_version} {" "}<Text value="· Step" />{" "}{decision.step_index + 1} · <span>{decision.actor}</span></p>
      {!orderId && !transferId && (
        <p className="resource-id">
          {decision.document_type === "transfer" || decision.transfer_order_id
            ? tr("Transfer {p0}", { p0: decision.transfer_order_id })
            : tr("Order {p0}", { p0: decision.purchase_order_id })}
        </p>
      )}
      <p className="approval-reason">{decision.reason || tr("No reason supplied.")}</p>
    </li>)}</ol>}</CollectionState>
    {history.isSuccess && <Pagination label={tr("History pages")} offset={offset} next={history.data.next_offset} onChange={setOffset} busy={history.isFetching} />}
  </section>;
}
