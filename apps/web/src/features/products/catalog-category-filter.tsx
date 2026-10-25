import { Select } from "../../ui/select";
import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { ApiError, apiRequest } from "../../lib/api";
import { PaginationBar } from "../../ui/operational-primitives";
import { LiveRefresh } from "../realtime/live-data";

const pageSize = 20;
const maximumOffset = 100_000;
const choicesSchema = z.object({ items: z.array(z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), name: z.string().min(1).max(120) })).max(pageSize + 1) });

export function CatalogCategoryFilter({ organizationId, value, onChange }: { organizationId: string; value: string; onChange: (value: string) => void }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const id = useId();
  const [offset, setOffset] = useState(0);
  const key = ["product-categories", organizationId, "directory-filter", offset];
  const query = useQuery({
    queryKey: key, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const result = choicesSchema.safeParse(await apiRequest<unknown>(`/product-categories?limit=${pageSize + 1}&offset=${offset}`, { organizationId, signal }));
      if (!result.success || result.data.items.some((item) => item.organization_id !== organizationId)
        || new Set(result.data.items.map((item) => item.id)).size !== result.data.items.length) throw new Error("Invalid category choices.");
      return result.data;
    },
  });
  const busy = query.isPending || query.fetchStatus !== "idle";
  const visible = !busy && query.isSuccess;
  const choices = visible ? query.data.items.slice(0, pageSize) : [];
  const denied = query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403);
  return <div className="catalog-category-filter">
    <label htmlFor={id}><Text value="Filter products by category" /></label>
    <Select id={id} className="input" value={value} onChange={(event) => {
      const next = event.target.value;
      if (next === "" || next === "none" || choices.some((item) => item.id === next)) onChange(next);
    }}>
      <option value=""><Text value="All categories" /></option>
      <option value="none"><Text value="Uncategorized products" /></option>
      {value && value !== "none" && !choices.some((item) => item.id === value) && <option value={value}><Text value="Selected category (outside this choice page)" /></option>}
      {choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </Select>
    <LiveRefresh type="button" className="secondary-button" disabled={busy} onClick={() => {
      setOffset(0);
      void client.invalidateQueries({ queryKey: ["product-categories", organizationId, "directory-filter", 0], exact: true, refetchType: "all" });
    }}><Text value="Refresh category choices" /></LiveRefresh>
    {busy ? <p role="status"><Text value="Loading category choices…" /></p>
      : query.isError ? <div role="alert" className="form-error"><p>{denied ? tr("Permission required") : tr("Unable to load this data")}</p><button type="button" className="secondary-button" onClick={() => void query.refetch()}><Text value="Retry category choices" /></button></div>
        : <>
          {!choices.length && <p><Text value="No categories on this choice page." /></p>}
          {(offset > 0 || query.data.items.length === pageSize + 1) && <>
            <p className="field-help"><Text value="Category choices have their own pages. Changing choices pages keeps the product filter." /></p>
            <PaginationBar label={tr("Category choices")} page={Math.floor(offset / pageSize) + 1} previousDisabled={offset === 0} nextDisabled={query.data.items.length !== pageSize + 1 || offset >= maximumOffset} onPrevious={() => setOffset(Math.max(0, offset - pageSize))} onNext={() => setOffset(Math.min(maximumOffset, offset + pageSize))} previousLabel={<Text value="Previous category choices" />} nextLabel={<Text value="Next category choices" />} pageLabel={<Text value="Page" />} />
          </>}
          {offset >= maximumOffset && <p><Text value="The server offset limit is reached. Refresh the directory to return to the first page." /></p>}
        </>}
  </div>;
}
