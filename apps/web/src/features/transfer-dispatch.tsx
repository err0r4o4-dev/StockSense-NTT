import { Truck } from "lucide-react";
import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "../ui/action-dialog";
import { Select } from "../ui/select";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { InfoDetails } from "../ui/info-details";
import { useEffect, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../app";
import { ApiError, apiRequest, list } from "../lib/api";
import { stockAccess } from "./inventory-access";
import { PaginationBar } from "../ui/operational-primitives";
import { LiveRefresh } from "./realtime/live-data";

const transferSchema = z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), source_location_id: z.string().uuid(), destination_location_id: z.string().uuid(),
  source_name: z.string().min(1), destination_name: z.string().min(1), status: z.literal("approved"), created_at: z.string().datetime({ offset: true }),
}).refine((item) => item.source_location_id !== item.destination_location_id);
const pageSchema = z.object({ items: z.array(transferSchema).max(20), next_offset: z.number().int().safe().min(0).max(100_020).nullable() });
const resultSchema = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), status: z.literal("in_transit"), created_at: z.string().datetime({ offset: true }) });
type Attempt = { id: string; key: string; uncertain?: boolean };

export function TransferDispatch() {
  const { organizationId } = useOrganization();
  return <ActionDialog placement="page" icon={Truck} variant="primary" key={organizationId} title={"Dispatch transfer"} triggerLabel={"Dispatch transfer"} size="large"><DispatchAccess organizationId={organizationId} /></ActionDialog>;
}

function DispatchAccess({ organizationId }: { organizationId: string }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const denialKey = ["dispatch-access-denied", organizationId];
  const denial = useQuery({ queryKey: denialKey, queryFn: () => false, initialData: false, enabled: false, gcTime: Infinity });
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", ""), retry: false });
  const canSubmit = () => {
    const current = client.getQueryState(["organizations"]);
    return Boolean(organizationId && !client.getQueryData(denialKey) && current?.status === "success" && current.fetchStatus === "idle" && stockAccess(current.data, organizationId));
  };
  const canManage = Boolean(organizationId && !denial.data && organizations.isSuccess && organizations.fetchStatus === "idle" && stockAccess(organizations.data, organizationId));
  if (canManage) return <DispatchForm organizationId={organizationId} canSubmit={canSubmit} onDenied={() => { client.setQueryData(denialKey, true); void client.invalidateQueries({ queryKey: ["organizations"] }); }} />;
  return <section className="panel" aria-label={tr("Transfer dispatch access")}><h2><Text value="Dispatch approved transfer" /></h2>
    <p role={organizations.fetchStatus !== "idle" ? "status" : undefined}>{organizations.fetchStatus !== "idle" ? tr("Checking current dispatch access…") : tr("Current stock permission is required to dispatch or retry transfers.")}</p>
    {denial.data && <p className="form-error" role="alert"><Text value="The server denied dispatch. Refresh your access and check the source branch before retrying." /></p>}
    <button className="secondary-button" disabled={organizations.fetchStatus !== "idle"} onClick={() => { client.setQueryData(denialKey, false); void client.invalidateQueries({ queryKey: ["organizations"] }); }}><Text value="Refresh dispatch access" /></button>
  </section>;
}

