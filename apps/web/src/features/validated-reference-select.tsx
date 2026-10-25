import { Select } from "../ui/select";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FieldValues, UseFormRegisterReturn } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass } from "../app";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { ApiError, apiRequest } from "../lib/api";
import type { ReferenceSelectProps } from "./reference-selects";

type Choice = { id?: string; name?: string; sku?: string; code?: string };
type Page = { items: Choice[] };
type Pages = { pages: Page[]; pageParams: number[] };
type Validator = NonNullable<ReferenceSelectProps<FieldValues>["validatePage"]>;
const pageSize = 20;
const maximumOffset = 100_000;
const envelope = z.object({ pages: z.array(z.unknown()).min(1).max(5001), pageParams: z.array(z.number().int().nonnegative()).min(1).max(5001) });

function readPages(value: unknown, organizationId: string, validate: Validator): Pages {
  const result = envelope.safeParse(value);
  if (!result.success || result.data.pages.length !== result.data.pageParams.length || result.data.pageParams.some((offset, index) => offset !== index * pageSize)) throw new Error("Invalid reference choice pages.");
  const pages = result.data.pages.map((page) => validate(page, organizationId));
  if (pages.some((page, index) => page.items.length > 21 || (index < pages.length - 1 && page.items.length !== 21))) throw new Error("Invalid reference choice continuation.");
  return { pages, pageParams: result.data.pageParams };
}
function safePages(value: unknown, organizationId: string, validate: Validator) {
  try { return readPages(value, organizationId, validate); } catch { return undefined; }
}
function denied(error: unknown) { return error instanceof ApiError && (error.status === 401 || error.status === 403); }
function labelFor(choice: Choice) {
  const primary = choice.name ?? choice.sku ?? choice.code ?? choice.id;
  const secondary = choice.sku ?? choice.code;
  return secondary && secondary !== primary ? `${primary} (${secondary})` : String(primary);
}
function choicesFor(data: Pages, exclude?: string) {
  const seen = new Set<string>();
  return data.pages.flatMap((page) => page.items.slice(0, pageSize)).filter((choice) => {
    if (!choice.id || choice.id === exclude || seen.has(choice.id)) return false;
    seen.add(choice.id); return true;
  });
}

