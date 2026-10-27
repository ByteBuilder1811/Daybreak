import "server-only";
import type { Tx as DbTx } from "./db";
import { addDays, budgetPeriod, generateOccurrences, occurrenceKey, toLocalDate, type LocalDate } from "@/domain/finance/dates";
import type { Account, FinanceInput, Goal, Occurrence, Tx } from "@/domain/finance/types";
import { unitOf } from "@/domain/finance/money";

export interface Profile {
  user_id: string; display_name: string | null; currency: string; timezone: string; budget_start_day: number;
  onboarding_step: number; onboarding_done: boolean; ai_enabled: boolean; review_mode: "instant" | "daily" | "off";
}

export async function getProfile(tx: DbTx, userId: string): Promise<Profile> {
  const rows = await tx.query<Profile>("SELECT * FROM profiles WHERE user_id=$1", [userId]);
  if (!rows[0]) throw new Error("profile missing");
  return rows[0];
}

export const todayFor = (p: Pick<Profile, "timezone">, now = new Date()): LocalDate => toLocalDate(now, p.timezone);

interface ScheduleRow {
  id: string; kind: "bill" | "income"; name: string; amount_minor: number | null; frequency: string;
  anchor_date: string; created_on: string; end_date: string | null; confirmed: boolean; active: boolean;
  category_id: string | null; account_id: string | null; is_estimate: boolean;
}

/** Idempotently materialise occurrences through the end of the *next* budget period. */
export async function ensureOccurrences(tx: DbTx, userId: string, p: Profile, today: LocalDate) {
  const cur = budgetPeriod(today, p.budget_start_day);
  const horizon = budgetPeriod(addDays(cur.end, 1), p.budget_start_day).end;
  const schedules = await tx.query<ScheduleRow>("SELECT * FROM schedules WHERE active");
  for (const s of schedules) {
    const from = s.anchor_date > s.created_on ? s.anchor_date : s.created_on;
    const dates = generateOccurrences(
      { freq: s.frequency as never, anchor: s.anchor_date, until: s.end_date }, from, horizon,
    );
    for (const d of dates) {
      await tx.query(
        `INSERT INTO schedule_occurrences(user_id, schedule_id, nominal_date, due_date, amount_minor)
         VALUES ($1,$2,$3,$3,$4) ON CONFLICT (schedule_id, nominal_date) DO NOTHING`,
        [userId, s.id, d, s.amount_minor],
      );
    }
  }
}

export interface Assumption { text: string }
export interface Loaded {
  input: FinanceInput;
  assumptions: Assumption[];
  schedules: ScheduleRow[];
  names: Map<string, string>;
}

export async function loadFinance(tx: DbTx, userId: string, p: Profile, today: LocalDate): Promise<Loaded> {
  await ensureOccurrences(tx, userId, p, today);
  const [acc, txs, goals, occ, schedules] = await Promise.all([
    tx.query<Record<string, unknown>>("SELECT * FROM accounts"),
    tx.query<Record<string, unknown>>("SELECT * FROM transactions"),
    tx.query<Record<string, unknown>>("SELECT * FROM savings_goals WHERE NOT archived"),
    tx.query<Record<string, unknown>>("SELECT * FROM schedule_occurrences"),
    tx.query<ScheduleRow>("SELECT * FROM schedules"),
  ]);
  const sched = new Map(schedules.map((s) => [s.id, s]));
  const assumptions: Assumption[] = [];
  let unknownAmounts = 0;
  const keyByTxn = new Map<string, { bill?: string; income?: string }>();
  const billOccurrences: Occurrence[] = [];
  const incomeOccurrences: FinanceInput["incomeOccurrences"] = [];
  for (const o of occ) {
    const s = sched.get(o.schedule_id as string);
    if (!s) continue;
    const key = occurrenceKey(s.kind, s.id, o.nominal_date as string);
    const txnId = o.txn_id as string | null;
    if (txnId) keyByTxn.set(txnId, { ...(s.kind === "bill" ? { bill: key } : { income: key }) });
    // cancelled schedules keep their already-overdue unpaid occurrences (future ones were removed on cancel)
    if (!s.active && !(o.status === "unpaid" && !txnId)) continue;
    let amount = o.amount_minor as number | null;
    if (amount === null) {
      if (o.status === "unpaid") unknownAmounts += 1;
      if (o.status === "unpaid") assumptions.push({ text: `“${s.name}” (${o.due_date}) has no amount, so it is counted as zero.` });
      amount = 0;
    }
    // A paid occurrence backed by a transaction derives its state from that transaction (so reversals revert it)
    const state: Occurrence["state"] = o.status === "skipped" ? "skipped" : o.status === "paid" && !txnId ? "paid" : "unpaid";
    const base: Occurrence = { key, seriesId: s.id, dueDate: o.due_date as string, amount, state };
    if (s.kind === "bill") billOccurrences.push(base);
    else incomeOccurrences.push({ ...base, certainty: s.confirmed ? "confirmed" : "expected" });
  }
  const accounts: Account[] = acc.map((a) => ({
    id: a.id as string, name: a.name as string, kind: a.kind as Account["kind"],
    openingBalance: a.opening_balance_minor as number | null, openingAsOf: a.opening_as_of as string | null,
    includeInSpendable: a.include_in_spendable as boolean, archived: a.archived as boolean,
  }));
  const transactions: Tx[] = txs.map((t) => {
    const k = keyByTxn.get(t.id as string);
    return {
      id: t.id as string, accountId: t.account_id as string, toAccountId: t.transfer_account_id as string | null,
      type: t.type as Tx["type"], amount: t.type === "adjustment" ? (t.amount_minor as number) * (t.direction as number) : (t.amount_minor as number),
      date: t.txn_date as string, status: t.status as Tx["status"], categoryId: t.category_id as string | null,
      replacesPendingId: t.replaces_pending_id as string | null, billOccurrenceKey: k?.bill ?? null,
      incomeOccurrenceKey: k?.income ?? null, goalId: t.goal_id as string | null, originalTransactionId: t.refund_of_id as string | null,
    };
  });
  const goalList: Goal[] = goals.map((g) => ({
    id: g.id as string, accountId: g.account_id as string | null, trackedSeparately: g.tracked_separately as boolean,
    plannedPerPeriod: g.planned_per_period_minor as number,
  }));
  return {
    input: { today, startDay: p.budget_start_day, accounts, transactions, goals: goalList, billOccurrences, incomeOccurrences, unit: unitOf(p.currency), unknownAmounts },
    assumptions, schedules, names: new Map(schedules.map((s) => [s.id, s.name])),
  };
}
