import { useI18n } from "../i18n/provider";
import { StatusBadge } from "./status-badge";

const positions: Record<string, number> = { draft: 0, pending_approval: 1, approved: 1, reserved: 1, released: 2, in_transit: 2, partially_received: 3, received: 3, completed: 3 };

export function DocumentProgress({ kind, status }: { kind: "purchase" | "transfer"; status: string }) {
  const { t } = useI18n();
  const position = positions[status];
  const steps = ["Create", "Approval", kind === "purchase" ? "Release order" : "Dispatch", "Receive"];
  return <div className="document-progress">
    <p className="document-current-status">{t("Document status")} <StatusBadge value={status} /></p>
    {position !== undefined && <ol aria-label={t("Document progress")}>{steps.map((step, index) => <li key={step} aria-current={index === position ? "step" : undefined} data-complete={index < position || status === "completed" || status === "received"}>
      <span className="progress-step-number" aria-hidden="true">{index + 1}</span><span>{t(step)}</span>
    </li>)}</ol>}
  </div>;
}
