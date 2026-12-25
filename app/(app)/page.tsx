import Link from "next/link";
import { ArrowDownLeft, CalendarCheck, ChevronRight, Plus, ReceiptText, Upload } from "lucide-react";
import { formatMoney } from "@/domain/finance/money";
import { withPage } from "@/server/page";
import { buildDashboard } from "@/server/dashboard";
import { Badge, Empty, Money, Notice, Progress, SectionTitle } from "@/components/ui";
import { CategoryIcon } from "@/components/category-icon";
import { Rolling } from "@/components/rolling";
import { SmartBox } from "@/features/smart-box";
import { getHabits } from "@/server/habits";
import { MonthStrip } from "@/components/month-strip";
import { day, relative, weekday } from "@/lib/format";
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

  const spent = [["Spent today", d.spentToday], ["This week", d.spentWeek], ["This period", d.spentPeriod]] as const;
  // an amount is never cut off: three columns only while every figure fits, otherwise one per row
  const longSums = spent.some(([, v]) => formatMoney(v, cur, { compact: true }).length > 9);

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

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.015em]">Today</h1>
          <p className="text-[0.9375rem] text-ink-2">{weekday(d.today)}</p>
        </div>
        <div className="hidden gap-2 md:flex">
          <Link href="/import" className="btn-quiet"><Upload size={17} strokeWidth={1.75} aria-hidden /> Import</Link>
          <Link href="/transactions/new?type=income" className="btn-ghost"><ArrowDownLeft size={17} strokeWidth={1.75} aria-hidden /> Add income</Link>
          <Link href="/transactions/new?type=expense" className="btn-primary"><Plus size={18} aria-hidden /> Add expense</Link>
        </div>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-8">
          {!ready ? (
            <section className="rounded-[1.25rem] bg-hero p-6 text-hero-ink sm:p-8" aria-labelledby="hero">
              <h2 id="hero" className="text-2xl font-semibold leading-tight">Let’s set up your starting point</h2>
              <p className="mt-2 max-w-[52ch] text-hero-2">Tell us what’s in your account and we can work out what’s safe to spend. We won’t guess it as zero.</p>
              <ul className="mt-4 space-y-1">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
              <Link href="/accounts" className="btn mt-6 bg-hero-accent text-[#14210a]">Set starting balance</Link>
            </section>
          ) : (
            <section className="rounded-[1.25rem] bg-hero p-5 text-hero-ink sm:p-8" aria-labelledby="hero">
              <h2 id="hero" className="text-lg font-medium text-hero-2">{short ? "Nothing safe to spend today" : "Safe to spend today"}</h2>
              <p className={`mt-1 font-semibold leading-none tracking-[-0.03em] [font-size:clamp(2.75rem,14vw,4.75rem)] ${short ? "text-[#ffb0a8]" : "text-hero-accent"}`} data-testid="hero-amount">
                <span className="tabular whitespace-nowrap"><Rolling id="hero" text={formatMoney(short ? 0 : r.todayRemaining ?? 0, cur, { compact: true })} /></span>
              </p>
              {short ? (
                <p className="mt-4 max-w-[56ch] text-[#ffd0ca]" role="status" data-testid="shortfall">
                  You’re {m(r.shortfall)} short once bills and savings are covered before {day(r.periodEnd)}. Move a bill, trim savings, or add income you’re expecting.
                </p>
              ) : (
                <p className="mt-3 max-w-[56ch] text-hero-2" data-testid="hero-sub">
                  {r.netSpentToday ? <>You’ve spent {m(r.netSpentToday)} of today’s {m(r.dailyAllowance)}. </> : <>That’s today’s share, with {r.remainingDays} {r.remainingDays === 1 ? "day" : "days"} to go. </>}
                  {usedUp && "Today’s allowance is used up. "}
                  {r.allowanceFromTomorrow !== null && <>Tomorrow you’d have {m(r.allowanceFromTomorrow)}.</>}
                </p>
              )}
              <div className="mt-7"><MonthStrip linked days={d.days} today={d.today} allowance={r.dailyAllowance ?? 0} nextAllowance={r.allowanceFromTomorrow} currency={cur} /></div>
            </section>
          )}

          {ready && <SmartBox safeToSpend={r.safeToSpend ?? 0} todayRemaining={r.todayRemaining ?? 0} remainingDays={r.remainingDays} tomorrow={r.allowanceFromTomorrow} currency={cur} usual={usual} />}

          {ready && r.unknownAmounts > 0 && (
            <Notice title="Estimate incomplete." testid="incomplete-estimate">{r.unknownAmounts} upcoming {r.unknownAmounts === 1 ? "item has" : "items have"} no amount, so today’s figure is optimistic. <Link href="/bills" className="font-semibold underline">Add the amounts</Link></Notice>
          )}

          {ready && (
            <section aria-label="Spending so far" className={`grid divide-line rounded-2xl border border-line bg-surface ${longSums ? "divide-y" : "grid-cols-3 divide-x"}`}>
              {spent.map(([label, v]) => (
                <div key={label} className={longSums ? "flex flex-wrap items-baseline justify-between gap-x-4 px-5 py-3" : "px-3 py-4 sm:px-5"}><p className="text-sm text-muted">{label}</p><p className="text-lg font-semibold sm:text-xl">{m(v)}</p></div>
              ))}
            </section>
          )}

          {ready && (
            <section aria-labelledby="calc">
              <SectionTitle id="calc">How we got there</SectionTitle>
              <dl className="card py-2">
                {working.map(([label, v, s]) => (
                  <div key={label} className="flex items-baseline justify-between gap-4 py-2.5"><dt className="text-ink-2">{label}</dt><dd className="tabular font-medium">{s && <span className="mr-0.5 text-muted">{s}</span>}{m(v)}</dd></div>
                ))}
                <div className="flex items-baseline justify-between gap-4 border-t border-line-strong py-3"><dt className="font-semibold">Left to spend until {day(r.periodEnd)}</dt><dd className="text-lg font-semibold text-accent-ink" data-testid="spendable-total">{m(r.safeToSpend)}</dd></div>
                {!short && <div className="flex items-baseline justify-between gap-4 pb-2.5 text-ink-2"><dt>Shared over {r.remainingDays} {r.remainingDays === 1 ? "day" : "days"}, today included</dt><dd className="font-medium">{m(r.dailyAllowance)} a day</dd></div>}
              </dl>
              <p className="mt-3 text-sm text-muted">
                If you spent nothing more you’d have {m(r.projectedEnd)} on {day(r.periodEnd)}{(r.expectedIncome ?? 0) > 0 && <>, or {m(r.projectedEndWithExpected)} if the uncertain income arrives</>}. This is a budgeting estimate, not financial advice.
              </p>
            </section>
          )}

          <section aria-labelledby="rec">
            <SectionTitle id="rec" action={d.recent.length > 0 && <Link href="/transactions" className="link">See all</Link>}>Latest activity</SectionTitle>
            {d.recent.length === 0 ? <Empty icon={ReceiptText} title="Nothing here yet" action={<Link href="/transactions/new?type=expense" className="btn-primary">Add an expense</Link>}>Add what you spend as you go, or import a bank statement.</Empty> : (
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">{d.recent.map((t) => {
                const c = t.category_id ? d.catMap.get(t.category_id) : undefined;
                return (
                  <li key={t.id}><Link href={`/transactions/${t.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-raised/60">
                    <CategoryIcon name={c?.name} color={c?.color} type={t.type} />
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{payee(t.merchant) || t.description || c?.name || "Expense"}</span>
                      <span className="flex items-center gap-1.5 text-sm text-muted">{relative(t.txn_date, d.today)}{t.status !== "posted" && <Badge tone={t.status === "pending" ? "warn" : "muted"}>{t.status}</Badge>}</span></span>
                    <Money minor={t.type === "expense" ? -t.amount_minor : t.amount_minor} currency={cur} sign={t.type !== "transfer"} tone={t.type !== "transfer"} className="font-semibold" />
                  </Link></li>
                );
              })}</ul>
            )}
          </section>
        </div>

        <aside className="min-w-0 space-y-8" aria-label="Coming up and progress">
          {d.pendingReview > 0 && (
            <Link href="/review" data-testid="review-card-dash" className="flex items-center gap-3 rounded-2xl bg-accent-soft p-4 transition-colors duration-150 hover:bg-accent/20">
              <span className="tabular grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-lg font-semibold text-on-accent">{d.pendingReview}</span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">{d.pendingReview === 1 ? "1 new transaction" : `${d.pendingReview} new transactions`}</span><span className="block text-sm text-ink-2">Say what {d.pendingReview === 1 ? "it was" : "they were"} for</span></span>
              <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
            </Link>
          )}

          {ready && steps.length > 0 && (
            <section aria-labelledby="setup">
              <SectionTitle id="setup">Make it more accurate</SectionTitle>
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">{steps.map((s) => (
                <li key={s.text}><Link href={s.href} className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 text-[0.9375rem] font-medium hover:bg-raised/60">{s.text}<ChevronRight size={18} className="shrink-0 text-muted" aria-hidden /></Link></li>))}</ul>
            </section>
          )}

          <section aria-labelledby="up">
            <SectionTitle id="up" action={<Link href="/bills" className="link">All bills</Link>}>Coming up</SectionTitle>
            {d.upcoming.length === 0 ? <p className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 text-[0.9375rem] text-ink-2"><CalendarCheck size={20} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden />Nothing due in the next two weeks</p> : (
              <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">{d.upcoming.slice(0, 6).map((o) => (
                <li key={o.key} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0"><span className="block truncate font-medium">{o.name}</span>
                    <span className={`text-sm ${o.overdue ? "font-medium text-negative" : "text-muted"}`}>{o.overdue ? `Overdue since ${day(o.dueDate)}` : relative(o.dueDate, d.today)}{o.kind === "income" && o.certainty === "expected" && ", not certain"}</span></span>
                  {o.amount ? <Money minor={o.kind === "income" ? o.amount : -o.amount} sign currency={cur} tone className="font-semibold" /> : <span className="text-sm text-caution">No amount</span>}
                </li>))}</ul>
            )}
          </section>

          {d.byCategory.length > 0 && (
            <section aria-labelledby="cat">
              <SectionTitle id="cat" action={<Link href="/insights" className="link">Insights</Link>}>Where it went</SectionTitle>
              <ul className="card space-y-4">{d.byCategory.slice(0, 5).map((c) => (
                <li key={c.id ?? "none"}>
                  <Link href={c.id ? `/transactions?category=${c.id}&from=${r.periodStart}&to=${r.periodEnd}` : `/transactions?category=none&from=${r.periodStart}&to=${r.periodEnd}`} className="group block">
                    <span className="flex items-baseline justify-between gap-3"><span className="truncate font-medium decoration-accent-ink/50 group-hover:underline">{c.name}</span><Money minor={c.amount} currency={cur} className="text-ink-2" /></span>
                    <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-raised"><span className="block h-full rounded-full" style={{ width: `${Math.max(2, (c.amount / d.byCategory[0]!.amount) * 100)}%`, background: c.color }} /></span>
                  </Link>
                </li>))}</ul>
            </section>
          )}

          {d.goalRows.length > 0 && (
            <section aria-labelledby="sav">
              <SectionTitle id="sav" action={<Link href="/goals" className="link">Savings</Link>}>Saving for</SectionTitle>
              <ul className="card space-y-4">{d.goalRows.slice(0, 4).map((g) => (
                <li key={g.id}><div className="mb-1.5 flex items-baseline justify-between gap-3"><span className="truncate font-medium">{g.name}</span><span className="shrink-0 text-sm text-muted">{m(g.saved)} of {m(g.target_minor)}</span></div><Progress value={g.saved / g.target_minor} label={`${g.name} progress`} /></li>))}</ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
