import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { DataState, Field, fieldClass, useOrganization } from "../app";
import { ApiError, apiRequest, list } from "../lib/api";
import { ReferenceSelect } from "./reference-selects";

type CountItem = {
  product_name?: string;
  sku?: string;
  expected_on_hand_milli: number;
  variance_milli: number;
};

type Count = {
  id: string;
  status: string;
  location_name: string;
  items: CountItem[];
};

const schema = z.object({
  location_id: z.string().uuid("Choose a saved location."),
  reason: z.string().min(3),
  items: z.array(z.object({
    product_id: z.string().uuid("Choose a saved product."),
    counted_milli: z.coerce.number().int().nonnegative(),
  })).min(1),
});

export function InventoryCounts() {
  const { organizationId } = useOrganization();
  return <CountWorkspace key={organizationId} organizationId={organizationId} />;
}

function CountWorkspace({ organizationId }: { organizationId: string }) {
  const client = useQueryClient();
  const organizations = useQuery({
    queryKey: ["organizations"],
    queryFn: () => list<{ id: string; role?: string }>("/organizations", ""),
  });
  const role = organizations.data?.items.find((organization) => organization.id === organizationId)?.role;
  const canManage = organizations.isSuccess && Boolean(role && ["organization_admin", "branch_manager", "inventory_operator"].includes(role));
  const counts = useQuery({
    queryKey: ["inventory-counts", organizationId],
    enabled: Boolean(organizationId),
    queryFn: () => list<Count>("/inventory/counts", organizationId),
  });
  const form = useForm({ resolver: zodResolver(schema) });
  const refreshPermissions = (error: Error) => {
    if (error instanceof ApiError && error.status === 403) {
      void client.invalidateQueries({ queryKey: ["organizations"] });
      void client.invalidateQueries({ queryKey: ["inventory-counts", organizationId] });
    }
  };
  const create = useMutation({
    mutationFn: (values: z.infer<typeof schema>) => apiRequest("/inventory/counts", { method: "POST", body: values, organizationId }),
    onSuccess: () => {
      form.reset();
      void client.invalidateQueries({ queryKey: ["inventory-counts", organizationId] });
    },
    onError: refreshPermissions,
  });
  const action = useMutation({
    mutationFn: ({ id, operation }: { id: string; operation: "apply" | "cancel" }) => apiRequest(`/inventory/counts/${id}/${operation}`, { method: "POST", body: {}, organizationId }),
    onSuccess: () => client.invalidateQueries(),
    onError: refreshPermissions,
  });

  return <section className="panel" aria-label="Stock count reconciliation">
    <div className="panel-heading">
      <h2>Stock count &amp; reconciliation</h2>
      <p>A count records the observed snapshot. Applying it is never additive and succeeds only while the server confirms balances are unchanged.</p>
    </div>
    {organizations.isPending && <p role="status">Checking stock permissions…</p>}
    {organizations.isError && <div role="alert"><p>Unable to verify stock permissions.</p><button onClick={() => void organizations.refetch()}>Retry permissions</button></div>}
    {organizations.isSuccess && !canManage && <p>Stock permission is required to create, apply or cancel counts. Existing counts are read-only.</p>}
    {canManage && <form className="form-panel" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
      <ReferenceSelect resource="locations" label="Count location" name="location_id" register={form.register} error={form.formState.errors.location_id?.message as string} />
      <ReferenceSelect resource="products" label="Counted product" name="items.0.product_id" register={form.register} error={form.formState.errors.items?.[0]?.product_id?.message as string} />
      <Field label="Counted quantity (thousandths)" error={form.formState.errors.items?.[0]?.counted_milli?.message as string}><input className={fieldClass} type="number" min="0" {...form.register("items.0.counted_milli")} /></Field>
      <Field label="Reconciliation reason" error={form.formState.errors.reason?.message as string}><input className={fieldClass} {...form.register("reason")} /></Field>
      <button className="button" disabled={create.isPending}>{create.isPending ? "Saving count…" : "Save count draft"}</button>
    </form>}
    {create.isError && <p className="form-error" role="alert">{create.error.message}</p>}
    <div className="count-list">
      <DataState query={counts} empty="No stock counts">{() => counts.data?.items.map((count) => <article className="count-row" key={count.id}>
        <div><strong>{count.location_name}</strong><span>{count.items[0]?.product_name ?? count.items[0]?.sku ?? "Counted item"}: expected {count.items[0]?.expected_on_hand_milli ?? "—"}, variance {count.items[0]?.variance_milli ?? "—"}</span><span>{count.status}</span></div>
        {canManage && count.status === "draft" && <div className="count-actions">
          <button disabled={action.isPending} onClick={() => action.mutate({ id: count.id, operation: "apply" })}>Apply snapshot</button>
          <button disabled={action.isPending} onClick={() => action.mutate({ id: count.id, operation: "cancel" })}>Cancel draft</button>
        </div>}
      </article>)}</DataState>
    </div>
    {action.isError && <p className="form-error" role="alert">{action.error.message}</p>}
  </section>;
}
