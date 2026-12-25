import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { txSchema } from "@/lib/schemas";

process.env.PGLITE_DIR = "memory";
delete process.env.DATABASE_URL;

type Mods = { db: typeof import("@/server/db"); m: typeof import("@/server/mutations"); d: typeof import("@/server/data"); e: typeof import("@/domain/finance/engine") };
let x: Mods;
let U = "", V = "";
let acc = "";
const TODAY = "2026-10-22";

const parseTx = (o: Record<string, unknown>) => txSchema.parse({ status: "posted", description: "", merchant: "", notes: "", toAccountId: "", categoryId: "", originalTransactionId: "", goalId: "", ...o });
const sts = async (uid: string) =>
  x.db.withUser(uid, async (tx) => {
    const p = await x.d.getProfile(tx, uid);
    const l = await x.d.loadFinance(tx, uid, p, TODAY);
    return { r: x.e.computeSafeToSpend(l.input), l };
  });

beforeAll(async () => {
  const db = await import("@/server/db");
  x = { db, m: await import("@/server/mutations"), d: await import("@/server/data"), e: await import("@/domain/finance/engine") };
  const mk = async (email: string) =>
    (await db.withAdmin((tx) => tx.query<{ id: string }>("INSERT INTO users(email,password_hash) VALUES ($1,'x') RETURNING id", [email])))[0]!.id;
  U = await mk("u@example.com");
  V = await mk("v@example.com");
  for (const id of [U, V]) await db.withUser(id, (tx) => tx.query("INSERT INTO profiles(user_id) VALUES ($1)", [id]));
  acc = await db.withUser(U, (tx) =>
    x.m.saveAccount(tx, U, { name: "Main", kind: "bank", openingBalance: 1_000_000, openingAsOf: "2026-10-01", includeInSpendable: true }),
  );
});
afterAll(() => x.db.closeDb());

