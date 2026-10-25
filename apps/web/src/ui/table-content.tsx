import { useState, type ReactNode } from "react";
import { Copy, Check } from "lucide-react";
import { useI18n } from "../i18n/provider";
import { formatDate } from "../i18n/core";
import { ActionDialog } from "./action-dialog";
import "./data-tables.css";

export function TableIdentity({ primary, secondary }: { primary: ReactNode; secondary?: ReactNode }) {
  return <span className="table-identity"><strong className="table-primary">{primary}</strong>{secondary && <span className="table-secondary">{secondary}</span>}</span>;
}

export function ShortReference({ value }: { value: string | null | undefined }) {
  return <span className="table-reference">{value ? value.length > 24 ? `${value.slice(0, 8)}…${value.slice(-8)}` : value : "—"}</span>;
}

export function CopyValue({ value, label }: { value: string | null | undefined; label: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  if (!value) return <>—</>;
  return <span className="copy-value"><span className="full-reference">{value}</span><button type="button" className="icon-button" aria-label={t("Copy {p0}", { p0: t(label) })} onClick={async () => {
    try { await navigator.clipboard.writeText(value); setState("copied"); }
    catch { setState("failed"); }
  }}>{state === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}</button>{state !== "idle" && <span className="copy-feedback" role="status">{t(state === "copied" ? "Copied" : "Copy unavailable. Select the value to copy it.")}</span>}</span>;
}

export function TableDate({ value }: { value: string | null | undefined }) {
  const { locale } = useI18n();
  if (!value) return <>—</>;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return <span>{value}</span>;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const language = locale === "th" ? "th-TH-u-ca-gregory" : "en-US";
  const day = new Intl.DateTimeFormat(language, { year: "numeric", month: "short", day: "numeric", ...(dateOnly ? { timeZone: "UTC" } : {}) }).format(date);
  const parts = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "short" }).formatToParts(date);
  const time = ["hour", "minute", "second"].map((type) => parts.find((part) => part.type === type)?.value).join(":");
  const zone = parts.find((part) => part.type === "timeZoneName")?.value;
  return <time className="table-date" dateTime={value} title={formatDate(value, locale)} aria-label={formatDate(value, locale)}><span>{day}</span>{!dateOnly && <span className="table-secondary">{time} <span className="table-zone">{zone}</span></span>}</time>;
}

export function DetailFields({ fields }: { fields: Array<[string, ReactNode]> }) {
  const { t } = useI18n();
  return <dl className="data-detail-fields">{fields.map(([label, value], index) => <div key={`${label}:${index}`}><dt>{t(label)}</dt><dd>{value ?? "—"}</dd></div>)}</dl>;
}

/** Read-only, local presentation. Never fetches or submits a business request. */
export function RecordDetails({ children, title = "Record details" }: { children: ReactNode; title?: string }) {
  const [open, setOpen] = useState(false);
  return <span className="record-details-control"><ActionDialog title={title} triggerLabel="View details" triggerIcon={false} closeLabel="Close" size="large" open={open} onOpenChange={setOpen}>{open && children}</ActionDialog></span>;
}
