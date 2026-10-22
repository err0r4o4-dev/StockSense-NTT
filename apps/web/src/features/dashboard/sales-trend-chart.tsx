import { useI18n } from "../../i18n/provider";
import { formatDate, formatNumber } from "../../i18n/core";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SalesObservation } from "./sales-trend";

export default function SalesTrendChart({ series }: { series: SalesObservation[] }) {
  const { locale, t } = useI18n();
  return <ResponsiveContainer width="100%" height={260}><BarChart data={series}><XAxis dataKey="date" tickFormatter={(value) => formatDate(String(value), locale)} /><YAxis tickFormatter={(value) => formatNumber(Number(value), locale)} /><Tooltip labelFormatter={(value) => formatDate(String(value), locale)} formatter={(value) => [formatNumber(Number(value), locale), t("Quantity (thousandths)")]} /><Bar dataKey="quantity_milli" fill="#006b54" radius={4} /></BarChart></ResponsiveContainer>;
}
