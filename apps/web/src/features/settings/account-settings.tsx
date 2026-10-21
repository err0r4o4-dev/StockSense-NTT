import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Page, useOrganization } from "../../app";
import { ApiError, apiRequest } from "../../lib/api";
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
  const { organizationId } = useOrganization();
  return <Page title="Account settings" description="Inspect your saved account and current organization membership. Changes are not available here."><AccountSettings key={organizationId} organizationId={organizationId} /></Page>;
}

export function AccountSettings({ organizationId }: { organizationId: string }) {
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
  const status = query.error instanceof ApiError ? query.error.status : undefined;
  if (!organizationId) return <section className="panel"><h2>Current membership</h2><p>Select an organization to inspect your saved account details.</p></section>;
  return <section className="panel account-settings" aria-label="Saved account details">
    <h2>Account and current membership</h2>
    <p className="field-help">Read-only snapshot from the API. The server rechecks role and branch authority for every action; this display does not grant access.</p>
    <button className="secondary-button" disabled={query.isFetching} onClick={() => void query.refetch()}>Refresh account details</button>
    {query.isFetching || query.isPending ? <p role="status">Loading account details…</p>
      : query.isError ? <div className="form-error" role="alert"><p>{status === 401 ? "Your session is unavailable. Sign in again to inspect account details." : status === 403 ? "Account details are not permitted for your current session." : "Unable to load account details. Try again or contact your administrator."}</p><button className="secondary-button" onClick={() => void query.refetch()}>Retry account details</button></div>
        : !membership ? <p>No current membership was returned for the selected organization. Select another organization or ask an administrator to check your membership.</p>
          : <>
            <dl className="account-details">
              <dt>Signed-in subject</dt><dd>{query.data.subject}</dd>
              <dt>Organization</dt><dd>{membership.name}</dd>
              <dt>Organization ID</dt><dd>{membership.organization_id}</dd>
              <dt>Stored role</dt><dd>{membership.role}</dd>
            </dl>
            <h3>Branch restrictions</h3>
            {membership.branch_ids.length ? <><p>{membership.branch_ids.length} saved branch restriction(s), shown as IDs. Branch names are not resolved here.</p><ul className="account-branches">{membership.branch_ids.map((branchId) => <li key={branchId}>{branchId}</li>)}</ul></>
              : <p>No branch restriction recorded. Your stored role still limits permitted actions.</p>}
            <p>Profile edits, membership administration and notification preferences are not available on this read-only screen. No email address or display name is inferred from your subject.</p>
          </>}
  </section>;
}
