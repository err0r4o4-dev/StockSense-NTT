import { Archive, BadgeCheck, CircleArrowDown, CircleCheck, CircleHelp, CircleX, Clock3, FilePenLine, OctagonAlert, PackageCheck, Send, TriangleAlert, Truck, type LucideIcon } from "lucide-react";
import { useI18n } from "../i18n/provider";

type StatusMeta = readonly [label: string, tone: string, icon: LucideIcon];

const states: Record<string, StatusMeta> = {
  draft: ["Draft", "neutral", FilePenLine], pending: ["Pending approval", "warning", Clock3], pending_approval: ["Pending approval", "warning", Clock3],
  approved: ["Approved", "success", BadgeCheck], released: ["Order released", "info", Send], reserved: ["Stock reserved", "info", PackageCheck],
  in_transit: ["In transit", "info", Truck], partially_received: ["Partially received", "warning", PackageCheck],
  received: ["Received", "success", PackageCheck], completed: ["Completed", "success", CircleCheck], applied: ["Applied", "success", CircleCheck],
  rejected: ["Rejected", "danger", CircleX], cancelled: ["Cancelled", "danger", CircleX], failed: ["Failed", "danger", CircleX],
  active: ["Active", "success", CircleCheck], archived: ["Archived", "neutral", Archive],
  critical: ["Critical", "danger", OctagonAlert], high: ["High", "danger", OctagonAlert], medium: ["Medium", "warning", TriangleAlert], low: ["Low", "info", CircleArrowDown],
  warning: ["Warning", "warning", TriangleAlert], healthy: ["Healthy", "success", CircleCheck],
  unknown: ["Not assessed", "neutral", CircleHelp],
};

/** Only persisted state determines the tone. Unrecognized values stay neutral. */
export function StatusBadge({ value }: { value: string }) {
  const { t } = useI18n();
  const [label, tone, Icon] = states[value.toLowerCase()] ?? [value, "neutral", CircleHelp];
  return <span className="status-badge" data-tone={tone}><Icon aria-hidden="true" size={15} />{t(label)}</span>;
}
