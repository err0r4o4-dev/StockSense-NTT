import { LiveRefresh } from "../realtime/live-data";
import { formatNumber } from "../../i18n/core";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { CopyValue, DetailFields, RecordDetails, ShortReference, TableDate } from "../../ui/table-content";
import { InfoDetails } from "../../ui/info-details";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Page, useOrganization } from "../../app";
import { ApiError, apiRequest } from "../../lib/api";
import { PaginationBar } from "../../ui/operational-primitives";

const eventsSchema = z.object({ items: z.array(z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), actor: z.string().min(1),
  action: z.string().min(1), resource_id: z.string().min(1), created_at: z.string().datetime({ offset: true }),
})).max(21) });

export function Audit() {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  return <Page title={tr("Audit trail")} description={tr("Read-only operational events returned by the API.")}><AuditTrail key={organizationId} organizationId={organizationId} /></Page>;
}

export function AuditTrail({ organizationId }: { organizationId: string }) {
  const { t: tr, locale } = useI18n();
  const [offset, setOffset] = useState(0);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["audit", organizationId, offset],
    enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = eventsSchema.safeParse(await apiRequest<unknown>(`/audit?limit=21&offset=${offset}`, { organizationId, signal }));
      if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId)
          || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length) {
        throw new Error("Invalid saved audit response.");
      }
      return parsed.data.items;
    },
  });
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: ["audit", organizationId, 0], exact: true, refetchType: "all" });
  };
  const items = query.data?.slice(0, 20) ?? [];
  const denied = query.error instanceof ApiError && query.error.status === 403;
  if (!organizationId) return <section className="panel"><p><Text value="Select an organization to inspect saved audit events." /></p></section>;
  return <section className="panel" aria-label={tr("Saved audit trail")}>
    <h2><Text value="Saved events" /></h2>
    <p className="field-help"><Text value="Review saved audit events." /></p>
    <InfoDetails summary="About audit events"><ul><li><Text value="This page shows recent events, not a complete export." /></li><li><Text value="Resource references are saved request paths." /></li></ul></InfoDetails>
    <LiveRefresh className="secondary-button" disabled={query.isFetching} onClick={refresh}><Text value="Refresh latest audit events" /></LiveRefresh>
    {query.isFetching || query.isPending ? <p role="status"><Text value="Loading saved audit events…" /></p>
      : query.isError ? <div className="form-error" role="alert"><p>{denied ? tr("Audit history is not permitted for your current membership.") : tr("Unable to load saved audit events. Try again or contact your administrator.")}</p><button className="secondary-button" onClick={() => void query.refetch()}><Text value="Retry audit events" /></button></div>
        : <>
          {!items.length ? <p><Text value="No saved audit events on this page. Refresh latest events or return to a newer page." /></p> : <>
            <p aria-live="polite"><Text value="Events" />{" "}{formatNumber(offset + 1, locale)}–{formatNumber(offset + items.length, locale)} {" "}<Text value="in the current server order. No total count is provided." /></p>
            <div className="table-wrap" role="region" tabIndex={0} aria-label={tr("Scroll saved audit events")}><table aria-label={tr("Saved audit events")}><thead><tr>{["Saved at (server timestamp)", "Actor", "Action", "Resource", "Details"].map((label) => <th scope="col" key={label}>{tr(label)}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={item.id}><td><TableDate value={item.created_at} /></td><td><ShortReference value={item.actor} /></td><td><span className="table-summary">{item.action}</span></td><td><span className="table-summary">{item.resource_id}</span></td><td><RecordDetails title="Audit event details"><DetailFields fields={[["Saved at (server timestamp)", <TableDate value={item.created_at} />], ["Actor", <CopyValue value={item.actor} label="Actor" />], ["Action", item.action], ["Resource reference", <CopyValue value={item.resource_id} label="Resource reference" />], ["Event ID", <CopyValue value={item.id} label="Event ID" />]]} /></RecordDetails></td></tr>)}</tbody></table></div>
          </>}
          <PaginationBar label={tr("Audit event pages")} page={Math.floor(offset / 20) + 1} previousDisabled={offset === 0} nextDisabled={(query.data?.length ?? 0) <= 20 || offset >= 100_000} onPrevious={() => setOffset(Math.max(0, offset - 20))} onNext={() => setOffset(Math.min(100_000, offset + 20))} previousLabel={<Text value="Newer audit events" />} nextLabel={<Text value="Older audit events" />} pageLabel={<Text value="Page" />} />
          {offset >= 100_000 && <p><Text value="The server offset limit is reached. This view cannot browse further history; no complete export is available here." /></p>}
        </>}
  </section>;
}
