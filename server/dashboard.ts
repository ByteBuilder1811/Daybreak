import "server-only";
import type { PageCtx } from "./page";
import { loadFinance } from "./data";
import { activeTransactions, computeSafeToSpend, effectiveState, leftAfterEach, periodProgress, summarize } from "@/domain/finance/engine";
import { addDays, dayNumber, daysInclusive, inRange } from "@/domain/finance/dates";

export interface Category { id: string; name: string; color: string }

export async function getCategories(c: PageCtx): Promise<Category[]> {
  return c.tx.query<Category>("SELECT id, name, color FROM categories ORDER BY name");
}

export async function buildDashboard(c: PageCtx) {
  const l = await loadFinance(c.tx, c.uid, c.profile, c.today);
  const r = computeSafeToSpend(l.input);
  const cats = await getCategories(c);
  const catMap = new Map(cats.map((x) => [x.id, x]));
  const { transactions: txs, today } = l.input;
  const dow = (dayNumber(today) + 4) % 7; // 0 = Sunday
  const weekStart = addDays(today, -((dow + 6) % 7)); // Monday
  const day = summarize(txs, today, today);
  const week = summarize(txs, weekStart, today);
  const period = summarize(txs, r.periodStart, r.periodEnd);
  const active = activeTransactions(txs);

  const open = [...l.input.billOccurrences.map((o) => ({ ...o, kind: "bill" as const })), ...l.input.incomeOccurrences.map((o) => ({ ...o, kind: "income" as const }))]
    .filter((o) => (o.kind === "bill" ? effectiveState(o, active) === "unpaid" : o.state === "unpaid"))
    .filter((o) => o.kind === "bill" || !active.some((t) => t.incomeOccurrenceKey === o.key && t.status === "posted"))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((o) => ({ ...o, name: l.names.get(o.seriesId) ?? "", overdue: o.dueDate < today }));
  const upcoming = open.filter((o) => o.dueDate <= addDays(today, 14));
  const days = Array.from({ length: daysInclusive(r.periodStart, r.periodEnd) }, (_, i) => {
    const date = addDays(r.periodStart, i);
    // overdue bills are still owed, so they show on today rather than hiding in the past
    const due = open.filter((o) => (o.overdue && o.kind === "bill" ? date === today : o.dueDate === date)).map((o) => ({ name: o.name, amount: o.amount, income: o.kind === "income" }));
    return { date, spent: Math.max(0, period.daily.get(date) ?? 0), due };
  });

  const expectedReceived = l.input.incomeOccurrences.filter((o) => inRange(o.dueDate, r.periodStart, r.periodEnd));
  const incomeExpectedTotal = expectedReceived.filter((o) => o.certainty === "confirmed").reduce((s, o) => s + o.amount, 0);

  const goalRows = await c.tx.query<{ id: string; name: string; target_minor: number; planned_per_period_minor: number; account_id: string | null; tracked_separately: boolean; saved: number }>(
    `SELECT g.id, g.name, g.target_minor, g.planned_per_period_minor, g.account_id, g.tracked_separately,
       COALESCE((SELECT sum(t.amount_minor) FROM transactions t WHERE t.goal_id=g.id AND t.type='transfer' AND t.status<>'reversed' AND t.txn_date <= $1),0)::bigint AS saved
     FROM savings_goals g WHERE NOT g.archived ORDER BY g.created_at`, [today],
  );
  const recent = await c.tx.query<{ id: string; type: string; status: string; amount_minor: number; txn_date: string; description: string; merchant: string | null; category_id: string | null; account_id: string }>(
    "SELECT id,account_id,type,status,amount_minor,txn_date,description,merchant,category_id FROM transactions ORDER BY txn_date DESC, created_at DESC LIMIT 10",
  );
  // only this period: earlier entries were made against a different plan
  const running = leftAfterEach(l.input, recent.map((t) => t.id));
  // dated before the account's starting balance: that balance already includes it, so it changed nothing here
  const opened = new Map(l.input.accounts.map((a) => [a.id, a.openingAsOf]));
  const inBalance = recent.map((t) => t.txn_date < (opened.get(t.account_id) ?? ""));
  const left = recent.map((t, i) => (t.txn_date >= r.periodStart && !inBalance[i] ? running[i]! : null));
  const byCategory = [...period.byCategory.entries()].filter(([, v]) => v > 0).map(([id, v]) => ({ id, name: id ? catMap.get(id)?.name ?? "Other" : "Uncategorised", color: id ? catMap.get(id)?.color ?? "#94a3b8" : "#94a3b8", amount: v })).sort((a, b) => b.amount - a.amount);

  const pendingReview = (await c.tx.query<{ n: number }>("SELECT count(*)::int AS n FROM transactions WHERE needs_review AND status <> 'reversed'"))[0]!.n;
  return {
    pendingReview, r, l, spentToday: day.spending, spentWeek: week.spending, spentPeriod: period.spending, incomeReceived: period.income,
    days, incomeExpectedTotal, upcoming, goalRows, recent, left, inBalance, byCategory, catMap,
    progress: periodProgress(today, r.periodStart, r.periodEnd), today,
  };
}
