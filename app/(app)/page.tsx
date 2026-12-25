import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { formatMoney } from "@/domain/finance/money";
import { withPage } from "@/server/page";
import { buildDashboard } from "@/server/dashboard";
import { Money, Notice, SectionTitle } from "@/components/ui";
import { Ledger, type LedgerEntry } from "@/components/ledger";
import { Rolling } from "@/components/rolling";
import { SmartBox } from "@/features/smart-box";
import { getHabits } from "@/server/habits";
import { MonthCalendar } from "@/components/month-calendar";
import { Sheet } from "@/components/sheet";
import { day, weekday } from "@/lib/format";
import { payee } from "@/lib/payee";

export const metadata = { title: { absolute: "Today · Daybreak" } };
export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const { d, cur, usual } = await withPage(async (c) => ({ d: await buildDashboard(c), cur: c.profile.currency, usual: (await getHabits(c.tx, 6)).map((h) => payee(h.payee) ?? h.payee) }));
  const { r } = d;
  const m = (v: number | null, sign = false) => <Money minor={v} currency={cur} sign={sign} />;
  const ready = r.status !== "needs_setup";
  const short = r.status === "shortfall";
  const usedUp = !short && (r.todayRemaining ?? 0) === 0 && (r.dailyAllowance ?? 0) > 0;

  const big = formatMoney(short ? 0 : r.todayRemaining ?? 0, cur, { compact: true });
  // the number is as large as its length allows, and never cut
  const heroSize = big.length <= 8 ? "text-[clamp(3.75rem,17vw,5.5rem)]" : "text-[clamp(2.75rem,12.5vw,5rem)]";
  const month = new Date(`${d.today}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

  const has = (kind: string) => d.l.schedules.some((s) => s.kind === kind && s.active);
  const steps = [
    { ok: has("income"), text: "Add your salary or other income", href: "/bills" },
    { ok: has("bill"), text: "Add rent, EMIs and other bills", href: "/bills" },
    { ok: d.goalRows.length > 0, text: "Set a savings goal", href: "/goals" },
  ].filter((s) => !s.ok);

  const working = ([
    ["In your accounts now", r.availableNow, ""], ["Income still to come", r.confirmedIncome, "+"], ["Other money coming in", r.futureInflows, "+"],
    ["Bills still to pay", r.unpaidBills, "−"], ["Payments already dated ahead", r.futureOutflows, "−"], ["Savings still to set aside", r.savingsReserve, "−"],
  ] as const).filter(([, v], i) => i === 0 || (v ?? 0) !== 0);

  const topCat = d.byCategory[0];
  const goal = d.goalRows[0];
  const breakdown = ready && (
    <Sheet trigger="How is this worked out?" triggerClass="link cursor-pointer text-sm" title="How we got there">
      <dl>
        {working.map(([label, v, s]) => <div key={label} className="flex items-baseline justify-between gap-4 py-2.5"><dt className="text-ink-2">{label}</dt><dd className="tabular font-semibold">{s && <span className="mr-0.5 text-muted">{s}</span>}{m(v)}</dd></div>)}
        <div className="flex items-baseline justify-between gap-4 border-t border-line-strong py-3 text-lg font-semibold"><dt>Left to spend</dt><dd>{m(r.safeToSpend)}</dd></div>
        {!short && <div className="flex items-baseline justify-between gap-4 text-ink-2"><dt>Shared over {r.remainingDays} {r.remainingDays === 1 ? "day" : "days"}, today included</dt><dd className="font-semibold">{m(r.dailyAllowance)} a day</dd></div>}
      </dl>
      <p className="mt-5 text-sm text-muted">If you spent nothing more you’d have {m(r.projectedEnd)} on {day(r.periodEnd)}{(r.expectedIncome ?? 0) > 0 && <>, or {m(r.projectedEndWithExpected)} if the uncertain income arrives</>}. This is a budgeting estimate, not financial advice.</p>
    </Sheet>
  );

  const outcome = (o: (typeof d.upcoming)[number]) => o.dueDate > r.periodEnd ? "Next month" : o.kind === "bill" ? (o.amount ? "Held back" : "") : o.certainty === "confirmed" ? "Counted" : "Not counted";
  const entries: LedgerEntry[] = d.recent.map((t, i) => {
    const c = t.category_id ? d.catMap.get(t.category_id)?.name : undefined;
    const name = payee(t.merchant) || t.description || c || (t.type === "income" ? "Income" : t.type === "transfer" ? "Transfer" : "Expense");
    const kind = t.type === "transfer" ? "Transfer" : t.type === "refund" ? "Refund" : t.type === "income" ? "Income" : c ?? "No category";
    return { key: t.id, date: t.txn_date, name, note: t.status === "pending" ? `${kind}, pending` : kind === name ? undefined : kind, href: `/transactions/${t.id}`, amount: t.amount_minor, sign: t.type === "expense" ? -1 : t.type === "transfer" ? 0 : 1, left: d.left[i] ?? null, leftNote: d.inBalance[i] ? "In balance" : undefined, off: t.status === "reversed" };
  });

  return (
    <div className="stagger grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_25rem]">
      <section aria-labelledby="hero" className="overflow-hidden panel max-md:-mx-4 max-md:-mt-6 max-md:rounded-none max-md:border-x-0 max-md:border-t-0">
        <div className="p-4 pt-5 sm:p-6">
          <div className="flex min-h-9 items-center justify-between gap-3">
            <h1 className="text-ink-2">{weekday(d.today)}</h1>
            {d.pendingReview > 0 && <Link href="/review" data-testid="review-card-dash" className="chip">{d.pendingReview === 1 ? "1 new transaction" : `${d.pendingReview} new transactions`}<ChevronRight size={18} strokeWidth={1.75} aria-hidden /></Link>}
          </div>
          {!ready ? (
            <div className="mt-4">
              <h2 id="hero" className="text-3xl font-semibold leading-tight tracking-[-0.02em]">Start with what’s in your account</h2>
              <p className="mt-2 max-w-[56ch] text-ink-2">Then we can work out what’s safe to spend. We won’t guess it as zero.</p>
              <ul className="mt-3 text-ink-2">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
              <Link href="/accounts" className="btn-primary mt-5">Set starting balance</Link>
            </div>
          ) : (
            <>
              <h2 id="hero" className="mt-3 text-lg font-medium">{short ? "Nothing safe to spend today" : "Safe to spend today"}</h2>
              <p className={`-ml-0.5 mt-1 font-semibold leading-none tracking-[-0.025em] ${heroSize} ${short ? "text-negative" : ""}`} data-testid="hero-amount"><span className="tabular whitespace-nowrap"><Rolling id="hero" text={big} /></span></p>
              {short ? (
                <p className="mt-3 max-w-[60ch] text-ink-2" role="status" data-testid="shortfall">You’re <strong className="font-semibold text-ink">{m(r.shortfall)}</strong> short once bills and savings are covered before {day(r.periodEnd)}. Move a bill, trim savings, or add income you’re expecting.</p>
              ) : (
                <p className="mt-3 text-ink-2" data-testid="hero-sub">
                  {r.netSpentToday ? <>You’ve spent {m(r.netSpentToday)} of today’s {m(r.dailyAllowance)}. </> : null}{usedUp && "Today’s money is used up. "}{r.allowanceFromTomorrow !== null && <>Tomorrow you’d have {m(r.allowanceFromTomorrow)}.</>}
                </p>
              )}
              <div className="mt-5"><SmartBox safeToSpend={r.safeToSpend ?? 0} todayRemaining={r.todayRemaining ?? 0} remainingDays={r.remainingDays} tomorrow={r.allowanceFromTomorrow} currency={cur} usual={usual} /></div>
            </>
          )}
        </div>
        {ready && r.unknownAmounts > 0 && <div className="px-4 pb-4 sm:px-6"><Notice title="Estimate incomplete." testid="incomplete-estimate">{r.unknownAmounts} upcoming {r.unknownAmounts === 1 ? "item has" : "items have"} no amount, so today’s figure is optimistic. <Link href="/bills" className="font-semibold underline">Add the amounts</Link></Notice></div>}
        {ready && <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-line bg-raised px-4 py-3 sm:px-6"><p><strong className="font-semibold" data-testid="spendable-total">{m(r.safeToSpend)}</strong> left until {day(r.periodEnd)}</p>{breakdown}</div>}
        {(entries.length > 0 || d.upcoming.length > 0) && <div className="border-t border-line"><Ledger entries={entries} due={d.upcoming.slice(0, 6).map((o) => ({ key: o.key, date: o.dueDate, name: o.name, amount: o.amount || null, income: o.kind === "income", overdue: o.overdue, status: outcome(o) }))} today={d.today} currency={cur} leftLabel="Left" caption={`Latest entries, with what was left to spend until ${day(r.periodEnd)} after each one`} /></div>}
        {entries.length === 0
          ? <p className="border-t border-line p-4 text-ink-2 sm:px-6">Your entries are written here as you spend. Type <strong className="font-medium text-ink">250 swiggy</strong> above, or <Link href="/import" className="link">import a statement</Link>.</p>
          : <div className="flex justify-between gap-4 border-t border-line px-4 py-3 text-sm sm:px-6"><Link href="/transactions" className="link">All transactions</Link><Link href="/bills" className="link">All bills</Link></div>}
      </section>

      <div className="space-y-4">
        <section aria-labelledby="cal" className="card !p-4 sm:!p-5">
          <SectionTitle id="cal" action={<span className="flex gap-3 text-muted"><span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-negative" />Bill</span><span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-positive" />Income</span></span>}>{month}</SectionTitle>
          <MonthCalendar linked days={d.days} today={d.today} allowance={r.dailyAllowance ?? 0} nextAllowance={r.allowanceFromTomorrow} currency={cur} />
        </section>

        <section aria-label="So far" className="panel">
          <dl className="divide-y divide-line px-5">
            <Row label={<Link href="/insights" className="hover:underline">Spent this week</Link>}>{m(d.spentWeek)}</Row>
            <Row label={<Link href="/insights" className="hover:underline">Spent this period</Link>}>{m(d.spentPeriod)}</Row>
            {topCat && <Row label={<Link href={topCat.id ? `/transactions?category=${topCat.id}&from=${r.periodStart}&to=${r.periodEnd}` : "/insights"} className="hover:underline">Most on {topCat.name.toLowerCase()}</Link>}>{m(topCat.amount)}</Row>}
            {goal && <Row label={<Link href="/goals" className="hover:underline">Saved for {goal.name}</Link>}>{m(goal.saved)} <span className="font-normal text-muted">of {m(goal.target_minor)}</span></Row>}
          </dl>
        </section>

        {ready && steps.length > 0 && (
          <section aria-labelledby="setup" className="panel px-5 pb-2 pt-4"><h2 id="setup" className="text-lg font-semibold">Make it more accurate</h2>
            <ul className="divide-y divide-line">{steps.map((s) => <li key={s.text}><Link href={s.href} className="flex min-h-12 items-center justify-between gap-3 hover:underline">{s.text}<ChevronRight size={18} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden /></Link></li>)}</ul></section>
        )}
      </div>
    </div>
  );
}

const Row = ({ label, children }: { label: ReactNode; children: ReactNode }) => <div className="flex min-h-12 items-center justify-between gap-4 py-2"><dt className="min-w-0 truncate text-ink-2">{label}</dt><dd className="shrink-0 font-semibold">{children}</dd></div>;
