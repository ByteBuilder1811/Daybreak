import { describe, expect, it } from "vitest";
import { computeSafeToSpend, leftAfterEach, summarize } from "@/domain/finance/engine";
import { budgetPeriod, generateOccurrences, remainingDays, toLocalDate, addDays, daysInclusive } from "@/domain/finance/dates";
import type { Account, FinanceInput, Goal, Occurrence, Tx } from "@/domain/finance/types";

const acct = (o: Partial<Account> = {}): Account => ({
  id: "A", name: "A", kind: "bank", openingBalance: 1_000_000, openingAsOf: "2026-10-01", includeInSpendable: true, archived: false, ...o,
});
let n = 0;
const tx = (o: Partial<Tx> & Pick<Tx, "type" | "amount" | "date">): Tx => ({
  id: `t${++n}`, accountId: "A", status: "posted", ...o,
});
const input = (o: Partial<FinanceInput> = {}): FinanceInput => ({
  today: "2026-10-22", startDay: 1, accounts: [acct()], transactions: [], goals: [], billOccurrences: [], incomeOccurrences: [], ...o,
});
const bill = (amount: number, dueDate: string, state: Occurrence["state"] = "unpaid", id = "b1"): Occurrence => ({
  key: `bill:${id}:${dueDate}`, seriesId: id, dueDate, amount, state,
});
const inc = (amount: number, dueDate: string, certainty: "confirmed" | "expected") => ({
  key: `income:i1:${dueDate}`, seriesId: "i1", dueDate, amount, state: "unpaid" as const, certainty,
});
const goal = (o: Partial<Goal> = {}): Goal => ({ id: "G", accountId: "GA", trackedSeparately: true, plannedPerPeriod: 500_000, ...o });
const gacct = (o: Partial<Account> = {}) => acct({ id: "GA", name: "Savings", kind: "savings", openingBalance: 0, includeInSpendable: false, ...o });

