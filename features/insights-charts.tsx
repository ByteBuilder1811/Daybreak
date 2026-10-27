"use client";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const axis = { stroke: "#8fa399", fontSize: 12 };
const tip = { contentStyle: { background: "#111815", border: "1px solid #22302a", borderRadius: 12, color: "#f2efe6" } };
const fmtVal = (sym: string) => (v: unknown) => `${sym}${Number(v).toLocaleString("en-IN")}`;

export function CategoryPie({ data, symbol }: { data: { name: string; value: number; color: string }[]; symbol: string }) {
  return (
    <div role="img" aria-label={`Spending by category: ${data.map((d) => `${d.name} ${fmtVal(symbol)(d.value)}`).join(", ")}`} className="h-64">
      <ResponsiveContainer><PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2} stroke="none">{data.map((d) => <Cell key={d.name} fill={d.color} />)}</Pie><Tooltip {...tip} formatter={fmtVal(symbol)} /></PieChart></ResponsiveContainer>
    </div>
  );
}
export function IncomeExpense({ data, symbol }: { data: { label: string; income: number; spending: number }[]; symbol: string }) {
  return (
    <div role="img" aria-label="Income versus spending per month" className="h-64"><ResponsiveContainer><BarChart data={data}><CartesianGrid stroke="#22302a" vertical={false} /><XAxis dataKey="label" {...axis} /><YAxis {...axis} tickFormatter={(v) => `${symbol}${v >= 1000 ? v / 1000 + "k" : v}`} /><Tooltip {...tip} formatter={fmtVal(symbol)} /><Legend /><Bar dataKey="income" name="Income" fill="#6ee7b7" radius={[6, 6, 0, 0]} /><Bar dataKey="spending" name="Spending" fill="#c4f25a" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
  );
}
export function Trend({ data, symbol }: { data: { label: string; spending: number }[]; symbol: string }) {
  return (
    <div role="img" aria-label="Weekly spending trend" className="h-64"><ResponsiveContainer><LineChart data={data}><CartesianGrid stroke="#22302a" vertical={false} /><XAxis dataKey="label" {...axis} /><YAxis {...axis} tickFormatter={(v) => `${symbol}${v >= 1000 ? v / 1000 + "k" : v}`} /><Tooltip {...tip} formatter={fmtVal(symbol)} /><Line dataKey="spending" name="Spending" stroke="#c4f25a" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>
  );
}
