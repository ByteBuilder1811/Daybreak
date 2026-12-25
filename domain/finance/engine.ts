/**
 * Authoritative financial engine. Pure: no I/O, no clock. Follows docs/FINANCIAL_SPEC.md.
 * All money is integer minor units (paise).
 */
import { addDays, budgetPeriod, daysInclusive, inRange, remainingDays as remDays, type LocalDate } from "./dates";
import type { Account, FinanceInput, Goal, Occurrence, Tx } from "./types";
import type { Minor } from "./money";

function assertInt(n: number, what: string) {
  if (!Number.isSafeInteger(n)) throw new Error(`${what} must be a safe integer (minor units), got ${n}`);
}

/** Active = not reversed and not superseded by a non-reversed replacement. */
export function activeTransactions(txs: Tx[]): Tx[] {
  const superseded = new Set<string>();
  for (const q of txs) if (q.status !== "reversed" && q.replacesPendingId) superseded.add(q.replacesPendingId);
  return txs.filter((t) => {
    assertInt(t.amount, `amount of ${t.id}`);
    return t.status !== "reversed" && !superseded.has(t.id);
  });
}

/** Signed effect of tx on account `a`. */
export function delta(tx: Tx, accountId: string): Minor {
  switch (tx.type) {
    case "expense": return tx.accountId === accountId ? -tx.amount : 0;
    case "income":
    case "refund":
    case "adjustment": return tx.accountId === accountId ? tx.amount : 0;
    case "transfer": return (tx.accountId === accountId ? -tx.amount : 0) + (tx.toAccountId === accountId ? tx.amount : 0);
  }
}

export function spendableAccounts(accounts: Account[], goals: Goal[]): Account[] {
  const separate = new Set(goals.filter((g) => g.trackedSeparately && g.accountId).map((g) => g.accountId!));
  return accounts.filter((a) => a.includeInSpendable && !a.archived && !separate.has(a.id));
}

export function accountBalance(a: Account, active: Tx[], today: LocalDate): Minor | null {
  if (a.openingBalance === null || a.openingAsOf === null) return null;
  let bal = a.openingBalance;
  for (const t of active) {
    const d = delta(t, a.id);
    if (d === 0) continue;
    if (t.status === "posted") { if (inRange(t.date, a.openingAsOf, today)) bal += d; }
    else if (t.status === "pending") { if (t.date >= a.openingAsOf && d < 0) bal += d; }
  }
  return bal;
}

const spNet = (t: Tx, sp: Set<string>): Minor => {
  let n = 0;
  for (const id of sp) n += delta(t, id);
  return n;
};

export type BillState = "unpaid" | "paid" | "skipped";
export function effectiveState(o: Occurrence, linked: Tx[]): BillState {
  if (o.state === "paid") return "paid";
  if (linked.some((t) => t.billOccurrenceKey === o.key)) return "paid";
  return o.state === "skipped" ? "skipped" : "unpaid";
}

export interface SafeToSpend {
  status: "ok" | "shortfall" | "needs_setup";
  reasons: string[];
  periodStart: LocalDate;
  periodEnd: LocalDate;
  remainingDays: number;
  availableNow: Minor | null;
  confirmedIncome: Minor | null;
  futureInflows: Minor | null;
  unpaidBills: Minor | null;
  futureOutflows: Minor | null;
  savingsReserve: Minor | null;
  safeToSpend: Minor | null;
  shortfall: Minor | null;
  dailyAllowance: Minor | null;
  remainder: Minor | null;
  netSpentToday: Minor | null;
  todayRemaining: Minor | null;
  allowanceFromTomorrow: Minor | null;
  expectedIncome: Minor | null;
  projectedEnd: Minor | null;
  projectedEndWithExpected: Minor | null;
  /** number of unpaid commitments whose amount is unknown and was counted as zero (estimate is optimistic) */
  unknownAmounts: number;
}

const floorDivMoney = (a: Minor, parts: number, unit: number) => Math.floor(a / (parts * unit)) * unit;

export function goalReserve(g: Goal, active: Tx[], sp: Set<string>, period: { start: LocalDate; end: LocalDate }): Minor {
  let contributed = 0;
  for (const t of active) {
    if (t.type !== "transfer" || t.goalId !== g.id || !inRange(t.date, period.start, period.end)) continue;
    if (sp.has(t.accountId) && t.toAccountId && t.toAccountId === g.accountId && !sp.has(t.toAccountId)) contributed += t.amount;
  }
  return Math.max(0, g.plannedPerPeriod - contributed);
}

