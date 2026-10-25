import { LiveRefresh } from "../realtime/live-data";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { useOrganization } from "../../app";
import { formatNumber } from "../../i18n/core";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { CopyValue, DetailFields, RecordDetails, TableIdentity } from "../../ui/table-content";
import { ApiError, apiRequest } from "../../lib/api";
import { PaginationBar } from "../../ui/operational-primitives";
import { Field } from "../../app";
import { useForm } from "react-hook-form";
import { RotateCcw } from "lucide-react";
import { useLiveSearch } from "../../lib/use-live-search";
import { ReferenceSelect } from "../reference-selects";
import { FilterFooter } from "../inventory-filters";
import { branchChoiceSchema } from "./branch-choice-contract";
import "./location-directory.css";

type Resource = "branches" | "locations";
const pageSize = 20;
const maximumOffset = 100_000;
const text = (maximum: number) => z.string().min(1).refine((value) => Array.from(value).length <= maximum);
const location = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), name: text(120), branch_id: z.string().uuid(), branch_name: text(120), kind: z.enum(["shelf", "backroom", "warehouse"]) });
const schemas = { branches: z.object({ items: z.array(branchChoiceSchema).max(pageSize + 1) }), locations: z.object({ items: z.array(location).max(pageSize + 1) }) };
const labels = {
  branches: { title: "Branches directory", loading: "Loading branches directory…", range: "Branches {p0}–{p1}", previous: "Previous branches page", next: "Next branches page", refresh: "Refresh branches directory", retry: "Retry branches directory" },
  locations: { title: "Locations directory", loading: "Loading locations directory…", range: "Locations {p0}–{p1}", previous: "Previous locations page", next: "Next locations page", refresh: "Refresh locations directory", retry: "Retry locations directory" },
};

function readPage(value: unknown, resource: Resource, organizationId: string) {
  const result = schemas[resource].safeParse(value);
  if (!result.success || result.data.items.some((item) => item.organization_id !== undefined && item.organization_id !== organizationId)
    || new Set(result.data.items.map((item) => item.id)).size !== result.data.items.length) throw new Error("Invalid branch/location directory snapshot.");
  return result.data;
}

export function LocationDirectories({ resource }: { resource?: Resource } = {}) {
  const { organizationId } = useOrganization();
  return <Directories key={`${organizationId}:${resource}`} organizationId={organizationId} resource={resource} />;
}

function Directories({ organizationId, resource }: { organizationId: string; resource?: Resource }) {
  if (!organizationId) return <p role="status"><Text value="Select an organization to browse branches and locations." /></p>;
  return <>{resource !== "locations" && <Directory resource="branches" organizationId={organizationId} />}{resource !== "branches" && <Directory resource="locations" organizationId={organizationId} />}</>;
}

