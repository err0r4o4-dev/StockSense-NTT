import { ProductIdentity } from "./products/product-identity";
import { Select } from "../ui/select";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Field, useOrganization } from "../app";
import { apiRequest } from "../lib/api";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { formatQuantity } from "../i18n/core";
import { WorkflowSubmit } from "./workflow-submit";
import { WorkflowCancel } from "./workflow-cancel";
import { CollectionState, Pagination } from "./approvals/shared";
import { StatusBadge } from "../ui/status-badge";
import { DocumentProgress } from "../ui/document-progress";
import { CopyValue, DetailFields, RecordDetails } from "../ui/table-content";

const statuses = ["draft", "pending_approval", "approved", "rejected", "reserved", "in_transit", "partially_received", "completed", "cancelled"] as const;
const document = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), status: z.enum(statuses), source_name: z.string(), destination_name: z.string(), items: z.array(z.object({ product_id: z.string().uuid(), quantity_milli: z.number().int().safe().positive() })).max(100) });
const page = z.object({ items: z.array(document).max(20), next_offset: z.number().int().min(0).max(100020).nullable() });

export function TransferList() {
  const { organizationId } = useOrganization();
  const { t, locale } = useI18n();
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState("");
  const [selectedID, setSelectedID] = useState("");
  const query = useQuery({ queryKey: ["transfers", organizationId, "list", status, offset], enabled: Boolean(organizationId), retry: false,
    queryFn: async ({ signal }) => {
      const result = page.parse(await apiRequest<unknown>(`/transfers?limit=20&offset=${offset}${status ? `&status=${status}` : ""}`, { organizationId, signal }));
      if (result.items.some((item) => item.organization_id !== organizationId || (status && item.status !== status)) || new Set(result.items.map((item) => item.id)).size !== result.items.length
        || (result.next_offset !== null && (result.next_offset !== offset + 20 || result.items.length !== 20))) throw new Error("Invalid transfer page.");
      return result;
    },
  });
  const selected = query.isSuccess && query.fetchStatus === "idle" ? query.data.items.find((item) => item.id === selectedID) : undefined;
  if (!organizationId) return <p role="status"><Text value="Choose an organization" /></p>;
  return <section className="panel">
    <Field label="Status"><Select className="input" value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0); setSelectedID(""); }}><option value="">{t("All")}</option>{statuses.map((value) => <option key={value} value={value}>{t(value)}</option>)}</Select></Field>
    {query.isFetching ? <p role="status"><Text value="Loading operational data…" /></p> : <CollectionState query={query} empty="No transfers">{(items) => <ul className="approval-order-list">{items.map((item) => { const source = item.source_name.trim() || t("Branch context unavailable"); const destination = item.destination_name.trim() || t("Branch context unavailable"); return <li key={item.id}><div><strong>{source} → {destination}</strong><p><StatusBadge value={item.status} /></p></div><button className="secondary-button" aria-label={`${t("Open document")}: ${source} → ${destination}`} onClick={() => setSelectedID(item.id)}>{t("Open document")}</button></li>; })}</ul>}</CollectionState>}
    {query.isSuccess && <Pagination label={t("Transfer list")} offset={offset} next={query.data.next_offset} busy={query.isFetching} onChange={(value) => { setOffset(value); setSelectedID(""); }} />}
    {selected && <section className="document-detail"><h2>{selected.source_name.trim() || t("Branch context unavailable")} → {selected.destination_name.trim() || t("Branch context unavailable")}</h2><DocumentProgress kind="transfer" status={selected.status} /><RecordDetails title="Transfer technical details"><DetailFields fields={[["Transfer ID", <CopyValue value={selected.id} label="Transfer ID" />]]} /></RecordDetails><ul>{selected.items.map((item) => <li key={item.product_id}><ProductIdentity id={item.product_id} /> · {formatQuantity(item.quantity_milli, locale)} {t("product units")}</li>)}</ul>
      {selected.status === "draft" && <WorkflowSubmit key={`submit:${selected.id}`} noun="transfers" documentId={selected.id} />}
      {["draft", "pending_approval", "approved"].includes(selected.status) && <WorkflowCancel key={`cancel:${selected.id}`} noun="transfers" documentId={selected.id} />}
    </section>}
  </section>;
}
