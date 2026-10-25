import { LiveRefresh } from "../realtime/live-data";
import { Select } from "../../ui/select";
import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Field, useOrganization } from "../../app";
import { formatNumber, formatQuantity } from "../../i18n/core";
import { StatusBadge } from "../../ui/status-badge";
import { FormActions, PaginationBar, SectionHeader } from "../../ui/operational-primitives";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { ApiError, apiRequest } from "../../lib/api";
import { RefreshCw, RotateCcw } from "lucide-react";
import { CatalogCategoryFilter } from "./catalog-category-filter";
import { CatalogLifecycleAction } from "./catalog-lifecycle-recovery";
import "./catalog-directory.css";
import { useLiveSearch } from "../../lib/use-live-search";

type Resource = "products" | "suppliers";
type CatalogStatus = "active" | "archived" | "all";
const pageSize = 20;
const maximumOffset = 100_000;
const identity = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), name: z.string().min(1) });
const lifecycle = { archived_at: z.string().datetime({ offset: true }).nullable().optional(), lifecycle_version: z.number().int().safe().min(1).optional() };
const product = identity.extend({ sku: z.string().min(1), unit: z.string().min(1), safety_stock_milli: z.number().int().safe().min(0).max(1_000_000_000_000), category_id: z.string().uuid().nullable().optional(), ...lifecycle });
const supplier = identity.extend({ lead_time_days: z.number().int().safe().min(0).max(365), ...lifecycle });
const schemas = { products: z.object({ items: z.array(product).max(pageSize + 1) }), suppliers: z.object({ items: z.array(supplier).max(pageSize + 1) }) };
const labels = {
  products: { title: "Products directory", loading: "Loading products directory…", empty: "No products on this page.", range: "Products {p0}–{p1}", previous: "Previous products page", next: "Next products page", refresh: "Refresh products directory", retry: "Retry products directory", scroll: "Scroll products directory" },
  suppliers: { title: "Suppliers directory", loading: "Loading suppliers directory…", empty: "No suppliers on this page.", range: "Suppliers {p0}–{p1}", previous: "Previous suppliers page", next: "Next suppliers page", refresh: "Refresh suppliers directory", retry: "Retry suppliers directory", scroll: "Scroll suppliers directory" },
};

export function CatalogDirectory({ resource, onSelect, selectedID }: { resource: Resource; onSelect?: (id: string) => void; selectedID?: string }) {
  const { organizationId } = useOrganization();
  return <Directory key={`${organizationId}:${resource}`} organizationId={organizationId} resource={resource} onSelect={onSelect} selectedID={selectedID} />;
}

