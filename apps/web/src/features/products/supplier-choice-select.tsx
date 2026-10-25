import { Select } from "../../ui/select";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { UseFormRegister } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass } from "../../app";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { ApiError, apiRequest } from "../../lib/api";
import { supplierDetailSchema } from "./catalog-detail-contract";

type Supplier = z.infer<typeof supplierDetailSchema>;
type Pages = { pages: { items: Supplier[] }[]; pageParams: number[] };
const pageSize = 20;
const maximumOffset = 100_000;
const pageSchema = z.object({ items: z.array(supplierDetailSchema).max(21) });
const envelope = z.object({ pages: z.array(z.unknown()).min(1).max(5001), pageParams: z.array(z.number().int().nonnegative()).min(1).max(5001) });
function readPage(value: unknown, organizationId: string) {
  const result = pageSchema.safeParse(value);
  if (!result.success || result.data.items.some((item) => item.organization_id !== organizationId) || new Set(result.data.items.map((item) => item.id)).size !== result.data.items.length) throw new Error("Invalid supplier choices.");
  return result.data;
}
function readPages(value: unknown, organizationId: string): Pages {
  const result = envelope.safeParse(value);
  if (!result.success || result.data.pages.length !== result.data.pageParams.length || result.data.pageParams.some((offset, index) => offset !== index * pageSize)) throw new Error("Invalid supplier choice pages.");
  const pages = result.data.pages.map((page) => readPage(page, organizationId));
  if (pages.slice(0, -1).some((page) => page.items.length !== 21)) throw new Error("Invalid supplier choice continuation.");
  return { pages, pageParams: result.data.pageParams };
}
function safePages(value: unknown, organizationId: string) { try { return readPages(value, organizationId); } catch { return undefined; } }