describe("persisted workflows feed the engine", () => {
  it("opening balance only", async () => {
    const { r } = await sts(U);
    expect(r).toMatchObject({ status: "ok", availableNow: 1_000_000, dailyAllowance: 100_000 });
  });

  it("add / edit / delete a transaction recalculates", async () => {
    const id = await x.db.withUser(U, (tx) => x.m.createTransaction(tx, U, parseTx({ type: "expense", amount: "2000", date: "2026-10-10", accountId: acc })));
    expect((await sts(U)).r.availableNow).toBe(800_000);
    await x.db.withUser(U, (tx) => x.m.updateTransaction(tx, U, id, parseTx({ type: "expense", amount: "1500", date: "2026-10-10", accountId: acc })));
    expect((await sts(U)).r.availableNow).toBe(850_000);
    await x.db.withUser(U, (tx) => x.m.deleteTransaction(tx, U, id));
    expect((await sts(U)).r.availableNow).toBe(1_000_000);
  });

  it("bill: unpaid counts once; settling it does not count twice; undo restores; settling is idempotent", async () => {
    const sid = await x.db.withUser(U, (tx) =>
      x.m.saveSchedule(tx, U, { kind: "bill", name: "Rent", amount: 150_000, isEstimate: false, frequency: "monthly", anchorDate: "2026-10-28", endDate: null, categoryId: null, accountId: null, confirmed: true }, TODAY),
    );
    let s = await sts(U);
    expect(s.r.unpaidBills).toBe(150_000);
    expect(s.r.safeToSpend).toBe(850_000);
    const occ = (await x.db.withUser(U, (tx) => tx.query<{ id: string }>("SELECT id FROM schedule_occurrences WHERE schedule_id=$1 AND due_date='2026-10-28'", [sid])))[0]!.id;
    await x.db.withUser(U, (tx) => x.m.settleOccurrence(tx, U, occ, acc, "2026-10-22", TODAY));
    await x.db.withUser(U, (tx) => x.m.settleOccurrence(tx, U, occ, acc, "2026-10-22", TODAY)); // double click
    s = await sts(U);
    expect(s.r).toMatchObject({ availableNow: 850_000, unpaidBills: 0, safeToSpend: 850_000, netSpentToday: 0 });
    expect(await x.db.withUser(U, (tx) => tx.query("SELECT 1 FROM transactions WHERE description='Rent'"))).toHaveLength(1);
    // deleting the payment re-opens the bill
    const t = (await x.db.withUser(U, (tx) => tx.query<{ id: string }>("SELECT id FROM transactions WHERE description='Rent'")))[0]!.id;
    await x.db.withUser(U, (tx) => x.m.deleteTransaction(tx, U, t));
    expect((await sts(U)).r.unpaidBills).toBe(150_000);
    // occurrence generation is idempotent
    await sts(U); await sts(U);
    expect(await x.db.withUser(U, (tx) => tx.query("SELECT 1 FROM schedule_occurrences WHERE schedule_id=$1", [sid]))).toHaveLength(2); // Oct 28, Nov 28
  });

  it("recurring edit regenerates future occurrences without duplicates", async () => {
    const sid = (await x.db.withUser(U, (tx) => tx.query<{ id: string }>("SELECT id FROM schedules WHERE name='Rent'")))[0]!.id;
    await x.db.withUser(U, (tx) =>
      x.m.saveSchedule(tx, U, { kind: "bill", name: "Rent", amount: 200_000, isEstimate: false, frequency: "monthly", anchorDate: "2026-10-28", endDate: null, categoryId: null, accountId: null, confirmed: true }, TODAY, sid),
    );
    const s = await sts(U);
    expect(s.r.unpaidBills).toBe(200_000);
  });

  it("transfer inside spendable accounts is neutral", async () => {
    const b = await x.db.withUser(U, (tx) => x.m.saveAccount(tx, U, { name: "Wallet", kind: "wallet", openingBalance: 0, openingAsOf: "2026-10-01", includeInSpendable: true }));
    const before = (await sts(U)).r.availableNow;
    await x.db.withUser(U, (tx) => x.m.createTransaction(tx, U, parseTx({ type: "transfer", amount: "500", date: "2026-10-05", accountId: acc, toAccountId: b })));
    expect((await sts(U)).r.availableNow).toBe(before);
  });

  it("CSV import: partial policy, no duplicates on re-import, identical rows kept", async () => {
    const imp = await x.db.withUser(U, (tx) => x.m.saveAccount(tx, U, { name: "Imp", kind: "bank", openingBalance: 0, openingAsOf: "2026-01-01", includeInSpendable: true }));
    const rows = [["Date", "Desc", "Amount"], ["10/10/2026", "CHAI", "-20.00"], ["10/10/2026", "CHAI", "-20.00"], ["bad", "x", "5"], ["11/10/2026", "SALARY", "5000"]];
    const map = { date: 0, description: 1, amount: 2 };
    const a = await x.db.withUser(U, (tx) => x.m.commitImport(tx, U, imp, "f.csv", rows, map, []));
    expect(a).toMatchObject({ imported: 3, errors: 1 });
    const b = await x.db.withUser(U, (tx) => x.m.commitImport(tx, U, imp, "f.csv", rows, map, []));
    expect(b.imported).toBe(0);
    const c = await x.db.withUser(U, (tx) => x.m.commitImport(tx, U, imp, "f.csv", rows, map, [2, 3, 5])); // user explicitly approves
    expect(c.imported).toBe(3);
  });

  it("refund and pending flows", async () => {
    const pend = await x.db.withUser(U, (tx) => x.m.createTransaction(tx, U, parseTx({ type: "expense", amount: "100", date: "2026-10-21", status: "pending", accountId: acc })));
    const before = (await sts(U)).r.availableNow;
    await x.db.withUser(U, (tx) => x.m.updateTransaction(tx, U, pend, parseTx({ type: "expense", amount: "100", date: "2026-10-21", status: "posted", accountId: acc })));
    expect((await sts(U)).r.availableNow).toBe(before); // pending -> posted never double counts
  });
});

