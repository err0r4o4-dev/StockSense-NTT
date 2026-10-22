import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { FieldPath, FieldValues, UseFormRegister, UseFormRegisterReturn } from "react-hook-form";
import { apiRequest, list } from "../lib/api";
import { Field, fieldClass, useOrganization } from "../app";

type Resource = Record<string, unknown> & { id?: string; name?: string; sku?: string; code?: string };
type ResourceName = "branches" | "locations" | "products" | "suppliers" | "product-categories";

const PAGE_SIZE = 20;
const SENTINEL_LIMIT = 21;

function resourceLabel(resource: Resource) {
  const primary = resource.name ?? resource.sku ?? resource.code ?? resource.id;
  const secondary = resource.sku ?? resource.code;
  return secondary && secondary !== primary ? `${primary} (${secondary})` : String(primary);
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
}: ReferenceSelectProps<T>) {
  const { t: tr } = useI18n();
  const { organizationId } = useOrganization();
  const query = useQuery({
    queryKey: [resource, organizationId],
    enabled: Boolean(organizationId),
    queryFn: () => list<Resource>(`/${resource}`, organizationId),
  });
  const options = query.data?.items.filter((item) => item.id !== exclude) ?? [];
  const currentMissing = current && !options.some((item) => item.id === current.id);
  const help = query.isPending ? "Loading choices…" : query.isError ? "Choices could not be loaded. Retry the page." : undefined;

  return (
    <Field label={label} error={error ?? help}>
      <select
        className={fieldClass}
        disabled={query.isPending || query.isError || (!options.length && !current)}
        {...register(name)}
      >
        <option value="">{options.length ? tr("Choose {p0}", { p0: tr(label.toLowerCase()) }) : tr("No {p0} available", { p0: tr(resource) })}</option>
        {currentMissing && <option value={current.id}>{resourceLabel(current)} {" "}<Text value="(saved)" /></option>}
        {options.map((item) => (
          <option key={String(item.id)} value={String(item.id)}>
            {resourceLabel(item)}
          </option>
        ))}
      </select>
    </Field>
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
}: PaginatedReferenceSelectProps<T>) {
  const { t: tr } = useI18n();
  const selectedValueRef = useRef<string>(current?.id ?? "");
  const selectRef = useRef<HTMLSelectElement | null>(null);

  const query = useInfiniteQuery({
    queryKey: [resource, organizationId, "paginated"],
    enabled: Boolean(organizationId),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<{ items: Resource[] }>(
        `/${resource}?limit=${SENTINEL_LIMIT}&offset=${pageParam}`,
        { organizationId, signal }
      ),
    getNextPageParam: (lastPage, allPages) => {
      if (lastPage.items.length > PAGE_SIZE) {
        return allPages.length * PAGE_SIZE;
      }
      return undefined;
    },
  });

  const options = (query.data?.pages.flatMap((page) =>
    page.items.slice(0, PAGE_SIZE)
  ) ?? []).filter((item) => item.id !== exclude);

  const seen = new Set<string>();
  const uniqueOptions = options.filter((item) => {
    if (!item.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  const currentMissing = Boolean(
    current && !uniqueOptions.some((item) => item.id === current.id)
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

  const help = query.isPending
    ? "Loading choices…"
    : query.isError && !query.data
      ? "Choices could not be loaded. Retry the page."
      : undefined;

  return (
    <div className="reference-select-group" style={{ display: "grid", gap: "0.5rem" }}>
      <Field label={label} error={error ?? help}>
        <select
          className={fieldClass}
          disabled={query.isPending || (query.isError && !query.data) || (!uniqueOptions.length && !current)}
          {...registration}
          ref={(el) => {
            registration.ref(el);
            selectRef.current = el;
          }}
          onChange={(event) => {
            selectedValueRef.current = event.target.value;
            void registration.onChange(event);
          }}
        >
          <option value="">
            {uniqueOptions.length ? tr("Choose {p0}", { p0: tr(label.toLowerCase()) }) : tr("No {p0} available", { p0: tr(resource) })}
          </option>
          {currentMissing && current && (
            <option key={current.id} value={current.id}>
              {resourceLabel(current)} {" "}<Text value="(saved)" />{" "}</option>
          )}
          {uniqueOptions.map((item) => (
            <option key={String(item.id)} value={String(item.id)}>
              {resourceLabel(item)}
            </option>
          ))}
        </select>
      </Field>

      {query.isError && !query.data && (
        <button
          type="button"
          className="button"
          onClick={() => void query.refetch()}
        >
          <Text value="Retry loading" />{" "}{resource}
        </button>
      )}

      {query.hasNextPage && (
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