describe("safe-to-spend (spec §8)", () => {
  it("1 base", () => {
    const r = computeSafeToSpend(input());
    expect(r).toMatchObject({ status: "ok", availableNow: 1_000_000, safeToSpend: 1_000_000, dailyAllowance: 100_000, remainder: 0, remainingDays: 10 });
  });
  it("2 posted expense", () => {
    const r = computeSafeToSpend(input({ transactions: [tx({ type: "expense", amount: 200_000, date: "2026-10-10" })] }));
    expect(r).toMatchObject({ availableNow: 800_000, safeToSpend: 800_000, dailyAllowance: 80_000 });
  });
  it("3 pending expense counts once", () => {
    const r = computeSafeToSpend(input({ transactions: [tx({ type: "expense", amount: 50_000, date: "2026-10-21", status: "pending" })] }));
    expect(r.availableNow).toBe(950_000);
    expect(r.safeToSpend).toBe(950_000);
  });
  it("4 pending superseded by new posted row is not double counted", () => {
    const p = tx({ id: "P", type: "expense", amount: 50_000, date: "2026-10-21", status: "pending" });
    const q = tx({ id: "Q", type: "expense", amount: 50_000, date: "2026-10-22", replacesPendingId: "P" });
    const r = computeSafeToSpend(input({ transactions: [p, q] }));
    expect(r).toMatchObject({ availableNow: 950_000, netSpentToday: 50_000, dailyAllowance: 100_000, todayRemaining: 50_000 });
  });
  it("5 pending updated to posted in place", () => {
    const r = computeSafeToSpend(input({ transactions: [tx({ type: "expense", amount: 50_000, date: "2026-10-21" })] }));
    expect(r.availableNow).toBe(950_000);
  });
  it("6 reversed ignored; 7 pending income ignored", () => {
    const r = computeSafeToSpend(input({ transactions: [
      tx({ type: "expense", amount: 50_000, date: "2026-10-21", status: "reversed" }),
      tx({ type: "income", amount: 30_000, date: "2026-10-21", status: "pending" }),
    ] }));
    expect(r.availableNow).toBe(1_000_000);
  });
  it("8 transfer within spendable nets to zero", () => {
    const r = computeSafeToSpend(input({
      accounts: [acct(), acct({ id: "B", openingBalance: 0 })],
      transactions: [tx({ type: "transfer", amount: 300_000, date: "2026-10-05", toAccountId: "B" })],
    }));
    expect(r.availableNow).toBe(1_000_000);
    expect(r.safeToSpend).toBe(1_000_000);
    expect(r.netSpentToday).toBe(0);
  });
  it("9 tracked-separately goal: actual contribution reduces reserve", () => {
    const r = computeSafeToSpend(input({
      accounts: [acct(), gacct()], goals: [goal()],
      transactions: [tx({ type: "transfer", amount: 300_000, date: "2026-10-05", toAccountId: "GA", goalId: "G" })],
    }));
    expect(r).toMatchObject({ availableNow: 700_000, savingsReserve: 200_000, safeToSpend: 500_000, dailyAllowance: 50_000, projectedEnd: 500_000 });
  });
  it("10 untracked goal is an earmark only", () => {
    const r = computeSafeToSpend(input({
      accounts: [acct(), gacct({ includeInSpendable: true })], goals: [goal({ trackedSeparately: false })],
      transactions: [tx({ type: "transfer", amount: 300_000, date: "2026-10-05", toAccountId: "GA", goalId: "G" })],
    }));
    expect(r).toMatchObject({ availableNow: 1_000_000, savingsReserve: 500_000, safeToSpend: 500_000, projectedEnd: 1_000_000 });
  });
  it("11 over-contributed goal", () => {
    const r = computeSafeToSpend(input({
      accounts: [acct(), gacct()], goals: [goal()],
      transactions: [tx({ type: "transfer", amount: 600_000, date: "2026-10-05", toAccountId: "GA", goalId: "G" })],
    }));
    expect(r).toMatchObject({ availableNow: 400_000, savingsReserve: 0, safeToSpend: 400_000 });
  });
  it("12 refund is not income and offsets category spend", () => {
    const txs = [
      tx({ type: "expense", amount: 40_000, date: "2026-10-03", categoryId: "food" }),
      tx({ type: "refund", amount: 15_000, date: "2026-10-15", categoryId: "food" }),
    ];
    expect(computeSafeToSpend(input({ transactions: txs })).availableNow).toBe(975_000);
    const s = summarize(txs, "2026-10-01", "2026-10-31");
    expect(s.byCategory.get("food")).toBe(25_000);
    expect(s.income).toBe(0);
  });
  it("13/14/15 bills counted exactly once", () => {
    expect(computeSafeToSpend(input({ billOccurrences: [bill(150_000, "2026-10-28")] }))).toMatchObject({ safeToSpend: 850_000, dailyAllowance: 85_000 });
    const o = bill(150_000, "2026-10-28");
    const paid = tx({ type: "expense", amount: 150_000, date: "2026-10-20", billOccurrenceKey: o.key });
    expect(computeSafeToSpend(input({ billOccurrences: [o], transactions: [paid] }))).toMatchObject({ availableNow: 850_000, unpaidBills: 0, safeToSpend: 850_000 });
    const pend = tx({ type: "expense", amount: 150_000, date: "2026-10-21", status: "pending", billOccurrenceKey: o.key });
    expect(computeSafeToSpend(input({ billOccurrences: [o], transactions: [pend] })).safeToSpend).toBe(850_000);
  });
  it("paid bill reverts to unpaid when its tx is reversed", () => {
    const o = bill(150_000, "2026-10-28");
    const rev = tx({ type: "expense", amount: 150_000, date: "2026-10-20", status: "reversed", billOccurrenceKey: o.key });
    expect(computeSafeToSpend(input({ billOccurrences: [o], transactions: [rev] })).safeToSpend).toBe(850_000);
  });
  it("16 overdue bills count; skipped and next-period do not", () => {
    expect(computeSafeToSpend(input({ billOccurrences: [bill(100_000, "2026-10-15")] })).safeToSpend).toBe(900_000);
    expect(computeSafeToSpend(input({ billOccurrences: [bill(100_000, "2026-10-15", "skipped")] })).safeToSpend).toBe(1_000_000);
    expect(computeSafeToSpend(input({ billOccurrences: [bill(100_000, "2026-11-02")] })).safeToSpend).toBe(1_000_000);
  });
  it("17 confirmed vs expected income", () => {
    const c = computeSafeToSpend(input({ incomeOccurrences: [inc(400_000, "2026-10-30", "confirmed")] }));
    expect(c).toMatchObject({ safeToSpend: 1_400_000, dailyAllowance: 140_000 });
    const e = computeSafeToSpend(input({ incomeOccurrences: [inc(400_000, "2026-10-30", "expected")] }));
    expect(e).toMatchObject({ safeToSpend: 1_000_000, expectedIncome: 400_000, projectedEndWithExpected: 1_400_000 });
  });
  it("18 income received today is not counted twice", () => {
    const o = inc(400_000, "2026-10-22", "confirmed");
    const t = tx({ type: "income", amount: 400_000, date: "2026-10-22", incomeOccurrenceKey: o.key });
    expect(computeSafeToSpend(input({ incomeOccurrences: [o], transactions: [t] }))).toMatchObject({ availableNow: 1_400_000, confirmedIncome: 0, safeToSpend: 1_400_000, netSpentToday: 0 });
  });
  it("19 future-dated expense", () => {
    const r = computeSafeToSpend(input({ transactions: [tx({ type: "expense", amount: 70_000, date: "2026-10-25" })] }));
    expect(r).toMatchObject({ availableNow: 1_000_000, futureOutflows: 70_000, safeToSpend: 930_000, dailyAllowance: 93_000, projectedEnd: 930_000 });
    expect(computeSafeToSpend(input({ transactions: [tx({ type: "expense", amount: 70_000, date: "2026-11-03" })] })).safeToSpend).toBe(1_000_000);
  });
  it("20/21 spent today and overspent today", () => {
    const a = computeSafeToSpend(input({ transactions: [tx({ type: "expense", amount: 30_000, date: "2026-10-22" })] }));
    expect(a).toMatchObject({ safeToSpend: 970_000, dailyAllowance: 100_000, todayRemaining: 70_000 });
    const b = computeSafeToSpend(input({ transactions: [tx({ type: "expense", amount: 130_000, date: "2026-10-22" })] }));
    expect(b).toMatchObject({ safeToSpend: 870_000, dailyAllowance: 100_000, todayRemaining: 0, allowanceFromTomorrow: 96_600 });
  });
  it("22 rounding keeps the remainder", () => {
    const r = computeSafeToSpend(input({ accounts: [acct({ openingBalance: 1_234_567 })] }));
    expect(r).toMatchObject({ dailyAllowance: 123_400, remainder: 567 });
  });
  it("23 shortfall is reported, not clamped", () => {
    const r = computeSafeToSpend(input({ accounts: [acct({ openingBalance: 100_000 })], billOccurrences: [bill(250_000, "2026-10-28")] }));
    expect(r).toMatchObject({ status: "shortfall", safeToSpend: -150_000, shortfall: 150_000, dailyAllowance: 0, todayRemaining: 0 });
  });
  it("24 negative balance", () => {
    const r = computeSafeToSpend(input({
      accounts: [acct({ openingBalance: 100_000 })], transactions: [tx({ type: "expense", amount: 150_000, date: "2026-10-05" })],
    }));
    expect(r).toMatchObject({ status: "shortfall", availableNow: -50_000, shortfall: 50_000 });
  });
  it("25 last day of period", () => {
    const r = computeSafeToSpend(input({ today: "2026-10-31" }));
    expect(r).toMatchObject({ remainingDays: 1, dailyAllowance: 1_000_000, allowanceFromTomorrow: null });
  });
  it("26 remainingDays never zero", () => expect(remainingDays("2026-10-31", "2026-10-30")).toBe(1));
  it("30 opening as-of date", () => {
    const r = computeSafeToSpend(input({
      accounts: [acct({ openingAsOf: "2026-10-10" })],
      transactions: [tx({ type: "expense", amount: 50_000, date: "2026-10-05" }), tx({ type: "expense", amount: 20_000, date: "2026-10-10" })],
    }));
    expect(r.availableNow).toBe(980_000);
  });
  it("31 needs_setup never shows zero", () => {
    for (const a of [acct({ openingBalance: null, openingAsOf: null }), acct({ openingAsOf: "2026-10-25" })]) {
      const r = computeSafeToSpend(input({ accounts: [a] }));
      expect(r.status).toBe("needs_setup");
      expect(r.safeToSpend).toBeNull();
      expect(r.dailyAllowance).toBeNull();
    }
    expect(computeSafeToSpend(input({ accounts: [] })).status).toBe("needs_setup");
  });
  it("refund-heavy day cannot inflate today's room or produce a negative remainder", () => {
    const r = computeSafeToSpend(input({ accounts: [acct({ openingBalance: 10_000 })], transactions: [tx({ type: "refund", amount: 50_000, date: "2026-10-22" })] }));
    expect(r.status).toBe("ok");
    expect(r.remainder!).toBeGreaterThanOrEqual(0);
    expect(r.todayRemaining!).toBeLessThanOrEqual(r.safeToSpend!);
  });
  it("only transfers into the goal's own account count as contributions", () => {
    const other = acct({ id: "X", name: "Other", openingBalance: 0, includeInSpendable: false });
    const r = computeSafeToSpend(input({
      accounts: [acct(), gacct(), other], goals: [goal()],
      transactions: [tx({ type: "transfer", amount: 300_000, date: "2026-10-05", toAccountId: "X", goalId: "G" })],
    }));
    expect(r.savingsReserve).toBe(500_000);
  });
  it("pending refund counts toward category spending", () => {
    const s = summarize([tx({ type: "expense", amount: 40_000, date: "2026-10-03", categoryId: "f" }), tx({ type: "refund", amount: 10_000, date: "2026-10-04", categoryId: "f", status: "pending" })], "2026-10-01", "2026-10-31");
    expect(s.byCategory.get("f")).toBe(30_000);
  });
  it("rejects fractional money", () => {
    expect(() => computeSafeToSpend(input({ transactions: [tx({ type: "expense", amount: 10.5, date: "2026-10-05" })] }))).toThrow();
  });
});

