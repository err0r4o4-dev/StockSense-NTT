import { Select } from "../ui/select";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FieldPath, FieldValues, UseFormRegister, UseFormRegisterReturn } from "react-hook-form";
import { z } from "zod";
import { ApiError, apiRequest } from "../lib/api";
import { Field, fieldClass, useOrganization } from "../app";
import { ValidatedReferenceSelect } from "./validated-reference-select";

type Resource = Record<string, unknown> & { id?: string; name?: string; sku?: string; code?: string; branch_name?: string; kind?: string };
type ResourceName = "branches" | "locations" | "products" | "suppliers" | "product-categories";

const PAGE_SIZE = 20;
const SENTINEL_LIMIT = 21;
const choiceSchema = z.object({ id: z.string().min(1), name: z.string().optional(), sku: z.string().optional(), code: z.string().optional() }).passthrough();
function choicePage(value: unknown, maximum: number): { items: Resource[] } {
  const result = z.object({ items: z.array(choiceSchema).max(maximum) }).safeParse(value);
  if (!result.success) throw new Error("Invalid reference choices.");
  return result.data;
}
function accessDenied(error: unknown) { return error instanceof ApiError && (error.status === 401 || error.status === 403); }

function resourceLabel(resource: Resource) {
  const primary = resource.name ?? resource.sku ?? resource.code ?? resource.id;
  const secondary = resource.sku ?? resource.code;
  const base = secondary && secondary !== primary ? `${primary} (${secondary})` : String(primary);
  return resource.branch_name ? `${resource.branch_name} · ${base}${resource.kind ? ` (${resource.kind})` : ""}` : base;
}

export interface ReferenceSelectProps<T extends FieldValues> {
  resource: ResourceName;
  label: string;
  name: FieldPath<T>;
  register: UseFormRegister<T>;
  error?: string;
  exclude?: string;
  current?: Resource & { id: string };
  paginated?: boolean;
  search?: string;
  disabled?: boolean;
  validatePage?: (value: unknown, organizationId: string) => { items: Resource[] };
}

export function ReferenceSelect<T extends FieldValues>(props: ReferenceSelectProps<T>) {
  if (props.paginated) {
    return <PaginatedReferenceSelectReset {...props} />;
  }
  return <DefaultReferenceSelect {...props} />;
}

function DefaultReferenceSelect<T extends FieldValues>({
  resource,
  label,
  name,
  register,
  error,
  exclude,
  current,
  validatePage,
  disabled,
}: ReferenceSelectProps<T>) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const registration = register(name);
  const selectedValueRef = useRef(current?.id ?? "");
  const selectRef = useRef<HTMLSelectElement | null>(null);
  const query = useQuery({
    queryKey: [resource, organizationId],
    enabled: Boolean(organizationId),
    queryFn: ({ signal }) => apiRequest<unknown>(`/${resource}`, { organizationId, signal }),
    // Shared reference caches may already contain an unvalidated list response.
    select: (value) => validatePage ? validatePage(value, organizationId) : choicePage(value, 500),
  });
  const denied = accessDenied(query.error);
  const options = useMemo(() => denied ? [] : query.data?.items.filter((item) => item.id !== exclude) ?? [], [denied, query.data, exclude]);
  const currentMissing = !denied && current && !options.some((item) => item.id === current.id);
  const help = query.isPending ? "Loading choices…" : denied ? "Permission required" : query.isError ? "Choices could not be loaded. Retry the page." : undefined;
  useLayoutEffect(() => {
    const select = selectRef.current;
    if (select && selectedValueRef.current && Array.from(select.options).some((option) => option.value === selectedValueRef.current)) select.value = selectedValueRef.current;
  }, [options, currentMissing]);

  return (
    <><Field label={label} error={error ?? (query.isPending ? undefined : help)}>
      <Select
        className={fieldClass}
        disabled={disabled || query.isPending || query.isError || (!options.length && !current)}
        {...registration}
        ref={(element) => { registration.ref(element); selectRef.current = element; }}
        onChange={(event) => { if (!disabled) { selectedValueRef.current = event.target.value; void registration.onChange(event); } }}
      >
        <option value="">{options.length ? tr("Choose {p0}", { p0: tr(label.toLowerCase()) }) : tr("No {p0} available", { p0: tr(resource) })}</option>
        {currentMissing && <option value={current.id}>{resourceLabel(current)} {" "}<Text value="(saved)" /></option>}
        {options.map((item) => (
          <option key={String(item.id)} value={String(item.id)}>
            {resourceLabel(item)}
          </option>
        ))}
      </Select>
    </Field>
    {query.isPending && <p className="field-help" role="status"><Text value="Loading choices…" /></p>}
    {query.isError && <button type="button" className="button" onClick={() => void query.refetch()}><Text value="Retry loading" />{" "}{resource}</button>}
    </>
  );
}

function PaginatedReferenceSelectReset<T extends FieldValues>(props: ReferenceSelectProps<T>) {
  const { organizationId } = useOrganization();
  const prevOrgRef = useRef(organizationId);
  const registration = props.register(props.name);

  useEffect(() => {
    if (prevOrgRef.current && organizationId && prevOrgRef.current !== organizationId) {
      void registration.onChange({
        target: { name: props.name, value: "" },
        type: "change",
      });
    }
    prevOrgRef.current = organizationId;
  }, [organizationId, props.name, registration]);

  if (props.validatePage) {
    return <ValidatedReferenceSelect key={organizationId} {...props} organizationId={organizationId} registration={registration} validatePage={props.validatePage} />;
  }

  return (
    <PaginatedReferenceSelect
      key={organizationId}
      organizationId={organizationId}
      registration={registration}
      {...props}
    />
  );
}

