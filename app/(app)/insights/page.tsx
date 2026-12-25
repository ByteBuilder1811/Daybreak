import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { loadFinance } from "@/server/data";
import { summarize } from "@/domain/finance/engine";
import { currencySymbol, toMajor, unitOf } from "@/domain/finance/money";
import { budgetPeriod, addDays, daysInclusive } from "@/domain/finance/dates";
import { Empty, Money, PageHeader, SectionTitle } from "@/components/ui";
import { IncomeExpense, Weeks } from "@/features/insights-charts";
import { CategoryIcon } from "@/components/category-icon";
import { day } from "@/lib/format";
import { ChartColumn } from "lucide-react";
import Link from "next/link";

export const metadata = { title: "Insights" };
export const dynamic = "force-dynamic";

export default async function Insights() {
  const d = await withPage(async (c) => ({ l: await loadFinance(c.tx, c.uid, c.profile, c.today), cats: await getCategories(c), p: c.profile, today: c.today }));
  const { transactions: txs } = d.l.input;
  const period = budgetPeriod(d.today, d.p.budget_start_day);
  const cur = summarize(txs, period.start, period.end);
  const catMap = new Map(d.cats.map((c) => [c.id, c]));
  const pie = [...cur.byCategory.entries()].filter(([, v]) => v > 0).map(([id, v]) => ({ id, name: id ? catMap.get(id)?.name ?? "Other" : "Uncategorised", value: toMajor(v, d.p.currency), color: id ? catMap.get(id)?.color ?? "#94a3b8" : "#94a3b8" })).sort((a, b) => b.value - a.value);
  // last 6 budget periods
  const periods: { label: string; income: number; spending: number }[] = [];
  let start = period.start, end = period.end;
  for (let i = 0; i < 6; i++) { const s = summarize(txs, start, end); periods.unshift({ label: day(start), income: toMajor(s.income, d.p.currency), spending: toMajor(s.spending, d.p.currency) }); const prev = budgetPeriod(addDays(start, -1), d.p.budget_start_day); start = prev.start; end = prev.end; }
  // last 8 weeks
  const weeks: { label: string; spending: number }[] = [];
  for (let i = 7; i >= 0; i--) { const e = addDays(d.today, -7 * i), s = addDays(e, -6); weeks.push({ label: day(s), spending: toMajor(summarize(txs, s, e).spending, d.p.currency) }); }
  const hasData = txs.length > 0;
  const sym = currencySymbol(d.p.currency);
  const recurring = d.l.schedules.filter((s) => s.kind === "bill" && s.active);
  const monthlyEq = (s: (typeof recurring)[number]) => (s.amount_minor ?? 0) * ({ weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, yearly: 1 / 12, once: 0 }[s.frequency] ?? 0);
  const recurringTotal = Math.round(recurring.reduce((a, s) => a + monthlyEq(s), 0));
  const top = pie[0];
  const daysElapsed = Math.max(1, daysInclusive(period.start, d.today));
  const last = periods[periods.length - 2]!;
  const lastTotal = last.spending;
  const unit = unitOf(d.p.currency);
  // a new customer shouldn’t see five empty months
  const first = periods.findIndex((p) => p.income || p.spending);
  const shown = first < 0 ? [] : periods.slice(first);
  const share = (f: number) => (f > 0 && f < 0.01 ? "<1%" : `${Math.round(f * 100)}%`);
  const m = (v: number) => <Money minor={v} currency={d.p.currency} />;
  const whole = pie.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div className="mx-auto max-w-[60rem]">
      <PageHeader title="Insights" subtitle={`${day(period.start)} to ${day(period.end)}`} />
      {!hasData ? <Empty icon={ChartColumn} title="Nothing to show yet" action={<Link href="/import" className="btn-primary">Import a statement</Link>}>Patterns show up after a week or two of transactions. Importing a statement gets you there now.</Empty> : (
        <div className="space-y-8">
          <p className="max-w-[60ch] text-xl leading-relaxed text-ink-2">
            You’ve spent <strong className="font-semibold text-ink" data-testid="insight-spending">{m(cur.spending)}</strong> so far, about {m(Math.round(cur.spending / daysElapsed / unit) * unit)} a day.
            {top && <> Most of it, {Math.round((top.value / whole) * 100)}%, went on <strong className="font-semibold text-ink">{top.name.toLowerCase()}</strong>.</>}
            {lastTotal > 0 && <> The whole of the last period came to {sym}{lastTotal.toLocaleString("en-IN")}.</>}
          </p>
          {shown.length > 1 && <section className="card" aria-labelledby="ie"><SectionTitle id="ie" action={<span className="flex gap-4 text-ink-2"><span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-accent" />Spending</span><span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-line-strong" />Income</span></span>}>Money in and out</SectionTitle><IncomeExpense data={shown} symbol={sym} /></section>}
          <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <section className="card" aria-labelledby="bycat"><SectionTitle id="bycat">By category</SectionTitle>
              {pie.length === 0 ? <p className="text-ink-2">No spending this period</p> : <ul className="space-y-4">{pie.map((p) => (
                <li key={p.name}><Link href={p.id ? `/transactions?category=${p.id}&from=${period.start}&to=${period.end}` : `/transactions?category=none&from=${period.start}&to=${period.end}`} className="group flex items-center gap-3"><CategoryIcon name={p.name} color={p.color} size={36} />
                  <div className="min-w-0 flex-1"><div className="flex items-baseline justify-between gap-3"><span className="truncate font-medium decoration-accent-ink/50 group-hover:underline">{p.name}</span><span className="tabular shrink-0">{sym}{p.value.toLocaleString("en-IN")} <span className="ml-1 inline-block w-9 text-right text-sm text-muted">{share(p.value / whole)}</span></span></div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full" style={{ width: `${(p.value / pie[0]!.value) * 100}%`, background: p.color }} /></div></div></Link></li>))}</ul>}</section>
            <div className="space-y-6">
              <section className="card" aria-labelledby="wk"><SectionTitle id="wk">Week by week</SectionTitle><Weeks data={weeks.slice(Math.max(0, Math.min(weeks.length - 4, weeks.findIndex((w) => w.spending > 0))))} symbol={sym} /></section>
              <section className="card"><h2 className="text-ink-2">Regular bills come to</h2><p className="mt-1 text-3xl font-semibold leading-tight tracking-[-0.02em]">{m(recurringTotal)}</p><p className="text-sm text-muted">a month on average</p></section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
