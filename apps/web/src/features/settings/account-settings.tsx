import { LiveRefresh } from "../realtime/live-data";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { InfoDetails } from "../../ui/info-details";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Page, useOrganization } from "../../app";
import { ApiError, apiRequest } from "../../lib/api";
import { CopyValue } from "../../ui/table-content";
import { resolveAccountBranchNames } from "./account-branch-names";
import "./account-settings.css";

const snapshotSchema = z.object({
  subject: z.string().min(1),
  memberships: z.array(z.object({
    id: z.string().uuid().optional(),
    organization_id: z.string().uuid(),
    name: z.string().min(1),
    role: z.enum(["organization_admin", "purchasing_manager", "branch_manager", "inventory_operator", "viewer"]),
    branch_ids: z.array(z.string().uuid()).max(500),
  })).max(500),
}).refine((value) => new Set(value.memberships.map((membership) => membership.organization_id)).size === value.memberships.length
  && value.memberships.every((membership) => (!membership.id || membership.id === membership.organization_id)
    && new Set(membership.branch_ids).size === membership.branch_ids.length));

export function Settings() {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  return <Page title={tr("Account settings")} description={tr("Inspect your saved account and current organization membership. Changes are not available here.")}><AccountSettings key={organizationId} organizationId={organizationId} /></Page>;
}

export function AccountSettings({ organizationId }: { organizationId: string }) {
  const { t: tr } = useI18n();
  const query = useQuery({
    queryKey: ["account-settings", organizationId],
    enabled: Boolean(organizationId),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = snapshotSchema.safeParse(await apiRequest<unknown>("/me", { signal }));
      if (!parsed.success) throw new Error("Invalid account snapshot.");
      return parsed.data;
    },
  });
  const membership = query.data?.memberships.find((item) => item.organization_id === organizationId);
  const branches = useQuery({
    queryKey: ["account-settings-branches", organizationId, query.data?.subject, membership?.branch_ids],
    enabled: Boolean(organizationId && query.isSuccess && membership?.branch_ids.length),
    retry: false,
    queryFn: ({ signal }) => resolveAccountBranchNames(organizationId, membership?.branch_ids ?? [], signal),
  });
  const status = query.error instanceof ApiError ? query.error.status : undefined;
  if (!organizationId) return <section className="panel"><h2><Text value="Current membership" /></h2><p><Text value="Select an organization to inspect your saved account details." /></p></section>;
  return <section className="panel account-settings" aria-label={tr("Saved account details")}>
    <h2><Text value="Account and current membership" /></h2>
    <p className="field-help"><Text value="View your current account and membership." /></p>
    <InfoDetails summary="About account access"><ul><li><Text value="This page is read-only." /></li><li><Text value="Each action still requires current role and branch access." /></li></ul></InfoDetails>
    <LiveRefresh className="secondary-button" disabled={query.isFetching} onClick={() => void query.refetch()}><Text value="Refresh account details" /></LiveRefresh>
    {query.isFetching || query.isPending ? <p role="status"><Text value="Loading account details…" /></p>
      : query.isError ? <div className="form-error" role="alert"><p>{status === 401 ? tr("Your session is unavailable. Sign in again to inspect account details.") : status === 403 ? tr("Account details are not permitted for your current session.") : tr("Unable to load account details. Try again or contact your administrator.")}</p><button className="secondary-button" onClick={() => void query.refetch()}><Text value="Retry account details" /></button></div>
        : !membership ? <p><Text value="No current membership was returned for the selected organization. Select another organization or ask an administrator to check your membership." /></p>
          : <>
            <dl className="account-details">
              <dt><Text value="Organization" /></dt><dd>{membership.name}</dd>
              <dt><Text value="Stored role" /></dt><dd>{tr(membership.role)}</dd>
            </dl>
            <details><summary>{tr("Technical details")}</summary><dl className="account-details">
              <dt><Text value="Signed-in subject" /></dt><dd><CopyValue value={query.data.subject} label="Signed-in subject" /></dd>
              <dt><Text value="Organization ID" /></dt><dd><CopyValue value={membership.organization_id} label="Organization ID" /></dd>
              {membership.branch_ids.map((branchId) => <div key={branchId}><dt>{tr("Branch ID")}</dt><dd><CopyValue value={branchId} label="Branch ID" /></dd></div>)}
            </dl></details>
            <h3><Text value="Branch restrictions" /></h3>
            {membership.branch_ids.length ? <><p>{membership.branch_ids.length} {tr("saved branch restriction(s).")}</p>{branches.isPending || branches.fetchStatus !== "idle" ? <p role="status">{tr("Loading branch names…")}</p> : branches.isError ? <p role="alert">{tr("Branch names are unavailable for this session.")}</p> : null}<ul className="account-branches">{membership.branch_ids.map((branchId) => <li key={branchId}>{!branches.isError && branches.data?.[branchId] ? branches.data[branchId] : tr("Branch name unavailable")}</li>)}</ul></>
              : <p><Text value="No branch restriction recorded. Your stored role still limits permitted actions." /></p>}
            <p><Text value="Profile edits, membership administration and notification preferences are not available on this read-only screen. No email address or display name is inferred from your subject." /></p>
          </>}
  </section>;
}