interface PaginatedReferenceSelectProps<T extends FieldValues> extends ReferenceSelectProps<T> {
  organizationId: string;
  registration: UseFormRegisterReturn;
}

function PaginatedReferenceSelect<T extends FieldValues>({
  resource,
  label,
  error,
  exclude,
  current,
  organizationId,
  registration,
  search,
  disabled,
}: PaginatedReferenceSelectProps<T>) {
  const { t: tr } = useI18n();
  const selectedValueRef = useRef<string>(current?.id ?? "");
  const selectRef = useRef<HTMLSelectElement | null>(null);
  const [selectedChoice, setSelectedChoice] = useState<Resource & { id: string } | undefined>();
  const [quarantined, setQuarantined] = useState(false);

  const query = useInfiniteQuery({
    // InfiniteQuery owns fetching each page; the validated selector owns an
    // entire page envelope with a normal Query. Their query functions cannot
    // share an entry, even though both expose pages/pageParams to consumers.
    queryKey: [resource, organizationId, "paginated", { observer: "infinite" }, ...(search === undefined ? [] : [search])],
    enabled: Boolean(organizationId) && !quarantined,
    // A changed search starts at page zero, including when returning to a prior
    // term. Ordinary reference consumers retain their existing cache lifetime.
    gcTime: search === undefined ? undefined : 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) =>
      choicePage(await apiRequest<unknown>(
        `/${resource}?limit=${SENTINEL_LIMIT}&offset=${pageParam}${search ? `&search=${encodeURIComponent(search)}` : ""}`,
        { organizationId, signal }
      ), SENTINEL_LIMIT),
    getNextPageParam: (lastPage, allPages) => {
      if (Array.isArray(lastPage?.items) && lastPage.items.length > PAGE_SIZE) {
        return allPages.length * PAGE_SIZE;
      }
      return undefined;
    },
    select: (value) => ({ ...value, pages: value.pages.map((page) => choicePage(page, SENTINEL_LIMIT)) }),
  });

  const deniedResponse = accessDenied(query.error);
  const denied = deniedResponse || quarantined;
  useEffect(() => { if (deniedResponse) setQuarantined(true); }, [deniedResponse]);
  const retryChoices = async () => {
    const result = await query.refetch();
    if (result.isSuccess) setQuarantined(false);
  };
  const options = (denied ? [] : query.data?.pages.flatMap((page) =>
    page.items.slice(0, PAGE_SIZE)
  ) ?? []).filter((item) => item.id !== exclude);

  const seen = new Set<string>();
  const uniqueOptions = options.filter((item) => {
    if (!item.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  const savedChoice = selectedChoice ?? current;
  const currentMissing = Boolean(
    !denied && savedChoice && savedChoice.id !== exclude && !uniqueOptions.some((item) => item.id === savedChoice.id)
  );

  useLayoutEffect(() => {
    if (selectRef.current && selectedValueRef.current) {
      if (selectRef.current.value !== selectedValueRef.current) {
        const hasOption = Array.from(selectRef.current.options).some(
          (opt) => opt.value === selectedValueRef.current
        );
        if (hasOption) {
          selectRef.current.value = selectedValueRef.current;
        }
      }
    }
  }, [uniqueOptions, currentMissing]);

  const help = denied ? "Permission required" : query.isPending
    ? "Loading choices…"
    : query.isError && !query.data
      ? "Choices could not be loaded. Retry the page."
      : undefined;

  return (
    <div className="reference-select-group" style={{ display: "grid", gap: "0.5rem" }}>
      <Field label={label} error={error ?? help}>
        <Select
          className={fieldClass}
          disabled={disabled || denied || query.isPending || (query.isError && !query.data) || (!uniqueOptions.length && !currentMissing)}
          {...registration}
          ref={(el) => {
            registration.ref(el);
            selectRef.current = el;
          }}
          onChange={(event) => {
            if (disabled) return;
            selectedValueRef.current = event.target.value;
            const selected = uniqueOptions.find((item) => item.id === event.target.value) ?? (savedChoice?.id === event.target.value ? savedChoice : undefined);
            setSelectedChoice(selected?.id ? { ...selected, id: selected.id } : undefined);
            void registration.onChange(event);
          }}
        >
          <option value="">
            {uniqueOptions.length ? tr("Choose {p0}", { p0: tr(label.toLowerCase()) }) : tr("No {p0} available", { p0: tr(resource) })}
          </option>
          {currentMissing && savedChoice && (
            <option key={savedChoice.id} value={savedChoice.id}>
              {resourceLabel(savedChoice)} {" "}<Text value="(saved)" />{" "}</option>
          )}
          {uniqueOptions.map((item) => (
            <option key={String(item.id)} value={String(item.id)}>
              {resourceLabel(item)}
            </option>
          ))}
        </Select>
      </Field>

      {(denied || (query.isError && !query.data)) && (
        <button
          type="button"
          className="button"
          disabled={query.isFetching}
          onClick={() => void retryChoices()}
        >
          <Text value="Retry loading" />{" "}{resource}
        </button>
      )}

      {!denied && query.hasNextPage && (
        <div className="reference-select-actions" style={{ display: "grid", gap: "0.35rem" }}>
          <button
            type="button"
            className="button"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage
              ? tr("Loading more {p0}…", { p0: tr(resource) })
              : query.isFetchNextPageError
                ? tr("Retry loading more {p0}", { p0: tr(resource) })
                : tr("Load more {p0}", { p0: tr(resource) })}
          </button>
          {query.isFetchNextPageError && (
            <small className="form-error" role="alert">
              <Text value="Could not load additional" />{" "}{resource}<Text value=". Retry to continue." />{" "}</small>
          )}
        </div>
      )}
    </div>
  );
}