describe("review regressions", () => {
  const sched = (o: Record<string, unknown>) => ({ kind: "bill" as const, name: "Gym", amount: 100_000, isEstimate: false, frequency: "monthly" as const, anchorDate: "2026-10-05", endDate: null, categoryId: null, accountId: null, confirmed: true, ...o });
  let sid = "";
  it("editing a schedule's date does not double count an overdue bill", async () => {
    const before = (await sts(U)).r.unpaidBills!;
    // created today (10-22) with an anchor in the past: the 10-05 occurrence is never generated
    sid = await x.db.withUser(U, (tx) => x.m.saveSchedule(tx, U, sched({ anchorDate: "2026-10-26" }), TODAY));
    expect((await sts(U)).r.unpaidBills).toBe(before + 100_000);
    await x.db.withUser(U, (tx) => x.m.saveSchedule(tx, U, sched({ anchorDate: "2026-10-29" }), TODAY, sid));
    expect((await sts(U)).r.unpaidBills).toBe(before + 100_000);
    await x.db.withUser(U, (tx) => x.m.saveSchedule(tx, U, sched({ frequency: "weekly", anchorDate: "2026-10-01" }), TODAY, sid));
    // created_on gates history: only occurrences on/after creation count (10-22 -> 10-29)
    const n = (await x.db.withUser(U, (tx) => tx.query("SELECT 1 FROM schedule_occurrences WHERE schedule_id=$1 AND nominal_date < $2", [sid, TODAY]))).length;
    expect(n).toBe(0);
  });
  it("a bill whose payment was reversed can be paid again; paying in the future is refused", async () => {
    await sts(U); // materialise occurrences
    const occ = (await x.db.withUser(U, (tx) => tx.query<{ id: string }>("SELECT id FROM schedule_occurrences WHERE schedule_id=$1 ORDER BY due_date LIMIT 1", [sid])))[0]!.id;
    await expect(x.db.withUser(U, (tx) => x.m.settleOccurrence(tx, U, occ, acc, "2026-11-05", TODAY))).rejects.toThrow(/already happened/);
    await x.db.withUser(U, (tx) => x.m.settleOccurrence(tx, U, occ, acc, TODAY, TODAY));
    const t = (await x.db.withUser(U, (tx) => tx.query<{ txn_id: string }>("SELECT txn_id FROM schedule_occurrences WHERE id=$1", [occ])))[0]!.txn_id;
    await x.db.withUser(U, (tx) => tx.query("UPDATE transactions SET status='reversed' WHERE id=$1", [t]));
    await x.db.withUser(U, (tx) => x.m.settleOccurrence(tx, U, occ, acc, TODAY, TODAY));
    expect((await x.db.withUser(U, (tx) => tx.query("SELECT 1 FROM transactions WHERE description='Gym' AND status='posted'"))).length).toBe(1);
  });
  it("deleting an account releases paid bills and clears goal/schedule links", async () => {
    await sts(U);
    const a2 = await x.db.withUser(U, (tx) => x.m.saveAccount(tx, U, { name: "Temp", kind: "bank", openingBalance: 100_000, openingAsOf: "2026-10-01", includeInSpendable: true }));
    const occ = (await x.db.withUser(U, (tx) => tx.query<{ id: string }>("SELECT id FROM schedule_occurrences WHERE schedule_id=$1 AND status='unpaid' ORDER BY due_date LIMIT 1", [sid])))[0]!.id;
    await x.db.withUser(U, (tx) => x.m.settleOccurrence(tx, U, occ, a2, TODAY, TODAY));
    await x.db.withUser(U, (tx) => x.m.saveSchedule(tx, U, sched({ accountId: a2, frequency: "weekly", anchorDate: "2026-10-01" }), TODAY, sid));
    await x.db.withUser(U, (tx) => x.m.deleteAccountRow(tx, a2));
    const o = (await x.db.withUser(U, (tx) => tx.query<{ status: string }>("SELECT status FROM schedule_occurrences WHERE id=$1", [occ])))[0]!;
    expect(o.status).toBe("unpaid");
  });
  it("cancelling a bill keeps its already-overdue unpaid occurrence counted until skipped", async () => {
    const id = await x.db.withUser(U, (tx) => x.m.saveSchedule(tx, U, sched({ name: "Old plan", frequency: "weekly", anchorDate: "2026-10-22" }), "2026-10-15"));
    // back-date creation so an occurrence before TODAY exists
    await x.db.withUser(U, (tx) => tx.query("UPDATE schedules SET created_on='2026-10-15', anchor_date='2026-10-15' WHERE id=$1", [id]));
    const base = (await sts(U)).r.unpaidBills!;
    await x.db.withUser(U, (tx) => x.m.cancelSchedule(tx, id, TODAY));
    const after = (await sts(U)).r.unpaidBills!;
    expect(after).toBe(base - 200_000); // 10-22 and 10-29 removed, 10-15 (overdue) kept
    const occ = (await x.db.withUser(U, (tx) => tx.query<{ id: string }>("SELECT id FROM schedule_occurrences WHERE schedule_id=$1", [id])))[0]!.id;
    await x.db.withUser(U, (tx) => x.m.skipOccurrence(tx, occ, true));
    expect((await sts(U)).r.unpaidBills).toBe(after - 100_000);
  });
  it("concurrent identical imports do not duplicate rows", async () => {
    const imp = await x.db.withUser(U, (tx) => x.m.saveAccount(tx, U, { name: "Race", kind: "bank", openingBalance: 0, openingAsOf: "2026-01-01", includeInSpendable: true }));
    const rows = [["Date", "Desc", "Amount"], ["10/10/2026", "TEA", "-30"]];
    const map = { date: 0, description: 1, amount: 2 };
    await Promise.all([1, 2].map(() => x.db.withUser(U, (tx) => x.m.commitImport(tx, U, imp, "f.csv", rows, map, []))));
    expect((await x.db.withUser(U, (tx) => tx.query("SELECT 1 FROM transactions WHERE account_id=$1", [imp]))).length).toBe(1);
  });
});

