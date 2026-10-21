import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SalesObservation } from "./sales-trend";

export default function SalesTrendChart({ series }: { series: SalesObservation[] }) {
  return <ResponsiveContainer width="100%" height={260}><BarChart data={series}><XAxis dataKey="date" /><YAxis /><Tooltip /><Bar dataKey="quantity_milli" fill="#006b54" radius={4} /></BarChart></ResponsiveContainer>;
}