export function computeSafeToSpend(input: FinanceInput): SafeToSpend {
  const { today, accounts, goals } = input;
  const unit = input.unit ?? 100;
  const period = budgetPeriod(today, input.startDay);
  const rem = remDays(today, period.end);
  const nulls = {
    availableNow: null, confirmedIncome: null, futureInflows: null, unpaidBills: null, futureOutflows: null,
    savingsReserve: null, safeToSpend: null, shortfall: null, dailyAllowance: null, remainder: null,
    netSpentToday: null, todayRemaining: null, allowanceFromTomorrow: null, expectedIncome: null,
    projectedEnd: null, projectedEndWithExpected: null,
    unknownAmounts: input.unknownAmounts ?? 0,
  };
  const base = { periodStart: period.start, periodEnd: period.end, remainingDays: rem };

  const spAccts = spendableAccounts(accounts, goals);
  const reasons: string[] = [];
  if (spAccts.length === 0) reasons.push("Add a spendable account to get started.");
  for (const a of spAccts) {
    if (a.openingBalance === null || a.openingAsOf === null) reasons.push(`Set the starting balance for “${a.name}”.`);
    else if (a.openingAsOf > today) reasons.push(`The balance date for “${a.name}” is in the future.`);
  }
  if (reasons.length) return { status: "needs_setup", reasons, ...base, ...nulls };

  const sp = new Set(spAccts.map((a) => a.id));
  const active = activeTransactions(input.transactions);
  const availableNow = spAccts.reduce((s, a) => s + accountBalance(a, active, today)!, 0);

  const received = new Set(
    active.filter((t) => t.status === "posted" && t.date <= today && t.incomeOccurrenceKey).map((t) => t.incomeOccurrenceKey!),
  );
  const linkedIncome = new Set(active.filter((t) => t.incomeOccurrenceKey).map((t) => t.incomeOccurrenceKey!));
  let confirmedIncome = 0, expectedIncome = 0;
  for (const o of input.incomeOccurrences) {
    if (o.state === "skipped" || received.has(o.key)) continue;
    const upcoming = inRange(o.dueDate, today, period.end);
    if (o.certainty === "confirmed") {
      if (upcoming || (linkedIncome.has(o.key) && o.dueDate <= period.end)) confirmedIncome += o.amount;
    } else if (upcoming) expectedIncome += o.amount;
  }

  let unpaidBills = 0;
  for (const o of input.billOccurrences)
    if (o.dueDate <= period.end && effectiveState(o, active) === "unpaid") unpaidBills += o.amount;

  let futureOutflows = 0, futureInflows = 0;
  for (const t of active) {
    if (t.status !== "posted" || !(t.date > today && t.date <= period.end)) continue;
    const n = spNet(t, sp);
    if (n < 0) futureOutflows += -n;
    else if (n > 0 && !t.incomeOccurrenceKey) futureInflows += n;
  }

  const reserveOf = (g: Goal) => goalReserve(g, active, sp, period);
  const savingsReserve = goals.reduce((s, g) => s + reserveOf(g), 0);
  const reserveTracked = goals.filter((g) => g.trackedSeparately).reduce((s, g) => s + reserveOf(g), 0);

  const S = availableNow + confirmedIncome + futureInflows - unpaidBills - futureOutflows - savingsReserve;

  let netSpentToday = 0;
  for (const t of active) {
    if (t.date !== today || !sp.has(t.accountId)) continue;
    if (t.type === "expense" && !t.billOccurrenceKey) netSpentToday += t.amount;
    else if (t.type === "refund" && t.status === "posted") netSpentToday -= t.amount;
  }
  const Sstart = S + netSpentToday;

  const projectedEnd = availableNow + confirmedIncome + futureInflows - unpaidBills - futureOutflows - reserveTracked;
  const common = {
    reasons: [] as string[], ...base, availableNow, confirmedIncome, futureInflows, unpaidBills, futureOutflows,
    savingsReserve, safeToSpend: S, netSpentToday, expectedIncome, projectedEnd,
    projectedEndWithExpected: projectedEnd + expectedIncome,
    unknownAmounts: input.unknownAmounts ?? 0,
  };
  if (S < 0) {
    return { ...common, status: "shortfall", shortfall: -S, dailyAllowance: 0, remainder: 0, todayRemaining: 0, allowanceFromTomorrow: null };
  }
  const daily = Math.max(0, floorDivMoney(Sstart, rem, unit));
  return {
    ...common, status: "ok", shortfall: 0, dailyAllowance: daily, remainder: Math.max(0, Sstart - daily * rem),
    // never more than the total still spendable (a large refund today must not inflate today's room)
    todayRemaining: Math.min(Math.max(0, daily - netSpentToday), S),
    allowanceFromTomorrow: rem > 1 ? floorDivMoney(S, rem - 1, unit) : null,
  };
}

/**
 * What was left to spend after each entry: the same calculation, run again without the entries that came later.
 * `idsNewestFirst` are transaction ids. A shortfall shows as a negative number; before setup there is no answer.
 */
export function leftAfterEach(input: FinanceInput, idsNewestFirst: string[]): (Minor | null)[] {
  const later = new Set<string>();
  return idsNewestFirst.map((id) => {
    const left = computeSafeToSpend({ ...input, transactions: input.transactions.filter((t) => !later.has(t.id)) }).safeToSpend;
    later.add(id);
    return left;
  });
}

// ---------- reporting (same classification as the dashboard) ----------
export interface PeriodSummary {
  from: LocalDate;
  to: LocalDate;
  income: Minor;
  spending: Minor; // expenses minus refunds
  byCategory: Map<string | null, Minor>;
  daily: Map<LocalDate, Minor>; // net spending per day
}

export function summarize(txs: Tx[], from: LocalDate, to: LocalDate): PeriodSummary {
  const active = activeTransactions(txs);
  const byId = new Map(txs.map((t) => [t.id, t]));
  const byCategory = new Map<string | null, Minor>();
  const daily = new Map<LocalDate, Minor>();
  let income = 0, spending = 0;
  for (const t of active) {
    if (!inRange(t.date, from, to)) continue;
    if (t.type === "income") { if (t.status === "posted") income += t.amount; continue; }
    if (t.type !== "expense" && t.type !== "refund") continue; // transfers & adjustments excluded
    const sign = t.type === "expense" ? 1 : -1;
    const cat = t.categoryId ?? (t.originalTransactionId ? byId.get(t.originalTransactionId)?.categoryId ?? null : null);
    spending += sign * t.amount;
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + sign * t.amount);
    daily.set(t.date, (daily.get(t.date) ?? 0) + sign * t.amount);
  }
  return { from, to, income, spending, byCategory, daily };
}

export const periodProgress = (today: LocalDate, start: LocalDate, end: LocalDate) =>
  Math.min(1, Math.max(0, daysInclusive(start, today) / daysInclusive(start, end)));
export { addDays };