describe("dates (spec §8 27-29, 32)", () => {
  it("27 start day 31", () => {
    expect(budgetPeriod("2026-02-28", 31)).toEqual({ start: "2026-02-28", end: "2026-03-30" });
    expect(budgetPeriod("2026-02-27", 31)).toEqual({ start: "2026-01-31", end: "2026-02-27" });
    const p = budgetPeriod("2026-04-15", 31);
    expect(p).toEqual({ start: "2026-03-31", end: "2026-04-29" });
    expect(remainingDays("2026-04-15", p.end)).toBe(15);
    expect(remainingDays("2026-02-28", "2026-03-30")).toBe(31);
  });
  it("28 leap February", () => {
    expect(budgetPeriod("2028-02-29", 30)).toEqual({ start: "2028-02-29", end: "2028-03-29" });
    expect(budgetPeriod("2028-02-28", 30)).toEqual({ start: "2028-01-30", end: "2028-02-28" });
    expect(budgetPeriod("2027-02-28", 30)).toEqual({ start: "2027-02-28", end: "2027-03-29" });
  });
  it("year boundary", () => expect(budgetPeriod("2026-01-05", 15)).toEqual({ start: "2025-12-15", end: "2026-01-14" }));
  it("29 recurrence without drift", () => {
    expect(generateOccurrences({ freq: "monthly", anchor: "2026-01-31" }, "2026-01-01", "2026-05-31")).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"]);
    expect(generateOccurrences({ freq: "yearly", anchor: "2024-02-29" }, "2025-01-01", "2028-12-31")).toEqual(["2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"]);
    expect(generateOccurrences({ freq: "biweekly", anchor: "2026-10-01" }, "2026-10-01", "2026-11-12")).toEqual(["2026-10-01", "2026-10-15", "2026-10-29", "2026-11-12"]);
    expect(generateOccurrences({ freq: "once", anchor: "2026-10-05" }, "2026-10-01", "2026-10-31")).toEqual(["2026-10-05"]);
    expect(generateOccurrences({ freq: "weekly", anchor: "2026-10-01", until: "2026-10-15" }, "2026-10-01", "2026-12-31")).toHaveLength(3);
    const a = generateOccurrences({ freq: "monthly", anchor: "2026-01-31" }, "2026-01-01", "2026-12-31");
    expect(generateOccurrences({ freq: "monthly", anchor: "2026-01-31" }, "2026-01-01", "2026-12-31")).toEqual(a);
  });
  it("32 timezone rollover (IST)", () => {
    expect(toLocalDate("2026-10-21T19:00:00Z", "Asia/Kolkata")).toBe("2026-10-22");
    expect(toLocalDate("2026-10-21T18:29:59Z", "Asia/Kolkata")).toBe("2026-10-21");
    expect(toLocalDate("2026-11-01T03:30:00Z", "America/New_York")).toBe("2026-10-31"); // DST end week
  });
  it("day arithmetic across leap day", () => {
    expect(addDays("2028-02-28", 2)).toBe("2028-03-01");
    expect(daysInclusive("2028-02-01", "2028-02-29")).toBe(29);
    expect(daysInclusive("2027-02-01", "2027-02-28")).toBe(28);
  });
});