// An infinite observer reads raw pages/pageParams before select(). A validated
// consumer must parse that envelope before using it, including during refetch.
export function ValidatedReferenceSelect<T extends FieldValues>({ resource, label, error, exclude, current, organizationId, registration, search, validatePage, disabled }: ReferenceSelectProps<T> & { organizationId: string; registration: UseFormRegisterReturn; validatePage: Validator }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const queryKey = useMemo(() => search === undefined ? [resource, organizationId, "paginated"] : [resource, organizationId, "paginated", search], [resource, organizationId, search]);
  const key = JSON.stringify(queryKey);
  const denialKey = useMemo(() => ["validated-reference-denied", resource, organizationId], [resource, organizationId]);
  const denial = useQuery({ queryKey: denialKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity });
  const requestMore = useRef<string | null>(null);
  const [continuation, setContinuation] = useState<{ key: string; pending: boolean; error: Error | null } | null>(null);
  const [selected, setSelected] = useState<Choice | undefined>();
  const selectedValue = useRef(current?.id ?? "");
  const selectRef = useRef<HTMLSelectElement | null>(null);
  const query = useQuery({
    queryKey, gcTime: search === undefined ? undefined : 0,
    enabled: Boolean(organizationId) && denial.data === 0,
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const more = requestMore.current === key;
      requestMore.current = null;
      const prior = safePages(client.getQueryData(queryKey), organizationId, validatePage);
      const fetchPage = async (offset: number) => validatePage(await apiRequest<unknown>(`/${resource}?limit=21&offset=${offset}${search ? `&search=${encodeURIComponent(search)}` : ""}`, { organizationId, signal }), organizationId);
      try {
        if (more) {
          const offset = (prior?.pages.length ?? 0) * pageSize;
          if (!prior || prior.pages.at(-1)!.items.length !== 21 || offset > maximumOffset) throw new Error("Reference choices are unavailable.");
          return readPages({ pages: [...prior.pages, await fetchPage(offset)], pageParams: [...prior.pageParams, offset] }, organizationId, validatePage);
        }
        const pages: Page[] = [];
        for (let index = 0; index < (prior?.pages.length ?? 1); index++) {
          const page = await fetchPage(index * pageSize);
          pages.push(page);
          if (page.items.length < 21) break;
        }
        return readPages({ pages, pageParams: pages.map((_, index) => index * pageSize) }, organizationId, validatePage);
      } catch (error) {
        if (denied(error)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
        throw error;
      }
    },
    select: (value) => readPages(value, organizationId, validatePage),
  });
  useEffect(() => {
    if (denied(query.error)) client.setQueryData<number>(denialKey, (value = 0) => value + 1);
  }, [client, denialKey, query.error]);
  const rawData = client.getQueryData(queryKey);
  const data = useMemo(() => safePages(rawData, organizationId, validatePage), [rawData, organizationId, validatePage]);
  const loadingMore = continuation?.key === key && continuation.pending;
  const moreError = continuation?.key === key && continuation.error !== null && continuation.error === query.error;
  const quarantined = denial.data > 0 || denied(query.error);
  const busy = query.isPending || (query.fetchStatus !== "idle" && !loadingMore);
  const visible = Boolean(data) && !quarantined && !busy && (!query.isError || moreError);
  const choices = useMemo(() => visible ? choicesFor(data!, exclude) : [], [visible, data, exclude]);
  const saved = selected ?? current;
  const savedMissing = visible && saved && saved.id !== exclude && !choices.some((choice) => choice.id === saved.id);
  const moreAvailable = visible && data!.pages.at(-1)!.items.length === 21 && data!.pages.length * pageSize <= maximumOffset;
  const retry = async () => {
    requestMore.current = null; setContinuation(null);
    const generation = client.getQueryData<number>(denialKey);
    const result = await query.refetch({ cancelRefetch: true });
    const state = client.getQueryState(queryKey);
    if (result.isSuccess && state?.status === "success" && state.fetchStatus === "idle" && state.dataUpdatedAt === result.dataUpdatedAt && safePages(state.data, organizationId, validatePage) && client.getQueryData<number>(denialKey) === generation) client.setQueryData(denialKey, 0);
  };
  const loadMore = async () => {
    if (!moreAvailable || client.isFetching({ queryKey, exact: true })) return;
    requestMore.current = key;
    setContinuation({ key, pending: true, error: null });
    const result = await query.refetch({ cancelRefetch: false });
    setContinuation({ key, pending: false, error: result.error });
  };
  useLayoutEffect(() => {
    if (selectRef.current && selectedValue.current && Array.from(selectRef.current.options).some((option) => option.value === selectedValue.current)) selectRef.current.value = selectedValue.current;
  }, [choices, savedMissing]);
  const unavailable = !busy && !visible;
  const help = quarantined ? "Permission required" : busy ? "Loading choices…" : unavailable ? "Choices could not be loaded. Retry the page." : undefined;
  return <div className="reference-select-group" style={{ display: "grid", gap: "0.5rem" }}>
    <Field label={label} error={error ?? (busy ? undefined : help)}>
      <Select className={fieldClass} disabled={disabled || !visible || query.fetchStatus !== "idle" || (!choices.length && !savedMissing)} {...registration} ref={(element) => { registration.ref(element); selectRef.current = element; }} onChange={(event) => {
        if (disabled) return;
        const state = client.getQueryState(queryKey);
        const live = safePages(state?.data, organizationId, validatePage);
        if (!live || state?.fetchStatus !== "idle" || (state.status !== "success" && !(moreError && state.error === continuation?.error)) || (client.getQueryData<number>(denialKey) ?? 0) > 0) return;
        const value = event.target.value;
        const choice = choicesFor(live, exclude).find((item) => item.id === value) ?? (saved?.id === value && value !== exclude ? saved : undefined);
        if (value && !choice) return;
        selectedValue.current = value; setSelected(choice); void registration.onChange(event);
      }}>
        <option value="">{choices.length ? tr("Choose {p0}", { p0: tr(label.toLowerCase()) }) : tr("No {p0} available", { p0: tr(resource) })}</option>
        {savedMissing && <option value={saved.id}>{labelFor(saved)} <Text value="(saved)" /></option>}
        {choices.map((choice) => <option key={choice.id} value={choice.id}>{labelFor(choice)}</option>)}
      </Select>
    </Field>
    {busy && <p className="field-help" role="status"><Text value="Loading choices…" /></p>}
    {(unavailable || quarantined) && <button type="button" className="button" disabled={query.isFetching} onClick={() => void retry()}><Text value="Retry loading" />{" "}{resource}</button>}
    {moreAvailable && <div className="reference-select-actions" style={{ display: "grid", gap: "0.35rem" }}>
      <button type="button" className="button" disabled={query.fetchStatus !== "idle"} onClick={() => void loadMore()}>{tr(loadingMore ? "Loading more {p0}…" : moreError ? "Retry loading more {p0}" : "Load more {p0}", { p0: tr(resource) })}</button>
      {moreError && <small className="form-error" role="alert"><Text value="Could not load additional" />{" "}{resource}<Text value=". Retry to continue." /></small>}
    </div>}
  </div>;
}
