import { useI18n } from "../i18n/provider";

const states: Record<string, [string, string]> = {
  draft: ["Draft", "neutral"], pending: ["Pending approval", "warning"], pending_approval: ["Pending approval", "warning"],
  approved: ["Approved", "success"], released: ["Order released", "info"], reserved: ["Stock reserved", "info"],
  in_transit: ["In transit", "info"], partially_received: ["Partially received", "warning"],
  received: ["Received", "success"], completed: ["Completed", "success"], applied: ["Applied", "success"],
  rejected: ["Rejected", "danger"], cancelled: ["Cancelled", "danger"], failed: ["Failed", "danger"],
  active: ["Active", "success"], archived: ["Archived", "neutral"],
  critical: ["Critical", "danger"], high: ["High", "danger"], medium: ["Medium", "warning"], low: ["Low", "info"],
  warning: ["Warning", "warning"], healthy: ["Healthy", "success"],
};

/** Only persisted state determines the tone. Unrecognized values stay neutral. */
export function StatusBadge({ value }: { value: string }) {
  const { t } = useI18n();
  const [label, tone] = states[value.toLowerCase()] ?? [value, "neutral"];
  return <span className="status-badge" data-tone={tone}>{t(label)}</span>;
}