describe("currency precision & incomplete estimates", () => {
  it("rounds the daily allowance to whole units of the currency (JPY has no minor unit)", () => {
    const r = computeSafeToSpend(input({ unit: 1, accounts: [acct({ openingBalance: 1_005 })] }));
    expect(r).toMatchObject({ dailyAllowance: 100, remainder: 5 }); // 1005 / 10 days = 100.5 -> 100
  });
  it("surfaces unknown commitment amounts instead of hiding them", () => {
    expect(computeSafeToSpend(input({ unknownAmounts: 2 })).unknownAmounts).toBe(2);
    expect(computeSafeToSpend(input()).unknownAmounts).toBe(0);
  });
});

describe("left after each entry", () => {
  it("counts down expenses, ignores a paid bill's payment, and adds unplanned income", () => {
    const a = tx({ type: "expense", amount: 10_000, date: "2026-10-20" });
    const paid = tx({ type: "expense", amount: 50_000, date: "2026-10-21", billOccurrenceKey: "bill:b1:2026-10-25" });
    const gift = tx({ type: "income", amount: 30_000, date: "2026-10-21" });
    const b = tx({ type: "expense", amount: 5_000, date: "2026-10-22" });
    const i = input({ transactions: [a, paid, gift, b], billOccurrences: [bill(50_000, "2026-10-25")] });
    expect(leftAfterEach(i, [b.id, gift.id, paid.id, a.id])).toEqual([965_000, 970_000, 940_000, 940_000]);
    expect(leftAfterEach(i, [b.id])[0]).toBe(computeSafeToSpend(i).safeToSpend);
  });
  it("has no answer before a balance is set", () => {
    const a = tx({ type: "expense", amount: 1, date: "2026-10-20" });
    expect(leftAfterEach(input({ accounts: [acct({ openingBalance: null })], transactions: [a] }), [a.id])).toEqual([null]);
  });
});
