import { useI18n } from "../i18n/provider";
import { formatNumber, formatDate, formatQuantity, type Locale } from "../i18n/core";
import { StatusBadge } from "./status-badge";
import { CopyValue, DetailFields, RecordDetails, ShortReference, TableDate } from "./table-content";

type Item = Record<string, unknown> & { id?: string };
const reference = (key: string, value: unknown) => typeof value === "string" && (/(?:^id$|_id$)/.test(key) || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value));

export function RecordTable({ items, columns, label = "Data records", detailColumns = columns }: { items: Item[]; columns: Array<[string, string]>; detailColumns?: Array<[string, string]>; label?: string }) {
  const { t, locale } = useI18n();
  return <div className="table-wrap" role="region" tabIndex={0} aria-label={t(label)}><table><caption className="sr-only">{t(label)}</caption>
    <thead><tr>{columns.map(([key, title]) => <th scope="col" key={key} className={items.some((item) => typeof item[key] === "number") ? "numeric-cell" : undefined}>{t(title)}</th>)}<th scope="col">{t("Details")}</th></tr></thead>
    <tbody>{items.map((item, index) => <tr key={String(item.id ?? index)}>{columns.map(([key]) => <td key={key} className={typeof item[key] === "number" ? "numeric-cell" : undefined}>{reference(key, item[key]) ? <ShortReference value={String(item[key])} /> : typeof item[key] === "object" && item[key] !== null ? <span>{t("View in details")}</span> : typeof item[key] === "string" && /(?:_at|_date)$/.test(key) ? <TableDate value={String(item[key])} /> : <span className={typeof item[key] === "string" ? "table-summary" : undefined}><RecordValue value={item[key]} locale={locale} name={key} /></span>}</td>)}
      <td><RecordDetails><DetailFields fields={[...(item.id ? [["Record ID", <CopyValue value={item.id} label="Record ID" />] as [string, React.ReactNode]] : []), ...detailColumns.filter(([key]) => key !== "id").map(([key, title]): [string, React.ReactNode] => [title, reference(key, item[key]) ? <CopyValue value={String(item[key])} label={title} /> : <RecordValue value={item[key]} locale={locale} name={key} />])]} /></RecordDetails></td>
    </tr>)}</tbody>
  </table></div>;
}

function RecordValue({ value, locale, name }: { value: unknown; locale: Locale; name: string }) {
  const { t } = useI18n();
  if (value === null || value === undefined || value === "") return <>—</>;
  if (typeof value === "number") return <>{Number.isSafeInteger(value) && name.endsWith("_milli") ? formatQuantity(value, locale) : formatNumber(value, locale)}</>;
  if (typeof value === "boolean") return <>{t(value ? "Yes" : "No")}</>;
  if (typeof value === "object") return <DetailFields fields={Object.entries(value).map(([key, nested]) => [key.replaceAll("_", " "), <RecordValue value={nested} locale={locale} name={key} />])} />;
  if (typeof value === "string" && /(?:_at|_date)$/.test(name)) return <time dateTime={value}>{formatDate(value, locale)}</time>;
  if (typeof value === "string" && ["status", "severity"].includes(name)) return <StatusBadge value={value} />;
  return <>{["kind", "role"].includes(name) ? t(String(value)) : String(value)}</>;
}
