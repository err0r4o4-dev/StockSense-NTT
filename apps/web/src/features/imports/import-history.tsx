import { LiveRefresh } from "../realtime/live-data";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { CopyValue, DetailFields, RecordDetails, ShortReference, TableDate, TableIdentity } from "../../ui/table-content";
import { StatusBadge } from "../../ui/status-badge";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiRequest } from "../../lib/api";
import { formatNumber } from "../../i18n/core";
import { InfoDetails } from "../../ui/info-details";
import { PaginationBar } from "../../ui/operational-primitives";

const importsSchema = z.object({ items: z.array(z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), source: z.string().min(1),
  row_count: z.number().int().min(0).max(10_000), submitted_count: z.number().int().min(1).max(10_000).nullable(),
  duplicate_count: z.number().int().min(0).max(10_000).nullable(), status: z.literal("committed"), actor: z.string().min(1),
  created_at: z.string().datetime({ offset: true }), completed_at: z.string().datetime({ offset: true }).nullable(),
}).refine((item) => item.submitted_count === null && item.duplicate_count === null && item.completed_at === null
  || item.submitted_count !== null && item.duplicate_count !== null && item.completed_at !== null
    && item.submitted_count === item.row_count + item.duplicate_count && Date.parse(item.completed_at) >= Date.parse(item.created_at))).max(100) });

export function ImportHistory({ organizationId }: { organizationId: string }) {
  const { t: tr, locale } = useI18n();
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["imports", organizationId],
    enabled: Boolean(organizationId),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const response = await apiRequest<unknown>("/imports", { organizationId, signal });
      const parsed = importsSchema.safeParse(response);
      if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId)
          || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length) {
        throw new Error("Invalid saved import history response.");
      }
      return parsed.data.items;
    },
  });
  const items = query.data ?? [];
  const currentOffset = Math.min(offset, Math.max(0, Math.ceil(items.length / 20) - 1) * 20);
  const refresh = () => { setOffset(0); void query.refetch(); };
  const denied = query.error instanceof ApiError && query.error.status === 403;
  return <section className="panel sales-import" aria-label={tr("Saved sales import history")}>
    <h2><Text value="Saved import history" /></h2>
    <p className="field-help"><Text value="View the latest 100 import records." /></p>
    <InfoDetails summary="About import history"><ul><li><Text value="Only committed imports are shown." /></li><li><Text value="The list contains up to 100 recent records." /></li><li><Text value="Duplicate rows are shown in the Duplicates column." /></li></ul></InfoDetails>
    {!organizationId ? <p><Text value="Select an organization to inspect saved imports." /></p> : <>
      <LiveRefresh className="secondary-button" disabled={query.isFetching} onClick={refresh}><Text value="Refresh import history" /></LiveRefresh>
      {query.isFetching || query.isPending ? <p role="status"><Text value="Loading saved imports…" /></p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? tr("Import history is not permitted for your current membership or branch restrictions.") : tr("Unable to load saved import history. Check your connection or contact your administrator.")}</p><button className="secondary-button" onClick={refresh}><Text value="Retry import history" /></button></div>
          : !items.length ? <p><Text value="No saved sales imports. Only batches committed by the API appear here." /></p>
            : <>
              <p aria-live="polite"><Text value="History rows" />{" "}{formatNumber(currentOffset + 1, locale)}–{formatNumber(Math.min(currentOffset + 20, items.length), locale)} {" "}<Text value="of" />{" "}{formatNumber(items.length, locale)} {" "}<Text value="returned records." /></p>
              <div className="table-wrap" role="region" aria-label={tr("Scroll saved import history")} tabIndex={0}><table aria-label={tr("Saved sales import history")}><thead><tr>{["Source", "Actor", "Submitted rows", "Inserted rows", "Duplicates", "Status", "Saved at (server timestamp)", "Details"].map((label) => <th scope="col" key={label}>{tr(label)}</th>)}</tr></thead><tbody>{items.slice(currentOffset, currentOffset + 20).map((item) => <tr key={item.id}>
                <td><TableIdentity primary={item.source} secondary={<ShortReference value={item.id} />} /></td><td><ShortReference value={item.actor} /></td><td className="numeric-cell">{item.submitted_count === null ? tr("Not recorded") : formatNumber(item.submitted_count, locale)}</td><td className="numeric-cell">{formatNumber(item.row_count, locale)}</td><td className="numeric-cell">{item.duplicate_count === null ? tr("Not recorded") : formatNumber(item.duplicate_count, locale)}</td><td><StatusBadge value="committed" /></td><td><TableDate value={item.created_at} /></td><td><RecordDetails title="Import details"><DetailFields fields={[["Source", item.source], ["Job ID", <CopyValue value={item.id} label="Job ID" />], ["Submitted rows", item.submitted_count === null ? tr("Not recorded") : formatNumber(item.submitted_count, locale)], ["Inserted rows", formatNumber(item.row_count, locale)], ["Duplicates", item.duplicate_count === null ? tr("Not recorded") : formatNumber(item.duplicate_count, locale)], ["Status", tr("Committed")], ["Actor", <CopyValue value={item.actor} label="Actor" />], ["Saved at (server timestamp)", <TableDate value={item.created_at} />], ["Completed at (server timestamp)", item.completed_at === null ? tr("Not recorded") : <TableDate value={item.completed_at} />]]} /></RecordDetails></td>
              </tr>)}</tbody></table></div>
              {items.length > 20 && <PaginationBar label={tr("Import history pages")} page={Math.floor(currentOffset / 20) + 1} previousDisabled={currentOffset === 0} nextDisabled={currentOffset + 20 >= items.length} onPrevious={() => setOffset(Math.max(0, currentOffset - 20))} onNext={() => setOffset(currentOffset + 20)} previousLabel={<Text value="Previous history rows" />} nextLabel={<Text value="Next history rows" />} pageLabel={<Text value="Page" />} />}
            </>}
    </>}
  </section>;
}