// A plain query validates the aggregate before using it. An infinite observer
// evaluates raw pages/pageParams before select(), so malformed shared cache can
// throw before a consumer validator gets to conceal the choices.
export function SupplierChoiceSelect({ organizationId, search, register }: { organizationId: string; search: string; register: UseFormRegister<{ supplier_id: string }> }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const queryKey = useMemo(() => ["suppliers", organizationId, "paginated", search], [organizationId, search]);
  const key = JSON.stringify(queryKey);
  const denialKey = useMemo(() => ["supplier-choices-denied", organizationId], [organizationId]);
  const denial = useQuery({ queryKey: denialKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity });
  const moreRequest = useRef<string | undefined>(undefined);
  const [moreState, setMoreState] = useState<{ key: string; loading: boolean; error: boolean } | null>(null);
  const [selected, setSelected] = useState<Supplier | undefined>();
  const selectedValue = useRef("");
  const selectRef = useRef<HTMLSelectElement | null>(null);
  const registration = register("supplier_id");
  const query = useQuery({
    queryKey, gcTime: 0, enabled: Boolean(organizationId) && denial.data === 0,
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const next = moreRequest.current === key;
      moreRequest.current = undefined;
      const prior = safePages(client.getQueryData(queryKey), organizationId);
      const fetchPage = async (offset: number) => readPage(await apiRequest<unknown>(`/suppliers?limit=21&offset=${offset}${search ? `&search=${encodeURIComponent(search)}` : ""}`, { organizationId, signal }), organizationId);
      try {
        if (next) {
          const offset = (prior?.pages.length ?? 0) * pageSize;
          if (!prior || prior.pages.at(-1)!.items.length !== 21 || offset > maximumOffset) throw new Error("Supplier choices are unavailable.");
          return { pages: [...prior.pages, await fetchPage(offset)], pageParams: [...prior.pageParams, offset] };
        }
        const pages: Pages["pages"] = [];
        for (let index = 0; index < (prior?.pages.length ?? 1); index++) {
          const page = await fetchPage(index * pageSize);
          pages.push(page);
          if (page.items.length < 21) break;
        }
        return { pages, pageParams: pages.map((_, index) => index * pageSize) };
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
        throw error;
      }
    },
    select: (value) => readPages(value, organizationId),
  });
  const loadingMore = moreState?.key === key && moreState.loading;
  const moreError = moreState?.key === key && moreState.error;
  // Inspect current raw data as well as query status: select errors can retain a
  // previous successful projection, which must not expose cached/saved labels.
  const data = safePages(client.getQueryData(queryKey), organizationId);
  const denied = denial.data > 0 || (query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403));
  const busy = query.isPending || (query.fetchStatus !== "idle" && !loadingMore);
  const visible = Boolean(data) && !denied && !busy && (!query.isError || moreError);
  const choices = (visible ? data!.pages.flatMap((page) => page.items.slice(0, pageSize)) : []).filter((item, index, all) => all.findIndex((other) => other.id === item.id) === index);
  const savedMissing = visible && selected && !choices.some((item) => item.id === selected.id);
  const nextOffset = (data?.pages.length ?? 0) * pageSize;
  const hasMore = visible && data!.pages.at(-1)!.items.length === 21 && nextOffset <= maximumOffset;
  const retry = async () => {
    moreRequest.current = undefined;
    setMoreState(null);
    const generation = client.getQueryData<number>(denialKey);
    const result = await query.refetch({ cancelRefetch: true });
    const state = client.getQueryState(queryKey);
    if (result.isSuccess && state?.status === "success" && state.fetchStatus === "idle" && state.dataUpdatedAt === result.dataUpdatedAt && safePages(state.data, organizationId) && client.getQueryData<number>(denialKey) === generation) client.setQueryData(denialKey, 0);
  };
  const loadMore = async () => {
    if (!hasMore || client.isFetching({ queryKey, exact: true })) return;
    moreRequest.current = key;
    setMoreState({ key, loading: true, error: false });
    const result = await query.refetch({ cancelRefetch: false });
    setMoreState({ key, loading: false, error: result.isError });
  };
  useLayoutEffect(() => {
    if (selectRef.current && selectedValue.current && Array.from(selectRef.current.options).some((option) => option.value === selectedValue.current)) selectRef.current.value = selectedValue.current;
  }, [choices, savedMissing]);
  const unavailable = !busy && !visible;
  const help = denied ? "Permission required" : busy ? "Loading choices…" : unavailable ? "Choices could not be loaded. Retry the page." : undefined;
  return <div className="reference-select-group" style={{ display: "grid", gap: "0.5rem" }}>
    <Field label={tr("Catalog supplier")} error={help}>
      <Select className={fieldClass} disabled={!visible || (!choices.length && !savedMissing)} {...registration} ref={(element) => { registration.ref(element); selectRef.current = element; }} onChange={(event) => {
        const state = client.getQueryState(queryKey);
        const current = safePages(state?.data, organizationId);
        if (!current || state?.fetchStatus !== "idle" || (state.status !== "success" && !moreError) || (client.getQueryData<number>(denialKey) ?? 0) > 0) return;
        const value = event.target.value;
        const choice = current.pages.flatMap((page) => page.items.slice(0, pageSize)).find((item) => item.id === value) ?? (selected?.id === value ? selected : undefined);
        if (value && !choice) return;
        selectedValue.current = value; setSelected(choice); void registration.onChange(event);
      }}>
        <option value="">{choices.length ? tr("Choose {p0}", { p0: tr("catalog supplier") }) : tr("No {p0} available", { p0: tr("suppliers") })}</option>
        {savedMissing && <option value={selected.id}>{selected.name} <Text value="(saved)" /></option>}
        {choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Select>
    </Field>
    {(unavailable || denied) && <button type="button" className="button" disabled={query.isFetching} onClick={() => void retry()}><Text value="Retry loading" />{" "}<Text value="suppliers" /></button>}
    {hasMore && <div className="reference-select-actions" style={{ display: "grid", gap: "0.35rem" }}>
      <button type="button" className="button" disabled={query.fetchStatus !== "idle"} onClick={() => void loadMore()}>{tr(loadingMore ? "Loading more {p0}…" : moreError ? "Retry loading more {p0}" : "Load more {p0}", { p0: tr("suppliers") })}</button>
      {moreError && <small className="form-error" role="alert"><Text value="Could not load additional" />{" "}<Text value="suppliers" /><Text value=". Retry to continue." /></small>}
    </div>}
  </div>;
}
