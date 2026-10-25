import { useI18n } from "../../i18n/provider";
import { formatDate, formatQuantity } from "../../i18n/core";
import { useId } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SalesObservation } from "./sales-trend";

export default function SalesTrendChart({ series }: { series: SalesObservation[] }) {
  const { locale, t } = useI18n();
  const fillId = useId().replaceAll(":", "");
  const shortDate = (value: unknown) => {
    const date = new Date(`${String(value)}T00:00:00Z`);
    return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(locale === "th" ? "th-TH-u-ca-gregory" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" }).format(date) : String(value);
  };
  return <div className="dashboard-sales-chart" role="img" aria-label={t("Sales trend chart")}><ResponsiveContainer width="100%" height="100%" minWidth={0}><ComposedChart data={series} margin={{ top: 16, right: 12, bottom: 0, left: -12 }}>
    <defs><linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8ad4be" stopOpacity={0.45} /><stop offset="100%" stopColor="#d8f1e8" stopOpacity={0.7} /></linearGradient></defs>
    <CartesianGrid vertical={false} stroke="#edf3f0" />
    <XAxis dataKey="date" tickFormatter={shortDate} axisLine={{ stroke: "#e4eeea" }} tickLine={false} tick={{ fill: "#607887", fontSize: 11 }} minTickGap={28} dy={8} />
    <YAxis tickFormatter={(value) => new Intl.NumberFormat(locale === "th" ? "th-TH" : "en-US", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value) / 1000)} axisLine={false} tickLine={false} tick={{ fill: "#607887", fontSize: 11 }} width={60} />
    <Tooltip labelFormatter={(value) => formatDate(String(value), locale)} formatter={(value) => [Number.isSafeInteger(Number(value)) ? formatQuantity(Number(value), locale) : String(value), t("Quantity (product units)")]} contentStyle={{ border: "1px solid #e2eeea", borderRadius: 10, boxShadow: "0 6px 20px rgb(29 76 61 / .09)", fontSize: 12 }} cursor={{ stroke: "#b7d9cd", strokeDasharray: "4 3" }} />
    <Bar dataKey="quantity_milli" fill={`url(#${fillId})`} radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false} tooltipType="none" />
    <Line type="linear" dataKey="quantity_milli" stroke="#269d7e" strokeWidth={2.5} dot={{ r: 3.5, fill: "#269d7e", stroke: "#fff", strokeWidth: 1 }} activeDot={{ r: 6, fill: "#176d56", stroke: "#d4eee5", strokeWidth: 5 }} isAnimationActive={false} />
  </ComposedChart></ResponsiveContainer></div>;
}
