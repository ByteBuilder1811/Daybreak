import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { loadFinance } from "@/server/data";
import { summarize } from "@/domain/finance/engine";
import { currencySymbol, toMajor } from "@/domain/finance/money";
import { budgetPeriod, addDays } from "@/domain/finance/dates";
import { Empty, Money, PageHeader } from "@/components/ui";
import { CategoryPie, IncomeExpense, Trend } from "@/features/insights-charts";

export const metadata = { title: "Insights" };
export const dynamic = "force-dynamic";

export default async function Insights() {
  const d = await withPage(async (c) => ({ l: await loadFinance(c.tx, c.uid, c.profile, c.today), cats: await getCategories(c), p: c.profile, today: c.today }));
  const { transactions: txs } = d.l.input;
  const period = budgetPeriod(d.today, d.p.budget_start_day);
  const cur = summarize(txs, period.start, period.end);
  const catMap = new Map(d.cats.map((c) => [c.id, c]));
  const pie = [...cur.byCategory.entries()].filter(([, v]) => v > 0).map(([id, v]) => ({ name: id ? catMap.get(id)?.name ?? "Other" : "Uncategorised", value: toMajor(v, d.p.currency), color: id ? catMap.get(id)?.color ?? "#94a3b8" : "#94a3b8" })).sort((a, b) => b.value - a.value);
  // last 6 budget periods
  const periods: { label: string; income: number; spending: number }[] = [];
  let start = period.start, end = period.end;
  for (let i = 0; i < 6; i++) { const s = summarize(txs, start, end); periods.unshift({ label: start.slice(5), income: toMajor(s.income, d.p.currency), spending: toMajor(s.spending, d.p.currency) }); const prev = budgetPeriod(addDays(start, -1), d.p.budget_start_day); start = prev.start; end = prev.end; }
  // last 8 weeks
  const weeks: { label: string; spending: number }[] = [];
  for (let i = 7; i >= 0; i--) { const e = addDays(d.today, -7 * i), s = addDays(e, -6); weeks.push({ label: s.slice(5), spending: toMajor(summarize(txs, s, e).spending, d.p.currency) }); }
  const hasData = txs.length > 0;
  const sym = currencySymbol(d.p.currency);
  const recurring = d.l.schedules.filter((s) => s.kind === "bill" && s.active);
  const monthlyEq = (s: (typeof recurring)[number]) => (s.amount_minor ?? 0) * ({ weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, yearly: 1 / 12, once: 0 }[s.frequency] ?? 0);
  const recurringTotal = Math.round(recurring.reduce((a, s) => a + monthlyEq(s), 0));
  const top = pie[0];
  const daysElapsed = Math.max(1, Math.round((Date.parse(d.today) - Date.parse(period.start)) / 86400000) + 1);
  return (
    <div className="space-y-6">
      <PageHeader title="Insights" subtitle={`Period ${period.start} → ${period.end}. Same rules as your dashboard: transfers excluded, refunds reduce spending.`} />
      {!hasData ? <Empty title="Not enough data yet">Add or import some transactions to see trends.</Empty> : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="card"><p className="text-xs uppercase text-muted">Income (period)</p><p className="mt-1 text-2xl"><Money minor={cur.income} currency={d.p.currency} /></p></div>
            <div className="card"><p className="text-xs uppercase text-muted">Spending (period)</p><p className="mt-1 text-2xl" data-testid="insight-spending"><Money minor={cur.spending} currency={d.p.currency} /></p></div>
            <div className="card"><p className="text-xs uppercase text-muted">Recurring bills / month</p><p className="mt-1 text-2xl"><Money minor={recurringTotal} currency={d.p.currency} /></p></div>
          </div>
          <section className="card"><h2 className="mb-2 font-medium">Spending pattern</h2>
            <p className="text-sm text-muted">{top ? <>Your biggest category is <strong className="text-cream">{top.name}</strong> ({sym}{top.value.toLocaleString("en-IN")}). </> : "No spending yet this period. "}You’ve averaged about <Money minor={Math.round(cur.spending / daysElapsed)} currency={d.p.currency} /> per day so far.</p></section>
          <div className="grid gap-6 md:grid-cols-2">
            <section className="card"><h2 className="mb-2 font-medium">By category</h2>{pie.length ? <CategoryPie data={pie} symbol={sym} /> : <p className="text-sm text-muted">No spending this period.</p>}</section>
            <section className="card"><h2 className="mb-2 font-medium">Weekly spending</h2><Trend data={weeks} symbol={sym} /></section>
          </div>
          <section className="card"><h2 className="mb-2 font-medium">Income vs spending</h2><IncomeExpense data={periods} symbol={sym} /></section>
        </>
      )}
    </div>
  );
}
