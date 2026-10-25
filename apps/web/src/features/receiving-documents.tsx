import { ProductIdentity } from "./products/product-identity";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest } from "../lib/api";
import { formatNumber, formatQuantity } from "../i18n/core";
import { useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { InfoDetails } from "../ui/info-details";
import { CopyValue, DetailFields, RecordDetails } from "../ui/table-content";

const quantity = z.number().int().safe().min(0).max(1_000_000_000_000);
const line = z.object({ product_id: z.string().uuid(), quantity_milli: quantity, received_milli: quantity });
const document = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), status: z.string(), supplier_name: z.string().optional(), location_name: z.string().optional(), source_name: z.string().optional(), destination_name: z.string().optional(), items: z.array(line).min(1).max(100) });
const page = z.object({ items: z.array(document).max(20), next_offset: z.number().int().min(0).max(100020).nullable() });

export function useReceivingDocuments(organizationId: string, noun: "purchase-orders" | "transfers", status: string, offset: number, enabled: boolean) {
  return useQuery({
    queryKey: [noun, organizationId, "receiving", status, offset], enabled: enabled && Boolean(organizationId), retry: false,
    queryFn: async ({ signal }) => {
      const parsed = page.parse(await apiRequest<unknown>(`/${noun}?status=${status}&limit=20&offset=${offset}`, { organizationId, signal }));
      if (parsed.items.some((item) => item.organization_id !== organizationId || item.status !== status || new Set(item.items.map((row) => row.product_id)).size !== item.items.length)
        || new Set(parsed.items.map((item) => item.id)).size !== parsed.items.length
        || (parsed.next_offset !== null && (parsed.items.length !== 20 || parsed.next_offset !== offset + 20))) throw new Error("Invalid receiving document page.");
      return parsed;
    },
  });
}

export function SavedDocumentQuantities({ items }: { items: z.infer<typeof line>[] }) {
  const { locale, t } = useI18n();
  return <div className="table-wrap"><table aria-label={t("Saved document quantities")}><thead><tr><th><Text value="Product" /></th><th>{t("Ordered")}</th><th>{t("Accepted")}</th><th><Text value="Details" /></th></tr></thead><tbody>{items.map((item) => <tr key={item.product_id}><td><ProductIdentity id={item.product_id} /></td><td className="numeric-cell">{formatQuantity(item.quantity_milli, locale)} {t("product units")}</td><td className="numeric-cell">{formatQuantity(item.received_milli, locale)} {t("product units")}</td><td><RecordDetails title="Document line details"><DetailFields fields={[["Product ID", <CopyValue value={item.product_id} label="Product ID" />], ["Ordered (raw thousandths)", formatNumber(item.quantity_milli, locale)], ["Accepted (raw thousandths)", formatNumber(item.received_milli, locale)]]} /></RecordDetails></td></tr>)}</tbody></table><p className="field-help"><Text value="Use saved quantities as a receipt reference." /></p><InfoDetails summary="About receipt quantities"><p><Text value="Remaining quantities, including rejected goods, are checked when saving." /></p></InfoDetails></div>;
}
