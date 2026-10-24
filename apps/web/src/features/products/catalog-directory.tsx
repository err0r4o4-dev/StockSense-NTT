import { Select } from "../../ui/select";
import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useOrganization } from "../../app";
import { formatNumber, formatQuantity } from "../../i18n/core";
import { StatusBadge } from "../../ui/status-badge";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { ApiError, apiRequest } from "../../lib/api";
import { RefreshCw } from "lucide-react";
import { CatalogCategoryFilter } from "./catalog-category-filter";
import { CatalogLifecycleAction } from "./catalog-lifecycle-recovery";
import "./catalog-directory.css";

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

export function CatalogDirectory({ resource }: { resource: Resource }) {
  const { organizationId } = useOrganization();
  return <Directory key={`${organizationId}:${resource}`} organizationId={organizationId} resource={resource} />;
}

function Directory({ organizationId, resource }: { organizationId: string; resource: Resource }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState<CatalogStatus>("active");
  const [draftSearch, setDraftSearch] = useState("");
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
  const refresh = () => {
    setOffset(0);
    void client.invalidateQueries({ queryKey: [resource, organizationId, "directory", 0, search, category, status], exact: true, refetchType: "all" });
  };
  const headings = resource === "products" ? ["SKU", "Name", "Unit", "Safety stock"] : ["Name", "Lead time (days)"];
  return <section className="panel catalog-directory" aria-label={tr(label.title)}>
    <div className="section-toolbar catalog-directory-toolbar">
      <div><h2>{tr(label.title)}</h2><p className="field-help"><Text value="Find and manage products or suppliers." /></p></div>
      {organizationId && <button type="button" className="secondary-button" disabled={busy} onClick={refresh}>
        <RefreshCw size={16} aria-hidden="true" />{tr(label.refresh)}
      </button>}
    </div>
    {!organizationId ? <p><Text value="Select an organization to browse the catalog directory." /></p> : <>
      <label htmlFor={`${searchID}-status`}>{tr("Catalog status")}</label>
      <Select id={`${searchID}-status`} className="input" value={status} onChange={(event) => { setStatus(event.target.value as CatalogStatus); setOffset(0); }}>
        <option value="active">{tr("Active records")}</option><option value="archived">{tr("Archived records")}</option><option value="all">{tr("All records")}</option>
      </Select>
      {resource === "products" && <CatalogCategoryFilter organizationId={organizationId} value={category} onChange={(value) => { setCategory(value); setOffset(0); }} />}
      <form data-navigation-safe className="catalog-directory-search" noValidate onSubmit={(event) => {
        event.preventDefault();
        // Product search preserves the existing server pattern, including spaces.
        const term = resource === "suppliers" ? draftSearch.trim() : draftSearch;
        if (resource === "suppliers" && Array.from(term).length > 200) { setSearchError(true); return; }
        setSearchError(false); setSearch(term); setOffset(0);
      }}>
        <label htmlFor={searchID}>{tr(resource === "products" ? "Search product SKU or name" : "Search supplier names")}</label>
        <input id={searchID} className="input" type="search" value={draftSearch} aria-invalid={searchError} aria-describedby={`${searchID}-help${searchError ? ` ${searchID}-error` : ""}`} onChange={(event) => { setDraftSearch(event.target.value); setSearchError(false); }} />
        <p id={`${searchID}-help`} className="field-help">{tr(resource === "products" ? "Search saved product names or SKUs." : "Search saved supplier names.")}</p>
        {searchError && <p id={`${searchID}-error`} role="alert"><Text value="Use at most 200 characters for supplier search." /></p>}
        <div className="catalog-directory-search-actions">
          <button type="submit" className="button">{tr(resource === "products" ? "Search product directory" : "Search suppliers")}</button>
          {(search || draftSearch) && <button type="button" className="secondary-button" onClick={() => { setSearch(""); setDraftSearch(""); setSearchError(false); setOffset(0); }}>{tr(resource === "products" ? "Clear product search" : "Clear supplier search")}</button>}
        </div>
      </form>
      {search && <p aria-live="polite">{tr("Search results for “{p0}”", { p0: search })}</p>}
      {busy ? <p role="status">{tr(label.loading)}</p>
        : query.isError ? <div className="form-error" role="alert"><p>{denied ? tr("Permission required") : tr("Unable to load this data")}</p><button type="button" className="secondary-button" onClick={() => void query.refetch()}>{tr(label.retry)}</button></div>
          : <>
            {items.length === 0 ? <p>{search ? tr(resource === "products" ? "No products match this server search." : "No suppliers match this server search.") : tr(label.empty)}</p> : <>
              <p aria-live="polite">{tr(label.range, { p0: formatNumber(offset + 1, locale), p1: formatNumber(offset + items.length, locale) })}</p>
              <div className="table-wrap" role="region" tabIndex={0} aria-label={tr(label.scroll)}>
                <table aria-label={tr(label.title)}><thead><tr>{[...headings, "Catalog status", "Lifecycle"].map((heading) => <th scope="col" key={heading}>{tr(heading)}</th>)}</tr></thead>
                  <tbody>{items.map((item) => <tr key={item.id}>
                    {"sku" in item && <td>{item.sku}</td>}<td>{item.name}</td>
                    {"unit" in item && <td>{item.unit}</td>}
                    {"safety_stock_milli" in item && <td className="numeric-cell">{formatQuantity(item.safety_stock_milli, locale)}</td>}
                    {"lead_time_days" in item && <td className="numeric-cell">{formatNumber(item.lead_time_days, locale)}</td>}<td><StatusBadge value={item.archived_at ? "archived" : "active"} /></td><CatalogLifecycleAction organizationId={organizationId} resource={resource} id={item.id} archived={Boolean(item.archived_at)} version={item.lifecycle_version} readReady={() => {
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
            <nav className="catalog-directory-pages" aria-label={tr(label.title)}>
              <button type="button" className="secondary-button" disabled={offset === 0} onClick={() => setOffset((value) => Math.max(0, value - pageSize))}>{tr(label.previous)}</button>
              <button type="button" className="secondary-button" disabled={!more} onClick={() => { if (more) setOffset((value) => Math.min(maximumOffset, value + pageSize)); }}>{tr(label.next)}</button>
            </nav>
            {offset >= maximumOffset && <p><Text value="The server offset limit is reached. Refresh the directory to return to the first page." /></p>}
          </>}
    </>}
  </section>;
}