function Directory({ organizationId, resource, onSelect, selectedID }: { organizationId: string; resource: Resource; onSelect?: (id: string) => void; selectedID?: string }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState<CatalogStatus>("active");
  const [draftSearch, setDraftSearch] = useState("");
  const [draftCategory, setDraftCategory] = useState("");
  const [draftStatus, setDraftStatus] = useState<CatalogStatus>("active");
  const [searchError, setSearchError] = useState(false);
  const searchID = useId();
  const label = labels[resource];
  const parseSnapshot = (value: unknown) => {
    const result = schemas[resource].safeParse(value);
    if (!result.success || result.data.items.some((item) => item.organization_id !== organizationId)
      || new Set(result.data.items.map((item) => item.id)).size !== result.data.items.length) throw new Error("Invalid catalog directory snapshot.");
    if (category && result.data.items.some((item) => !("category_id" in item) || item.category_id !== (category === "none" ? null : category))) throw new Error("Product response ignored category filter.");
    if (status !== "all" && result.data.items.some((item) => Boolean(item.archived_at) !== (status === "archived"))) throw new Error("Catalog response ignored status filter.");
    return result.data;
  };
  const query = useQuery({
    queryKey: [resource, organizationId, "directory", offset, search, category, status], enabled: Boolean(organizationId), retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      // Existing catalog lists return items only. One extra row determines whether
      // another page exists; do not invent a total count or a next_offset field.
      const statusQuery = status === "active" ? "" : `&status=${status}`;
      return parseSnapshot(await apiRequest<unknown>(`/${resource}?limit=${pageSize + 1}&offset=${offset}${statusQuery}${search ? `&search=${encodeURIComponent(search)}` : ""}${category ? `&category_id=${encodeURIComponent(category)}` : ""}`, { organizationId, signal }));
    },
    select: parseSnapshot,
  });
  const busy = query.isPending || query.fetchStatus !== "idle";
  const items = query.data?.items.slice(0, pageSize) ?? [];
  const more = query.data?.items.length === pageSize + 1 && offset < maximumOffset;
  const denied = query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403);
  const applySearch = (next: { category?: string; status?: CatalogStatus } = {}) => {
    // Product search preserves the existing server pattern, including spaces.
    const term = resource === "suppliers" ? draftSearch.trim() : draftSearch;
    if (resource === "suppliers" && Array.from(term).length > 200) { setSearchError(true); return; }
    setSearchError(false); setSearch(term); setCategory(next.category ?? draftCategory); setStatus(next.status ?? draftStatus); setOffset(0);
  };
  const liveSearch = useLiveSearch(() => applySearch());
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: [resource, organizationId, "directory", 0, search, category, status], exact: true, refetchType: "all" });
  };
  const headings = resource === "products" ? ["SKU", "Name", "Unit", "Safety stock"] : ["Name", "Lead time (days)"];
  return <section className="panel catalog-directory" aria-label={tr(label.title)}>
    <SectionHeader title={tr(label.title)} description={<Text value="Find and manage products or suppliers." />} actions={organizationId && <LiveRefresh type="button" className="secondary-button" disabled={busy} onClick={refresh}>
      <RefreshCw size={16} aria-hidden="true" />{tr(label.refresh)}
    </LiveRefresh>} />
    {!organizationId ? <p><Text value="Select an organization to browse the catalog directory." /></p> : <>
      <form data-navigation-safe className="inventory-filter-form catalog-directory-search collection-tools" noValidate onSubmit={(event) => { event.preventDefault(); liveSearch.apply(); }}>
        <div className="collection-search">
        <Field label={tr(resource === "products" ? "Search product SKU or name" : "Search supplier names")} error={searchError ? tr("Use at most 200 characters for supplier search.") : undefined}>
          <input id={searchID} className="input" type="search" value={draftSearch} aria-invalid={searchError} aria-describedby={`${searchID}-help`} {...liveSearch.inputProps} onChange={(event) => { setDraftSearch(event.target.value); setSearchError(false); liveSearch.schedule(); }} />
        </Field>
        </div>
        <Field label={tr("Catalog status")}>
          <Select id={`${searchID}-status`} className="input" value={draftStatus} onChange={(event) => { const status = event.target.value as CatalogStatus; setDraftStatus(status); liveSearch.cancel(); applySearch({ status }); }}>
            <option value="active">{tr("Active records")}</option><option value="archived">{tr("Archived records")}</option><option value="all">{tr("All records")}</option>
          </Select>
        </Field>
        {resource === "products" && <CatalogCategoryFilter organizationId={organizationId} value={draftCategory} onChange={(category) => { setDraftCategory(category); liveSearch.cancel(); applySearch({ category }); }} />}
        <div className="collection-footer">
          <FormActions className="collection-submit">
            <button type="button" className="secondary-button" disabled={!draftSearch && !search && !draftCategory && !category && draftStatus === "active" && status === "active"} onClick={() => { liveSearch.cancel(); setDraftSearch(""); setSearch(""); setDraftCategory(""); setCategory(""); setDraftStatus("active"); setStatus("active"); setSearchError(false); setOffset(0); }}><RotateCcw size={16} aria-hidden="true" />{tr("Clear filters")}</button>
          </FormActions>
          <div className="collection-footer-copy">
            <p id={`${searchID}-help`} className="field-help filter-help collection-help">{tr("Search updates as you type. Filters apply when selected. Press Enter to search now.")}</p>
          </div>
        </div>
      </form>
      {search && <p aria-live="polite">{tr("Search results for “{p0}”", { p0: search })}</p>}
      {busy ? <p role="status">{tr(label.loading)}</p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? tr("Permission required") : tr("Unable to load this data")}</p><button type="button" className="secondary-button" onClick={() => void query.refetch()}>{tr(label.retry)}</button></div>
          : <>
            {items.length === 0 ? <p>{search ? tr(resource === "products" ? "No products match this server search." : "No suppliers match this server search.") : tr(label.empty)}</p> : <>
              <p aria-live="polite">{tr(label.range, { p0: formatNumber(offset + 1, locale), p1: formatNumber(offset + items.length, locale) })}</p>
              <div className="table-wrap" role="region" tabIndex={0} aria-label={tr(label.scroll)}>
                <table aria-label={tr(label.title)}><thead><tr>{[...headings, "Catalog status", ...(onSelect ? ["Details"] : []), "Lifecycle"].map((heading) => <th scope="col" key={heading}>{tr(heading)}</th>)}</tr></thead>
                  <tbody>{items.map((item) => <tr key={item.id}>
                    {"sku" in item && <td>{item.sku}</td>}<td>{item.name}</td>
                    {"unit" in item && <td>{item.unit}</td>}
                    {"safety_stock_milli" in item && <td className="numeric-cell">{formatQuantity(item.safety_stock_milli, locale)}</td>}
                    {"lead_time_days" in item && <td className="numeric-cell">{formatNumber(item.lead_time_days, locale)}</td>}<td><StatusBadge value={item.archived_at ? "archived" : "active"} /></td>
                    {onSelect && <td><button type="button" className="secondary-button" aria-label={tr("View details for {p0}", { p0: item.name })} aria-pressed={selectedID === item.id} onClick={() => onSelect(item.id)}>{tr("View details")}</button></td>}
                    <CatalogLifecycleAction organizationId={organizationId} resource={resource} id={item.id} archived={Boolean(item.archived_at)} version={item.lifecycle_version} readReady={() => {
                      const state = client.getQueryState([resource, organizationId, "directory", offset, search, category, status]);
                      if (state?.status !== "success" || state.fetchStatus !== "idle") return false;
                      try {
                        const row = parseSnapshot(state.data).items.find((row) => row.id === item.id);
                        return Boolean(row && row.lifecycle_version === item.lifecycle_version && row.archived_at === item.archived_at);
                      } catch { return false; }
                    }} />
                  </tr>)}</tbody>
                </table>
              </div>
            </>}
            <PaginationBar label={tr(label.title)} page={Math.floor(offset / pageSize) + 1} previousDisabled={offset === 0} nextDisabled={!more} onPrevious={() => setOffset((value) => Math.max(0, value - pageSize))} onNext={() => { if (more) setOffset((value) => Math.min(maximumOffset, value + pageSize)); }} previousLabel={tr(label.previous)} nextLabel={tr(label.next)} />
            {offset >= maximumOffset && <p><Text value="The server offset limit is reached. Refresh the directory to return to the first page." /></p>}
          </>}
    </>}
  </section>;
}
