import navigation from "./navigation.th.json";
import workflowActions from "./workflow-actions.th.json";
import common from "./common.th.json";
import operations from "./operations.th.json";
import workflows from "./workflows.th.json";
import operationalUI from "./operational-ui.th.json";
import realtime from "./realtime.th.json";
import workspace from "./workspace.th.json";
import dashboard from "./dashboard.th.json";
import stockHealth from "./stock-health.th.json";
import remediation from "./remediation.th.json";

export const thai = { ...workflows, ...operations, ...common, ...workflowActions, ...navigation, ...operationalUI, ...realtime, ...workspace, ...dashboard, ...remediation, ...stockHealth };
export type TranslationKey = keyof typeof thai;
export type Locale = "en" | "th";
export type Params = Record<string, string | number | undefined>;

export function detectLocale(saved: string | null, languages: readonly string[]): Locale {
  if (saved === "th" || saved === "en") return saved;
  for (const language of languages) {
    const base = language.toLowerCase().split("-")[0];
    if (base === "th" || base === "en") return base;
  }
  return "en";
}

export function createTranslator(locale: Locale) {
  return (key: string, params: Params = {}) => {
    const message = locale === "th" && Object.hasOwn(thai, key) ? thai[key as TranslationKey] : key;
    return message.replace(/\{(\w+)\}/g, (match, name: string) => Object.hasOwn(params, name) ? String(params[name]) : match);
  };
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "th" ? "th-TH" : "en-US", { maximumFractionDigits: 20 }).format(value);
}

/** Exact presentation conversion only; stock availability is always supplied by Go. */
export function formatQuantity(milli: number, locale: Locale): string {
  if (!Number.isSafeInteger(milli)) throw new RangeError("Quantity must be a safe integer.");
  const value = BigInt(Math.abs(milli));
  const formatter = new Intl.NumberFormat(locale === "th" ? "th-TH" : "en-US");
  const fraction = String(value % 1000n).padStart(3, "0").replace(/0+$/, "");
  const decimal = formatter.formatToParts(1.1).find((part) => part.type === "decimal")?.value ?? ".";
  return `${milli < 0 ? "-" : ""}${formatter.format(value / 1000n)}${fraction ? decimal + fraction : ""}`;
}

export function formatMoney(minor: number, currency: string, locale: Locale): string {
  if (!Number.isSafeInteger(minor)) throw new RangeError("Money must be a safe integer.");
  const formatter = new Intl.NumberFormat(locale === "th" ? "th-TH" : "en-US", { style: "currency", currency });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  const magnitude = BigInt(Math.abs(minor)), scale = 10n ** BigInt(digits);
  const whole = magnitude / scale;
  const fraction = (magnitude % scale).toString().padStart(digits, "0");
  const parts = formatter.formatToParts(minor < 0 ? -whole : whole);
  if (minor < 0 && whole === 0n && !parts.some((part) => part.type === "minusSign")) parts.unshift({ type: "minusSign", value: "-" });
  return parts.map((part) => part.type === "fraction" ? fraction : part.value).join("");
}

export function formatDate(value: string, locale: Locale): string {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime()) || (dateOnly && date.toISOString().slice(0, 10) !== value)) return value;
  return new Intl.DateTimeFormat(locale === "th" ? "th-TH-u-ca-gregory" : "en-US", {
    year: "numeric", month: "short", day: "numeric",
    ...(dateOnly ? { timeZone: "UTC" } : { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short" }),
  }).format(date);
}

const templateMatchers = Object.entries(thai).filter(([key, value]) => key.includes("{p") && key !== value && /[A-Za-z]{2}/.test(key.replace(/\{p\d+\}/g, ""))).map(([key]) => {
  const names: string[] = [];
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{(p\d+)\\\}/g, (_match, name: string) => { names.push(name); return "(.+?)"; });
  return { key, names, pattern: new RegExp(`^${escaped}$`) };
});

/** Translate known application diagnostics, including errors retained before a locale switch. */
export function localizeMessage(value: string, locale: Locale): string {
  const translate = createTranslator(locale);
  if (locale === "en" || Object.hasOwn(thai, value)) return translate(value);
  for (const { key, names, pattern } of templateMatchers) {
    const match = pattern.exec(value);
    if (match) return translate(key, Object.fromEntries(names.map((name, index) => [name, match[index + 1]])));
  }
  const min = /^String must contain at least (\d+) character\(s\)$/.exec(value);
  if (min) return `กรอกอย่างน้อย ${min[1]} ตัวอักษร`;
  const max = /^String must contain at most (\d+) character\(s\)$/.exec(value);
  if (max) return `กรอกไม่เกิน ${max[1]} ตัวอักษร`;
  if (value === "Required") return "กรุณากรอกข้อมูล";
  if (value === "Invalid uuid") return "กรอกรหัส UUID ที่ถูกต้อง";
  return value;
}