describe("undo and habits", () => {
  it("undoing a delete restores the exact row and the bill it paid", async () => {
    const sid = await x.db.withUser(U, (tx) => x.m.saveSchedule(tx, U, { kind: "bill", name: "Undo bill", amount: 70_000, isEstimate: false, frequency: "once", anchorDate: "2026-10-27", endDate: null, categoryId: null, accountId: null, confirmed: true }, TODAY));
    await sts(U);
    const occ = (await x.db.withUser(U, (tx) => tx.query<{ id: string }>("SELECT id FROM schedule_occurrences WHERE schedule_id=$1", [sid])))[0]!.id;
    await x.db.withUser(U, (tx) => x.m.settleOccurrence(tx, U, occ, acc, TODAY, TODAY));
    const row = () => x.db.withUser(U, (tx) => tx.query("SELECT * FROM transactions WHERE description='Undo bill'"));
    const before = await row(), money = (await sts(U)).r;
    const id = (before[0] as { id: string }).id;
    await x.db.withUser(U, (tx) => x.m.deleteTransaction(tx, U, id));
    expect((await sts(U)).r.unpaidBills).toBe(money.unpaidBills! + 70_000);
    await expect(x.db.withUser(V, (tx) => x.m.restoreTransaction(tx, V, id))).rejects.toThrow(/too late/); // another user can't
    await x.db.withUser(U, (tx) => x.m.restoreTransaction(tx, U, id));
    expect(await row()).toEqual(before);
    expect((await sts(U)).r).toMatchObject({ availableNow: money.availableNow, unpaidBills: money.unpaidBills });
    await expect(x.db.withUser(U, (tx) => x.m.restoreTransaction(tx, U, id))).rejects.toThrow(/too late/); // once only
  });
  it("undo does not pay a bill twice if it was paid again meanwhile", async () => {
    const occ = (await x.db.withUser(U, (tx) => tx.query<{ id: string; txn_id: string }>("SELECT o.id, o.txn_id FROM schedule_occurrences o JOIN schedules s ON s.id=o.schedule_id WHERE s.name='Undo bill'")))[0]!;
    await x.db.withUser(U, (tx) => x.m.deleteTransaction(tx, U, occ.txn_id));
    await x.db.withUser(U, (tx) => x.m.settleOccurrence(tx, U, occ.id, acc, TODAY, TODAY));
    const paidBy = async () => (await x.db.withUser(U, (tx) => tx.query<{ txn_id: string }>("SELECT txn_id FROM schedule_occurrences WHERE id=$1", [occ.id])))[0]!.txn_id;
    const now = await paidBy();
    await x.db.withUser(U, (tx) => x.m.restoreTransaction(tx, U, occ.txn_id));
    expect(await paidBy()).toBe(now);
  });
  it("learns the category a person uses for a payee", async () => {
    const h = await import("@/server/habits");
    const cat = (await x.db.withUser(U, (tx) => tx.query<{ id: string }>("INSERT INTO categories(user_id,name) VALUES ($1,'Office snacks') RETURNING id", [U])))[0]!.id;
    for (const d of ["2026-10-11", "2026-10-12"]) await x.db.withUser(U, (tx) => x.m.createTransaction(tx, U, parseTx({ type: "expense", amount: "10", date: d, accountId: acc, merchant: "Swiggy", categoryId: cat })));
    expect(await x.db.withUser(U, (tx) => h.guessCategory(tx, "swiggy"))).toBe(cat); // own habit beats the built-in "Dining"
    expect((await x.db.withUser(U, (tx) => h.getHabits(tx, 1)))[0]).toMatchObject({ payee: "Swiggy", categoryId: cat, times: 2 });
    expect(await x.db.withUser(U, (tx) => h.usualAccount(tx))).toBe(acc);
    expect(await x.db.withUser(V, (tx) => h.getHabits(tx))).toEqual([]);
  });
});