function DispatchForm({ organizationId, canSubmit, onDenied }: { organizationId: string; canSubmit: () => boolean; onDenied: () => void }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const attemptKey = ["dispatch-attempt", organizationId];
  const mutationKey = ["dispatch-transfer", organizationId];
  const [attempt, setAttempt] = useState<Attempt | null>(() => {
    const recovered = client.getQueryData<Attempt>(attemptKey);
    return recovered ? { ...recovered, uncertain: true } : null;
  });
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState("");
  const queryKey = ["dispatch-transfers", organizationId, offset];
  const query = useQuery({
    queryKey, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const parsed = pageSchema.safeParse(await apiRequest<unknown>(`/transfers?status=approved&limit=20&offset=${offset}`, { organizationId, signal }));
      if (!parsed.success || parsed.data.items.some((item) => item.organization_id !== organizationId)
          || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length
          || (parsed.data.next_offset !== null && (parsed.data.next_offset !== offset + 20 || parsed.data.items.length !== 20))) throw new Error("Invalid approved transfer page.");
      return parsed.data;
    },
  });
  const pendingWrites = useIsMutating({ mutationKey, exact: true });
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => client.getQueryCache().subscribe((event) => {
    if (event.type === "removed" && event.query.queryKey[0] === "dispatch-attempt" && event.query.queryKey[1] === organizationId) {
      const settled = event.query.state.data as Attempt | undefined;
      setAttempt((current) => current?.key === settled?.key ? null : current);
    }
  }), [client, organizationId]);
  const clearAttempt = (current: Attempt) => {
    if (client.getQueryData<Attempt>(attemptKey)?.key === current.key) client.removeQueries({ queryKey: attemptKey, exact: true });
    if (mounted.current) setAttempt(null);
  };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (current: Attempt) => {
      if (!canSubmit()) throw new Error("Current stock permission is required.");
      const parsed = resultSchema.safeParse(await apiRequest<unknown>(`/transfers/${current.id}/dispatch`, { method: "POST", body: {}, organizationId, idempotencyKey: current.key }));
      if (!parsed.success || parsed.data.organization_id !== organizationId || parsed.data.id !== current.id) throw new Error("Unconfirmed dispatch response.");
      return parsed.data;
    },
    onSuccess: (_result, current) => {
      inFlight.current = false;
      if (mounted.current) { clearAttempt(current); setSelected(""); }
      else if (client.getQueryData<Attempt>(attemptKey)?.key === current.key) client.setQueryData(attemptKey, { ...current, uncertain: true });
      for (const prefix of ["dispatch-transfers", "transfers", "inventory", "movements", "dashboard"]) void client.invalidateQueries({ queryKey: [prefix, organizationId] });
    },
    onError: (error, current) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onDenied();
      const cached = client.getQueryData<Attempt>(attemptKey);
      const priorUncertainty = current.uncertain || (cached?.key === current.key && cached.uncertain);
      const rejected = !priorUncertainty && error instanceof ApiError && ((error.status === 422 && error.code === "validation_error") || (error.status === 409 && error.code === "conflict"));
      if (rejected) clearAttempt(current);
      else {
        const retained = { ...current, uncertain: true };
        if (cached?.key === current.key) client.setQueryData(attemptKey, retained);
        if (mounted.current) setAttempt(retained);
      }
    },
  });
  const send = (current: Attempt) => {
    if (inFlight.current || !mounted.current || !canSubmit() || client.isMutating({ mutationKey, exact: true }) > 0) return;
    const cached = client.getQueryData<Attempt>(attemptKey);
    const pending = cached?.key === current.key ? { ...current, uncertain: current.uncertain || cached.uncertain } : current;
    inFlight.current = true;
    setAttempt(pending);
    client.setQueryDefaults(["dispatch-attempt"], { gcTime: Infinity });
    client.setQueryData(attemptKey, pending);
    mutation.mutate(pending);
  };
  const newDispatch = () => {
    if (attempt) return;
    const current = client.getQueryState(queryKey);
    const parsed = pageSchema.safeParse(current?.data);
    if (current?.status !== "success" || current.fetchStatus !== "idle" || !parsed.success
        || !parsed.data.items.some((item) => item.id === selected && item.organization_id === organizationId)) return;
    send({ id: selected, key: crypto.randomUUID() });
  };
  const working = mutation.isPending || pendingWrites > 0;
  const uncertain = Boolean(attempt) && !working;
  const loading = query.isPending || query.fetchStatus !== "idle";
  const ready = !loading && query.isSuccess;
  const changePage = (next: number) => { setSelected(""); setOffset(next); };
  const refresh = () => { changePage(0); void client.invalidateQueries({ queryKey: ["dispatch-transfers", organizationId, 0], exact: true, refetchType: "all" }); };
  const dialog = useActionDialog();
  useDialogForm({ dirty: Boolean(selected), busy: working, uncertain, onDiscard: () => setSelected(""), success: mutation.isSuccess, successMessage: "Dispatch accepted by the server. Saved transfers, inventory and movements are refreshing." });
  return <form id={dialog.formId} className="panel form-panel" noValidate onSubmit={(event) => { event.preventDefault(); newDispatch(); }}>
    <p className="field-help"><Text value="Dispatch an approved transfer." /></p>
    <InfoDetails summary="About dispatch"><ul><li><Text value="Approval, branch access and reserved stock are checked before dispatch." /></li><li><Text value="Goods in transit are not available for sale." /></li></ul></InfoDetails>
    <LiveRefresh className="secondary-button" type="button" disabled={loading || Boolean(attempt) || working} onClick={refresh}><Text value="Refresh approved transfers" /></LiveRefresh>
    {loading ? <p role="status"><Text value="Loading approved transfers…" /></p> : query.isError ? <div className="form-error" role="alert"><p>{query.error instanceof ApiError && query.error.status === 403 ? tr("Approved transfers are not permitted for your current membership.") : tr("Unable to load approved transfers. Retry or contact your administrator.")}</p><button className="secondary-button" type="button" onClick={() => void query.refetch()}><Text value="Retry approved transfers" /></button></div> : !query.data?.items.length && <p><Text value="No approved transfers on this page." /></p>}
    {(ready || attempt) && <Field label={tr("Approved transfer")}><Select className={fieldClass} value={attempt?.id ?? selected} disabled={!ready || Boolean(attempt) || working} onChange={(event) => setSelected(event.target.value)}>
      <option value=""><Text value="Choose an approved transfer" /></option>
      {attempt && <option value={attempt.id}>{attempt.id} {" "}<Text value="· Saved dispatch attempt" /></option>}
      {!attempt && ready && query.data?.items.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.source_name} → {item.destination_name}</option>)}
    </Select></Field>}
    {attempt && <p className="dispatch-target"><Text value="Saved dispatch transfer ID:" />{" "}{attempt.id}</p>}
    {ready && <PaginationBar label={tr("Approved transfer pages")} page={Math.floor(offset / 20) + 1} previousDisabled={offset === 0 || Boolean(attempt) || working} nextDisabled={query.data?.next_offset == null || offset >= 100_000 || Boolean(attempt) || working} onPrevious={() => changePage(Math.max(0, offset - 20))} onNext={() => { if (query.data?.next_offset != null) changePage(Math.min(100_000, query.data.next_offset)); }} previousLabel={<Text value="Newer approved transfers" />} nextLabel={<Text value="Older approved transfers" />} pageLabel={<Text value="Page" />} />}
    {offset >= 100_000 && <p><Text value="The server offset limit is reached. This view cannot browse further approved transfers." /></p>}
    {working && <p role="status"><Text value="Dispatching the saved transfer. Do not submit a replacement while its outcome is unknown." /></p>}
    {(mutation.isError || uncertain) && <p className="form-error" role="alert">{uncertain ? tr("The dispatch outcome is unconfirmed. Retry the same dispatch to reconcile it; do not submit a replacement. Recovery details remain in this session only; after reload inspect saved transfers and movements before submitting again.") : tr("The server rejected dispatch. Refresh approved transfers and check current approval and stock before trying again.")}</p>}
    {uncertain ? <DialogSubmit className="button" type="button" onClick={() => attempt && send(attempt)}><Text value="Retry same dispatch" /></DialogSubmit> : ready && <DialogSubmit className="button" disabled={working || !selected || !query.data?.items.some((item) => item.id === selected)}>{working ? tr("Dispatching…") : tr("Dispatch transfer")}</DialogSubmit>}
    {mutation.isSuccess && <p role="status"><Text value="Dispatch accepted by the server. Saved transfers, inventory and movements are refreshing." /></p>}
  </form>;
}
