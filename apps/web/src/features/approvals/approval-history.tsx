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
  const [offset, setOffset] = useState(0);
  const filter = orderId ? `purchase_order_id=${orderId}` : (transferId ? `transfer_order_id=${transferId}` : "");
  const history = useCollection<Decision>("approvals", offset, filter);
  return <section aria-label="Approval history">
    <h2>Approval history</h2>
    <CollectionState query={history} empty="No recorded decisions.">{(items) => <ol className="approval-history">{items.map((decision) => <li key={decision.id}>
      <div><strong>{decision.decision.replaceAll("_", " ")}</strong><time dateTime={decision.created_at}>{dateTime(decision.created_at)}</time></div>
      <p>Version {decision.document_version} · Step {decision.step_index + 1} · <span>{decision.actor}</span></p>
      {!orderId && !transferId && (
        <p className="resource-id">
          {decision.document_type === "transfer" || decision.transfer_order_id
            ? `Transfer ${decision.transfer_order_id}`
            : `Order ${decision.purchase_order_id}`}
        </p>
      )}
      <p className="approval-reason">{decision.reason || "No reason supplied."}</p>
    </li>)}</ol>}</CollectionState>
    {history.isSuccess && <Pagination label="History pages" offset={offset} next={history.data.next_offset} onChange={setOffset} busy={history.isFetching} />}
  </section>;
}
