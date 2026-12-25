import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { formatMoney } from "@/domain/finance/money";
import { withPage } from "@/server/page";
import { buildDashboard } from "@/server/dashboard";
import { Badge, Money, Notice, Progress, SectionTitle } from "@/components/ui";
import { CategoryIcon } from "@/components/category-icon";
import { Rolling } from "@/components/rolling";
import { SmartBox } from "@/features/smart-box";
import { getHabits } from "@/server/habits";
import { MonthCalendar } from "@/components/month-calendar";
import { Sheet } from "@/components/sheet";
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

  const big = formatMoney(short ? 0 : r.todayRemaining ?? 0, cur, { compact: true });
  // the number is as large as its length allows, and never cut
  const heroSize = big.length <= 6 ? "text-[clamp(5rem,26vw,10rem)]" : big.length <= 8 ? "text-[clamp(4rem,20vw,8rem)]" : "text-[clamp(2.75rem,13vw,5.5rem)]";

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

  const next = d.upcoming.find((o) => o.kind === "bill");
  const topCat = d.byCategory[0];
  const goal = d.goalRows[0];
  const breakdown = ready && (
    <Sheet trigger="How is this worked out?" triggerClass="cursor-pointer font-semibold underline decoration-2 underline-offset-4" title="How we got there">
      <dl>
        {working.map(([label, v, s]) => <div key={label} className="flex items-baseline justify-between gap-4 py-2.5"><dt className="text-ink-2">{label}</dt><dd className="tabular font-semibold">{s && <span className="mr-0.5 text-muted">{s}</span>}{m(v)}</dd></div>)}
        <div className="flex items-baseline justify-between gap-4 border-t border-line-strong py-3 text-lg font-bold"><dt>Left to spend</dt><dd>{m(r.safeToSpend)}</dd></div>
        {!short && <div className="flex items-baseline justify-between gap-4 text-ink-2"><dt>Shared over {r.remainingDays} {r.remainingDays === 1 ? "day" : "days"}, today included</dt><dd className="font-semibold">{m(r.dailyAllowance)} a day</dd></div>}
      </dl>
      <p className="mt-5 text-sm text-muted">If you spent nothing more you’d have {m(r.projectedEnd)} on {day(r.periodEnd)}{(r.expectedIncome ?? 0) > 0 && <>, or {m(r.projectedEndWithExpected)} if the uncertain income arrives</>}. This is a budgeting estimate, not financial advice.</p>
    </Sheet>
  );

  return (
    <div className="stagger grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-12">
      {/* the answer */}
      <section aria-labelledby="hero" className={`relative col-span-2 flex flex-col rounded-[2rem] p-5 text-hero-ink max-md:-mx-4 max-md:-mt-6 max-md:rounded-t-none max-md:px-5 max-md:pt-6 sm:p-7 lg:col-span-7 lg:p-9 ${short ? "bg-[#ff9a8c]" : "bg-hero"}`}>
        <div className="flex items-start justify-between gap-3">
          <h1 className="font-semibold">{weekday(d.today)}</h1>
          {d.pendingReview > 0 && <Link href="/review" data-testid="review-card-dash" className="flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-[#16140f] pl-3.5 pr-2 text-sm font-semibold text-white">{d.pendingReview === 1 ? "1 new transaction" : `${d.pendingReview} new transactions`}<ChevronRight size={16} strokeWidth={2.25} aria-hidden /></Link>}
        </div>
        {!ready ? (
          <div className="mt-auto pt-10">
            <h2 id="hero" className="wide max-w-[14ch] text-5xl font-bold leading-none sm:text-6xl">Let’s set up your starting point</h2>
            <p className="mt-4 max-w-[46ch] text-lg">Tell us what’s in your account and we can work out what’s safe to spend. We won’t guess it as zero.</p>
            <ul className="mt-3 text-hero-2">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
            <Link href="/accounts" className="btn mt-7 bg-hero-accent text-hero">Set starting balance</Link>
          </div>
        ) : (
          <>
            <div className="mt-auto pt-8 lg:pt-14">
              <h2 id="hero" className="text-xl font-semibold">{short ? "Nothing safe to spend today" : "Safe to spend today"}</h2>
              <p className={`wide -ml-1 font-bold leading-[0.95] ${heroSize}`} data-testid="hero-amount"><span className="tabular whitespace-nowrap"><Rolling id="hero" text={big} /></span></p>
              {short ? (
                <p className="mt-4 max-w-[50ch] text-lg" role="status" data-testid="shortfall">You’re <strong>{m(r.shortfall)}</strong> short once bills and savings are covered before {day(r.periodEnd)}. Move a bill, trim savings, or add income you’re expecting.</p>
              ) : (
                <p className="mt-3 text-balance text-lg leading-snug" data-testid="hero-sub">
                  {r.netSpentToday ? <>You’ve spent {m(r.netSpentToday)} of today’s {m(r.dailyAllowance)}. </> : null}{usedUp && "Today’s money is used up. "}{r.allowanceFromTomorrow !== null && <>Tomorrow you’d have {m(r.allowanceFromTomorrow)}.</>}
                </p>
              )}
            </div>
            <div className="mt-6"><SmartBox safeToSpend={r.safeToSpend ?? 0} todayRemaining={r.todayRemaining ?? 0} remainingDays={r.remainingDays} tomorrow={r.allowanceFromTomorrow} currency={cur} usual={usual} /></div>
            <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2"><span><strong className="font-bold" data-testid="spendable-total">{m(r.safeToSpend)}</strong> left until {day(r.periodEnd)}</span>{breakdown}</div>
          </>
        )}
      </section>

      {/* the month */}
      <section aria-labelledby="cal" className="card col-span-2 flex flex-col lg:col-span-5">
        <SectionTitle id="cal" action={<span className="flex gap-3 text-muted"><span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-negative" />Bill</span><span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-positive" />Income</span></span>}>Your month</SectionTitle>
        <MonthCalendar linked days={d.days} today={d.today} allowance={r.dailyAllowance ?? 0} nextAllowance={r.allowanceFromTomorrow} currency={cur} />
      </section>

      {ready && r.unknownAmounts > 0 && <div className="col-span-2 lg:col-span-12"><Notice title="Estimate incomplete." testid="incomplete-estimate">{r.unknownAmounts} upcoming {r.unknownAmounts === 1 ? "item has" : "items have"} no amount, so today’s figure is optimistic. <Link href="/bills" className="font-semibold underline">Add the amounts</Link></Notice></div>}

      {/* tiles */}
      <Tile href="/insights" tone="ink" label="Spent this week" className="lg:col-span-3"><Figure>{m(d.spentWeek)}</Figure><p className="mt-1 text-sm text-white/70">{m(d.spentPeriod)} this period</p></Tile>
      <Tile href="/bills" label={next ? "Next bill" : "Bills"} className="lg:col-span-3">{next ? <><Figure>{next.amount ? m(next.amount) : "No amount"}</Figure><p className={`mt-1 truncate text-sm ${next.overdue ? "font-semibold text-negative" : "text-muted"}`}>{next.name}, {next.overdue ? "overdue" : relative(next.dueDate, d.today).toLowerCase()}</p></> : <><Figure>None due</Figure><p className="mt-1 text-sm text-muted">{has("bill") ? "Next two weeks are clear" : "Add rent and EMIs"}</p></>}</Tile>
      <Tile href={topCat?.id ? `/transactions?category=${topCat.id}&from=${r.periodStart}&to=${r.periodEnd}` : "/insights"} label="Most spent on" className="lg:col-span-3">{topCat ? <><span className="flex items-center gap-2.5"><span className="max-sm:hidden"><CategoryIcon name={topCat.name} color={topCat.color} size={36} /></span><span className="wide min-w-0 truncate text-xl font-bold sm:text-2xl">{topCat.name}</span></span><p className="mt-1.5 text-sm text-muted">{m(topCat.amount)} so far</p></> : <><Figure>Nothing yet</Figure><p className="mt-1 text-sm text-muted">Shows up as you spend</p></>}</Tile>
      <Tile href="/goals" label={goal ? goal.name : "Savings"} className="lg:col-span-3">{goal ? <><Figure>{m(goal.saved)}</Figure><div className="mt-3"><Progress value={goal.saved / goal.target_minor} label={`${goal.name} progress`} /></div></> : <><Figure>Start one</Figure><p className="mt-1 text-sm text-muted">An emergency fund is a good first goal</p></>}</Tile>

      {/* lists */}
      <section aria-labelledby="rec" className="card col-span-2 !px-2 lg:col-span-7">
        <div className="px-3"><SectionTitle id="rec" action={d.recent.length > 0 && <Link href="/transactions" className="link">See all</Link>}>Latest activity</SectionTitle></div>
        {d.recent.length === 0 ? <p className="px-3 pb-3 text-ink-2">Nothing yet. Type something like <strong className="font-semibold text-ink">250 swiggy</strong> above, or <Link href="/import" className="link">import a statement</Link>.</p> : (
          <ul>{d.recent.map((t) => {
            const c = t.category_id ? d.catMap.get(t.category_id) : undefined;
            return (
              <li key={t.id}><Link href={`/transactions/${t.id}`} className="flex min-h-16 items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors duration-150 hover:bg-raised">
                <CategoryIcon name={c?.name} color={c?.color} type={t.type} size={44} />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{payee(t.merchant) || t.description || c?.name || "Expense"}</span><span className="flex items-center gap-1.5 text-sm text-muted">{relative(t.txn_date, d.today)}{t.status !== "posted" && <Badge tone={t.status === "pending" ? "warn" : "muted"}>{t.status}</Badge>}</span></span>
                <Money minor={t.type === "expense" ? -t.amount_minor : t.amount_minor} currency={cur} sign={t.type !== "transfer"} tone={t.type !== "transfer"} className="text-lg font-bold" />
              </Link></li>
            );
          })}</ul>
        )}
      </section>
      <div className="col-span-2 space-y-3 md:space-y-4 lg:col-span-5">
        <section aria-labelledby="up" className="card">
          <SectionTitle id="up" action={<Link href="/bills" className="link">All bills</Link>}>Coming up</SectionTitle>
          {d.upcoming.length === 0 ? <p className="text-ink-2">Nothing due in the next two weeks</p> : (
            <ul className="space-y-4">{d.upcoming.slice(0, 5).map((o) => (
              <li key={o.key} className="flex items-center gap-3">
                <span aria-hidden className={`grid size-12 shrink-0 place-items-center rounded-2xl text-center leading-none ${o.overdue ? "bg-negative/14 text-negative" : "bg-raised"}`}><span><span className="tabular block text-lg font-bold">{Number(o.dueDate.slice(8))}</span><span className="text-xs">{day(o.dueDate).split(" ")[1]}</span></span></span>
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{o.name}</span><span className={`text-sm ${o.overdue ? "font-semibold text-negative" : "text-muted"}`}>{o.overdue ? `Overdue since ${day(o.dueDate)}` : relative(o.dueDate, d.today)}{o.kind === "income" && o.certainty === "expected" && ", not certain"}</span></span>
                {o.amount ? <Money minor={o.kind === "income" ? o.amount : -o.amount} sign currency={cur} tone className="font-bold" /> : <span className="text-sm text-caution">No amount</span>}
              </li>))}</ul>
          )}
        </section>
        {ready && steps.length > 0 && (
          <section aria-labelledby="setup" className="card !p-2"><h2 id="setup" className="px-3 pb-1 pt-3 text-xl font-bold">Make it more accurate</h2>
            <ul>{steps.map((s) => <li key={s.text}><Link href={s.href} className="flex min-h-12 items-center justify-between gap-3 rounded-2xl px-3 font-medium hover:bg-raised">{s.text}<ChevronRight size={18} className="shrink-0 text-muted" aria-hidden /></Link></li>)}</ul></section>
        )}
      </div>
    </div>
  );
}

const Figure = ({ children }: { children: ReactNode }) => <p className="wide text-[1.375rem] font-bold leading-tight sm:text-3xl">{children}</p>;
function Tile({ href, label, tone, className = "", children }: { href: string; label: string; tone?: "ink"; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={`group flex min-h-34 min-w-0 flex-col justify-between rounded-[1.75rem] p-4 transition-transform duration-200 ease-out active:scale-[0.98] sm:p-5 ${tone === "ink" ? "bg-dock text-white" : "bg-surface"} ${className}`}>
      <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{label}</span><ArrowUpRight size={18} strokeWidth={2} aria-hidden className="shrink-0 opacity-60 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></span>
      <span className="block min-w-0 pt-5">{children}</span>
    </Link>
  );
}