function Directory({ organizationId, resource }: { organizationId: string; resource: Resource }) {
  const { t: tr, locale } = useI18n();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState({ branch_id: "", search: "", kind: "" });
  const params = new URLSearchParams();
  if (filter.branch_id) params.set("branch_id", filter.branch_id);
  if (filter.search) params.set("search", filter.search);
  if (filter.kind) params.set("kind", filter.kind);
  const filters = params.toString();
  const queryKey = filters ? [resource, organizationId, "directory", offset, filters] as const : [resource, organizationId, "directory", offset] as const;
  const denialKey = useMemo(() => ["location-directory-read-denied", resource, organizationId] as const, [resource, organizationId]);
  const denial = useQuery({ queryKey: denialKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity });
  const query = useQuery({
    queryKey, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
        try { return readPage(await apiRequest<unknown>(`/${resource}?limit=${pageSize + 1}&offset=${offset}${filters ? `&${filters}` : ""}`, { organizationId, signal }), resource, organizationId); }
      catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
        throw error;
      }
    },
    select: (value) => readPage(value, resource, organizationId),
  });
  useEffect(() => {
    if (query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
  }, [client, denialKey, query.error]);
  const snapshot = () => {
    const current = client.getQueryState(queryKey);
    if ((client.getQueryData<number>(denialKey) ?? 0) > 0 || current?.status !== "success" || current.fetchStatus !== "idle") return undefined;
    try { return readPage(current.data, resource, organizationId); } catch { return undefined; }
  };
  const retry = async () => {
    const generation = client.getQueryData<number>(denialKey);
    const result = await query.refetch({ cancelRefetch: true });
    const current = client.getQueryState(queryKey);
    if (result.status === "success" && current?.status === "success" && current.fetchStatus === "idle" && current.dataUpdatedAt === result.dataUpdatedAt && client.getQueryData<number>(denialKey) === generation) {
      try { readPage(current.data, resource, organizationId); client.setQueryData(denialKey, 0); } catch { /* Keep denial until a valid fresh response is current. */ }
    }
  };
  const busy = query.isPending || query.fetchStatus !== "idle";
  const data = snapshot();
  const items = data?.items.slice(0, pageSize) ?? [];
  const more = data?.items.length === pageSize + 1 && offset + pageSize <= maximumOffset;
  const move = (nextOffset: number) => {
    const current = snapshot();
    if (current && nextOffset >= 0 && nextOffset <= maximumOffset && (nextOffset < offset || current.items.length === pageSize + 1)) setOffset(nextOffset);
  };
  const refresh = () => {
    if (client.getQueryState(queryKey)?.fetchStatus !== "idle" || (client.getQueryData<number>(denialKey) ?? 0) > 0) return;
    setOffset(0);
    void client.invalidateQueries({ queryKey: filters ? [resource, organizationId, "directory", 0, filters] : [resource, organizationId, "directory", 0], exact: true, refetchType: "all" });
  };
  const label = labels[resource];
  return <section className="panel location-directory" aria-label={tr(label.title)}>
    <h2>{tr(label.title)}</h2>
    <p className="field-help"><Text value="Browse saved branches and locations." /></p>
    <LiveRefresh type="button" className="secondary-button" disabled={busy || denial.data > 0} onClick={refresh}>{tr(label.refresh)}</LiveRefresh>
    {resource === "locations" && <LocationFilters onApply={(value) => { setFilter(value); setOffset(0); }} />}
    {busy ? <p role="status">{tr(label.loading)}</p>
      : !data ? <div role="alert" className="form-error"><p>{tr(denial.data > 0 ? "Permission required" : "Unable to load this data")}</p><button type="button" className="secondary-button" onClick={() => void retry()}>{tr(label.retry)}</button></div>
        : !items.length ? <p><Text value="No records on this page." /></p> : <>
          <p aria-live="polite">{tr(label.range, { p0: formatNumber(offset + 1, locale), p1: formatNumber(offset + items.length, locale) })}</p>
          <div className="table-wrap" role="region" aria-label={tr(resource === "branches" ? "Scroll branches directory" : "Scroll locations directory")} tabIndex={0}>
            <table aria-label={tr(label.title)}><thead><tr><th scope="col"><Text value="Name" /></th>{resource === "branches" ? <th scope="col"><Text value="Code" /></th> : <><th scope="col"><Text value="Kind" /></th><th scope="col"><Text value="Branch" /></th></>}<th scope="col"><Text value="Details" /></th></tr></thead>
              <tbody>{items.map((item) => { const fields: Array<[string, React.ReactNode]> = [["Name", item.name], ["Record ID", <CopyValue value={item.id} label="Record ID" />]]; if ("code" in item) fields.push(["Code", item.code]); else fields.push(["Kind", tr(item.kind)], ["Branch", item.branch_name], ["Branch ID", <CopyValue value={item.branch_id} label="Branch ID" />]); return <tr key={item.id}><td><TableIdentity primary={item.name} /></td>{"code" in item ? <td>{item.code}</td> : <><td>{tr(item.kind)}</td><td>{item.branch_name}</td></>}<td><RecordDetails title={resource === "branches" ? "Branch details" : "Location details"}><DetailFields fields={fields} /></RecordDetails></td></tr>; })}</tbody>
            </table>
          </div>
        </>}
    <PaginationBar label={tr(label.title)} page={Math.floor(offset / pageSize) + 1} previousDisabled={!data || offset === 0} nextDisabled={!more} onPrevious={() => move(offset - pageSize)} onNext={() => move(offset + pageSize)} previousLabel={tr(label.previous)} nextLabel={tr(label.next)} />
    {offset >= maximumOffset && <p><Text value="The server offset limit is reached. Refresh the directory to return to the first page." /></p>}
  </section>;
}

function LocationFilters({ onApply }: { onApply: (value: { branch_id: string; search: string; kind: string }) => void }) {
  const { t } = useI18n();
  const { register, getValues, reset, setError, clearErrors, formState: { errors } } = useForm({ defaultValues: { branch_id: "", search: "", kind: "" } });
  const liveSearch = useLiveSearch(() => {
    const value = getValues();
    const search = value.search.trim();
    if (Array.from(search).length > 200) { setError("search", { message: t("Use at most 200 characters for location search.") }); return; }
    clearErrors("search");
    onApply({ ...value, search });
  });
  return <form data-navigation-safe className="inventory-filter-form collection-tools" noValidate onSubmit={(event) => { event.preventDefault(); liveSearch.apply(); }} onChange={(event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    if (target.name === "search") liveSearch.schedule();
    else if (target.name === "branch_id" || target.name === "kind") liveSearch.apply();
  }}>
    <ReferenceSelect resource="branches" label={t("Branch (all by default)")} name="branch_id" register={register} paginated />
    <Field label={t("Search locations")} error={errors.search?.message}><input type="search" className="input" placeholder={t("Location name or ID")} {...register("search")} {...liveSearch.inputProps} /></Field>
    <Field label={t("Location kind")}><select className="input" {...register("kind")}><option value="">{t("All kinds")}</option><option value="shelf">{t("shelf")}</option><option value="backroom">{t("backroom")}</option><option value="warehouse">{t("warehouse")}</option></select></Field>
    <FilterFooter help={t("Search updates as you type. Filters apply when selected. Press Enter to search now.")}><button type="button" className="secondary-button" onClick={() => { liveSearch.cancel(); reset(); onApply({ branch_id: "", search: "", kind: "" }); }}><RotateCcw size={16} aria-hidden="true" />{t("Clear filters")}</button></FilterFooter>
  </form>;
}