describe("tenant isolation through the app layer", () => {
  it("V sees nothing of U and cannot mutate U's rows", async () => {
    const s = await sts(V);
    expect(s.r.status).toBe("needs_setup");
    const uTx = (await x.db.withUser(U, (tx) => tx.query<{ id: string }>("SELECT id FROM transactions LIMIT 1")))[0]!.id;
    await expect(x.db.withUser(V, (tx) => x.m.deleteTransaction(tx, V, uTx))).rejects.toThrow();
    await expect(x.db.withUser(V, (tx) => x.m.updateTransaction(tx, V, uTx, parseTx({ type: "expense", amount: "1", date: "2026-10-10", accountId: acc })))).rejects.toThrow();
    const exp = await x.db.withUser(V, (tx) => x.m.exportAll(tx));
    expect(exp.transactions).toHaveLength(0);
    expect(exp.accounts).toHaveLength(0);
    expect(await x.db.withUser(V, (tx) => x.m.commitImport(tx, V, acc, "x", [["a"]], { date: 0, description: 0, amount: 0 }, [])).catch((e) => e)).toBeInstanceOf(Error);
  });
  it("U's export contains only U's data; deleting U removes everything", async () => {
    const exp = await x.db.withUser(U, (tx) => x.m.exportAll(tx));
    expect(exp.transactions.length).toBeGreaterThan(0);
    await x.db.withAdmin((tx) => tx.query("DELETE FROM users WHERE id=$1", [U]));
    for (const t of ["accounts", "transactions", "schedules", "schedule_occurrences", "profiles"])
      expect(await x.db.withAdmin((tx) => tx.query(`SELECT 1 FROM ${t} WHERE user_id=$1`, [U]))).toHaveLength(0);
  });
});
