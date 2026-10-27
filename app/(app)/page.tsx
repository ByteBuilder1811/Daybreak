import Link from "next/link";
import { ArrowDownCircle, ArrowUpCircle, CalendarClock, Plus, Upload } from "lucide-react";
import { withPage } from "@/server/page";
import { buildDashboard } from "@/server/dashboard";
import { Badge, CategoryDot, Empty, Money, Progress } from "@/components/ui";
import { formatMoney } from "@/domain/finance/money";
import { AllowanceRing, ShareBar, WeekBars } from "@/components/charts";

export const dynamic = "force-dynamic";

const fmtDate = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function Dashboard() {
  const { d, cur, name } = await withPage(async (c) => ({ d: await buildDashboard(c), cur: c.profile.currency, name: c.profile.display_name }));
  const { r } = d;
  const hasBill = d.l.schedules.some((s) => s.kind === "bill" && s.active), hasIncome = d.l.schedules.some((s) => s.kind === "income" && s.active);
  const steps = [
    { ok: d.l.input.accounts.some((a) => a.openingBalance !== null), next: "Add your starting balance.", href: "/accounts" },
    { ok: hasIncome, next: "Add your income so we can count what’s coming.", href: "/bills" },
    { ok: hasBill, next: "Add your bills so they’re set aside from your allowance.", href: "/bills" },
    { ok: d.goalRows.length > 0, next: "Create a savings goal (optional).", href: "/goals" },
  ];
  const pending = steps.find((x) => !x.ok);
  const setup = { done: steps.filter((x) => x.ok).length, total: steps.length, next: pending?.next ?? "", href: pending?.href ?? "/" };
  const m = (v: number | null, sign = false) => <Money minor={v} currency={cur} sign={sign} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{name ? `Hi ${name} · ` : ""}{fmtDate(d.today)} · budget period {fmtDate(r.periodStart)} – {fmtDate(r.periodEnd)}</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/transactions/new?type=expense" className="btn-primary"><Plus size={16} /> Expense</Link>
          <Link href="/transactions/new?type=income" className="btn-ghost"><ArrowDownCircle size={16} /> Income</Link>
          <Link href="/bills" className="btn-ghost"><CalendarClock size={16} /> Bills</Link>
          <Link href="/import" className="btn-ghost"><Upload size={16} /> Import</Link>
        </div>
      </div>

      {d.pendingReview > 0 && (
        <section className="card flex flex-wrap items-center justify-between gap-3 border-lime/40 animate-in" aria-label="Transactions to review" data-testid="review-card-dash">
          <div><p className="font-medium">{d.pendingReview} new transaction{d.pendingReview === 1 ? "" : "s"} to label</p>
            <p className="text-sm text-muted">Captured from your bank alerts — tell us what they were for.</p></div>
          <Link href="/review" className="btn-primary">Review</Link>
        </section>
      )}

      {setup.done < setup.total && r.status !== "needs_setup" && (
        <section className="card flex flex-wrap items-center justify-between gap-3 border-forest-700 animate-in" aria-label="Finish setting up">
          <div className="min-w-0"><p className="font-medium">Finish setting up ({setup.done}/{setup.total})</p>
            <p className="text-sm text-muted">{setup.next}</p></div>
          <Link href={setup.href} className="btn-ghost">Continue</Link>
        </section>
      )}

      {r.status === "needs_setup" ? (
        <section className="card-green" aria-labelledby="hero">
          <h1 id="hero" className="font-display text-3xl">Let’s set up your starting point</h1>
          <p className="mt-2 text-sm text-cream/80">We can’t tell you what’s safe to spend until we know your balance — we won’t guess it as zero.</p>
          <ul className="mt-4 list-disc space-y-1 pl-5 text-sm">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
          <Link href="/accounts" className="btn-primary mt-5">Set starting balance</Link>
        </section>
      ) : (
        <section className="card-green hero-glow animate-in" aria-labelledby="hero">
          <p id="hero" className="relative text-xs font-medium uppercase tracking-widest text-mint">Safe to spend today</p>
          <p className={`relative mt-2 font-display text-[clamp(2.25rem,12vw,3.5rem)] leading-none tracking-tight sm:text-7xl ${r.status === "shortfall" ? "text-danger" : "text-lime"}`} data-testid="hero-amount">
            <Money minor={r.status === "shortfall" ? 0 : r.todayRemaining} currency={cur} compact />
          </p>
          <div className="relative mt-4 flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-2">
              {r.status === "shortfall" ? <Badge tone="danger">Shortfall this period</Badge>
                : (r.todayRemaining ?? 0) === 0 && (r.dailyAllowance ?? 0) > 0 ? <Badge tone="warn">Today’s allowance used</Badge>
                : <Badge tone="ok">On track</Badge>}
              {r.status !== "shortfall" && (
                <div data-testid="hero-sub">
                  <p className="text-sm text-cream/80">
                    Daily allowance <strong className="text-cream">{m(r.dailyAllowance)}</strong> for {r.remainingDays} day{r.remainingDays === 1 ? "" : "s"} (including today){r.netSpentToday ? <> · spent today {m(r.netSpentToday)}</> : null}
                    {r.allowanceFromTomorrow !== null && <> · from tomorrow {m(r.allowanceFromTomorrow)}/day</>}
                  </p>
                  {(r.remainder ?? 0) > 0 && <p className="mt-1 text-xs text-muted">{m(r.remainder)} of rounding remainder stays unallocated.</p>}
                </div>
              )}
            </div>
            {r.status === "ok" && (r.dailyAllowance ?? 0) > 0 && (
              <AllowanceRing fraction={(r.todayRemaining ?? 0) / r.dailyAllowance!} label={`${formatMoney(r.todayRemaining ?? 0, cur)} of today’s ${formatMoney(r.dailyAllowance!, cur)} allowance left`} tone={(r.todayRemaining ?? 0) === 0 ? "warn" : "lime"} />
            )}
          </div>
          {r.status === "shortfall" && (
            <p className="relative mt-4 rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm text-danger" role="status" data-testid="shortfall">
              You’re <strong>{m(r.shortfall)}</strong> short for this period once bills, savings and upcoming payments are covered. Review your commitments below.
            </p>
          )}
          <div className="relative mt-5"><Progress value={d.progress} label="Budget period progress" /></div>
          <p className="relative mt-2 text-xs text-muted">{Math.round(d.progress * 100)}% of the period has passed. This is a budgeting estimate, not financial advice.</p>
        </section>
      )}

      {r.status !== "needs_setup" && r.unknownAmounts > 0 && (
        <div className="rounded-2xl border border-warn/50 bg-warn/10 p-4 text-sm text-warn" role="status" data-testid="incomplete-estimate">
          <strong>Estimate incomplete:</strong> {r.unknownAmounts} upcoming bill{r.unknownAmounts === 1 ? " has" : "s have"} no amount, so the allowance above is optimistic. <Link href="/bills" className="underline">Add the amounts</Link>.
        </div>
      )}

      {d.l.assumptions.length > 0 && (
        <div className="card border-warn/40 text-sm" role="note">
          <p className="mb-1 font-medium text-warn">Assumptions in this estimate</p>
          <ul className="list-disc pl-5 text-muted">{d.l.assumptions.slice(0, 5).map((a) => <li key={a.text}>{a.text}</li>)}</ul>
        </div>
      )}

      {r.status !== "needs_setup" && (
        <section className="card" aria-labelledby="calc">
          <h2 id="calc" className="mb-3 font-medium">How we got there</h2>
          <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
            {([
              ["Available funds now (actual)", r.availableNow, "+"],
              ["Confirmed income still to arrive", r.confirmedIncome, "+"],
              ["Future-dated money in", r.futureInflows, "+"],
              ["Unpaid bills (incl. overdue)", r.unpaidBills, "−"],
              ["Future-dated payments", r.futureOutflows, "−"],
              ["Savings still to set aside", r.savingsReserve, "−"],
            ] as const).map(([label, v, s]) => (
              <div key={label} className="flex justify-between gap-4 border-b border-line/60 py-1.5">
                <dt className="text-muted">{s} {label}</dt><dd className="font-medium">{m(v)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 py-1.5 sm:col-span-2"><dt className="font-medium">= Spendable until {fmtDate(r.periodEnd)}</dt><dd className="font-semibold text-lime" data-testid="spendable-total">{m(r.safeToSpend)}</dd></div>
          </dl>
          <div className="mt-4 grid gap-3 rounded-xl bg-ink-900 p-3 text-sm sm:grid-cols-2">
            <div><p className="text-xs uppercase text-muted">Projected balance on {fmtDate(r.periodEnd)} (estimate)</p><p className="mt-1 text-lg">{m(r.projectedEnd)}</p><p className="text-xs text-muted">if you spend nothing more</p></div>
            <div><p className="text-xs uppercase text-muted">…including uncertain income</p><p className="mt-1 text-lg">{m(r.projectedEndWithExpected)}</p><p className="text-xs text-muted">{(r.expectedIncome ?? 0) > 0 ? `${formatMoney(r.expectedIncome!, cur)} not guaranteed` : "none expected"}</p></div>
          </div>
        </section>
      )}

      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {([["Today", d.spentToday], ["This week", d.spentWeek], ["This period", d.spentPeriod]] as const).map(([label, v]) => (
          <div key={label} className="card animate-in !p-3 sm:!p-5"><p className="text-[10px] uppercase leading-tight tracking-wide text-muted sm:text-xs">Spent · {label}</p><p className="mt-1 truncate text-base sm:text-2xl">{m(v)}</p></div>
        ))}
      </div>

      <section className="card animate-in" aria-labelledby="wk">
        <h2 id="wk" className="mb-4 font-medium">Last 7 days</h2>
        <WeekBars currency={cur} allowance={r.status === "ok" ? r.dailyAllowance : null}
          days={d.week7.map((x) => ({ label: new Date(x.date + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" }).slice(0, 2), value: x.value, today: x.today }))} />
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="card" aria-labelledby="inc">
          <h2 id="inc" className="mb-3 font-medium">Income this period</h2>
          <p className="text-2xl">{m(d.incomeReceived)} <span className="text-sm text-muted">received</span></p>
          <p className="mt-1 text-sm text-muted">{d.incomeExpectedTotal > 0 ? <>{m(d.incomeExpectedTotal)} confirmed expected in total</> : "No expected income scheduled."}</p>
        </section>
        <section className="card" aria-labelledby="sav">
          <h2 id="sav" className="mb-3 font-medium">Savings progress</h2>
          {d.goalRows.length === 0 ? <p className="text-sm text-muted">No goals yet. <Link href="/goals" className="text-lime underline">Create one</Link></p> : (
            <ul className="space-y-3">{d.goalRows.map((g) => (
              <li key={g.id}><div className="mb-1 flex justify-between text-sm"><span>{g.name}</span><span className="text-muted">{m(g.saved)} / {m(g.target_minor)}</span></div><Progress value={g.saved / g.target_minor} label={`${g.name} progress`} /></li>
            ))}</ul>
          )}
        </section>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="card" aria-labelledby="up">
          <h2 id="up" className="mb-3 font-medium">Coming up (14 days)</h2>
          {d.upcoming.length === 0 ? <Empty title="Nothing due soon">Add bills in <Link href="/bills" className="text-lime underline">Bills & income</Link>.</Empty> : (
            <ul className="divide-y divide-line/60">{d.upcoming.map((o) => (
              <li key={o.key} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="flex items-center gap-2">{o.kind === "bill" ? <ArrowUpCircle size={16} className="text-warn" aria-hidden /> : <ArrowDownCircle size={16} className="text-mint" aria-hidden />}{o.name}
                  {o.overdue ? <Badge tone="danger">overdue</Badge> : <span className="text-xs text-muted">{fmtDate(o.dueDate)}</span>}{o.kind === "income" && o.certainty === "expected" && <Badge tone="warn">uncertain</Badge>}</span>
                <Money minor={o.amount} currency={cur} />
              </li>
            ))}</ul>
          )}
        </section>
        <section className="card" aria-labelledby="cat">
          <h2 id="cat" className="mb-3 font-medium">Spending by category</h2>
          {d.byCategory.length === 0 ? <p className="text-sm text-muted">No spending yet this period.</p> : (
            <>
              <ShareBar parts={d.byCategory} />
              <ul className="mt-4 space-y-2">{d.byCategory.slice(0, 6).map((c) => (
                <li key={c.id ?? "none"} className="flex items-center justify-between text-sm"><span className="flex items-center gap-2"><CategoryDot color={c.color} />{c.name}<span className="text-xs text-muted">{Math.round((c.amount / d.spentPeriod) * 100)}%</span></span><Money minor={c.amount} currency={cur} /></li>
              ))}</ul>
            </>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="rec">
        <div className="mb-3 flex items-center justify-between"><h2 id="rec" className="font-medium">Recent transactions</h2><Link href="/transactions" className="text-sm text-lime underline">View all</Link></div>
        {d.recent.length === 0 ? <Empty title="No transactions yet">Add an expense or import a CSV statement.</Empty> : (
          <ul className="divide-y divide-line/60">{d.recent.map((t) => (
            <li key={t.id}><Link href={`/transactions/${t.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-lime">
              <span className="flex min-w-0 items-center gap-2"><CategoryDot color={t.category_id ? d.catMap.get(t.category_id)?.color : undefined} /><span className="truncate">{t.merchant || t.description || t.type}</span>
                {t.status !== "posted" && <Badge tone={t.status === "pending" ? "warn" : "muted"}>{t.status}</Badge>}</span>
              <span className="flex shrink-0 items-center gap-3"><span className="text-xs text-muted">{fmtDate(t.txn_date)}</span>
                <Money minor={t.type === "expense" ? -t.amount_minor : t.type === "transfer" ? t.amount_minor : t.amount_minor} currency={cur} sign={t.type !== "transfer"} tone={t.type !== "transfer"} /></span>
            </Link></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
