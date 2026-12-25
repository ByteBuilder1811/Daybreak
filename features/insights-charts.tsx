"use client";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const tick = { fill: "var(--muted)", fontSize: 12 };
const tip = { contentStyle: { background: "var(--surface)", border: "1px solid var(--line-strong)", borderRadius: 12, color: "var(--ink)", boxShadow: "var(--shadow)" }, itemStyle: { color: "var(--ink-2)" }, labelStyle: { fontWeight: 600 }, cursor: { fill: "var(--raised)" } };
const fmt = (sym: string) => (v: unknown) => `${sym}${Number(v).toLocaleString("en-IN")}`;
const short = (sym: string) => (v: number) => (v >= 100000 ? `${sym}${+(v / 100000).toFixed(1)}L` : v >= 1000 ? `${sym}${+(v / 1000).toFixed(1)}k` : `${sym}${v}`);

/** The page's main chart. Spending carries the accent; income is the quiet comparison. */
export function IncomeExpense({ data, symbol }: { data: { label: string; income: number; spending: number }[]; symbol: string }) {
  return (
    <div role="img" aria-label={`Income and spending: ${data.map((d) => `${d.label}, in ${fmt(symbol)(d.income)}, out ${fmt(symbol)(d.spending)}`).join("; ")}`} className="h-72">
      <ResponsiveContainer><BarChart data={data} barGap={4} margin={{ left: -8, right: 0, top: 8 }}><CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="label" tick={tick} tickLine={false} axisLine={false} /><YAxis tick={tick} tickLine={false} axisLine={false} tickFormatter={short(symbol)} width={56} /><Tooltip {...tip} formatter={fmt(symbol)} />
        <Bar dataKey="income" name="Income" fill="var(--line-strong)" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} /><Bar dataKey="spending" name="Spending" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} /></BarChart></ResponsiveContainer>
    </div>
  );
}
export function Weeks({ data, symbol }: { data: { label: string; spending: number }[]; symbol: string }) {
  return (
    <div role="img" aria-label={`Weekly spending: ${data.map((d) => `week of ${d.label} ${fmt(symbol)(d.spending)}`).join(", ")}`} className="h-36">
      <ResponsiveContainer><BarChart data={data} margin={{ left: 0, right: 0, top: 8 }}><XAxis dataKey="label" tick={tick} tickLine={false} axisLine={false} interval="preserveStartEnd" /><Tooltip {...tip} formatter={fmt(symbol)} labelFormatter={(l) => `Week from ${l}`} />
        <Bar dataKey="spending" name="Spending" radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false}>{data.map((d, i) => <Cell key={d.label} fill={i === data.length - 1 ? "var(--accent)" : "var(--line-strong)"} />)}</Bar></BarChart></ResponsiveContainer>
    </div>
  );
}
