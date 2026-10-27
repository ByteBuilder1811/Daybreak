import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.PGLITE_DIR = "memory";
delete process.env.DATABASE_URL;

type Mods = { db: typeof import("@/server/db"); ing: typeof import("@/server/ingest"); m: typeof import("@/server/mutations"); e: typeof import("@/domain/finance/engine"); d: typeof import("@/server/data") };
let x: Mods;
let U = "", V = "", acc = "", token = "", tokenV = "";

const AMAZON = "Rs.1,249.00 debited from A/c XX1234 on 22-10-26 to VPA amazon@apl (UPI Ref No 629012345678). Not you? Call 1800.";
const SALARY = "INR 60,000.00 credited to your A/c XX1234 on 28-Oct. UPI Ref 629011112222 Info: SALARY ACME";

beforeAll(async () => {
  const db = await import("@/server/db");
  x = { db, ing: await import("@/server/ingest"), m: await import("@/server/mutations"), e: await import("@/domain/finance/engine"), d: await import("@/server/data") };
  const mk = async (e: string) => (await db.withAdmin((tx) => tx.query<{ id: string }>("INSERT INTO users(email,password_hash) VALUES ($1,'x') RETURNING id", [e])))[0]!.id;
  U = await mk("iu@example.com"); V = await mk("iv@example.com");
  for (const id of [U, V]) await db.withUser(id, async (tx) => {
    await tx.query("INSERT INTO profiles(user_id) VALUES ($1)", [id]);
    await tx.query("INSERT INTO categories(user_id,name) VALUES ($1,'Shopping'),($1,'Salary')", [id]);
  });
  acc = await db.withUser(U, (tx) => x.m.saveAccount(tx, U, { name: "Main", kind: "bank", openingBalance: 1_000_000, openingAsOf: "2026-10-01", includeInSpendable: true }));
  const accV = await db.withUser(V, (tx) => x.m.saveAccount(tx, V, { name: "Other", kind: "bank", openingBalance: 500, openingAsOf: "2026-10-01", includeInSpendable: true }));
  token = await x.ing.createIngestToken(U, "phone", acc);
  tokenV = await x.ing.createIngestToken(V, "phone", accV);
});
afterAll(() => x.db.closeDb());

describe("alert ingest", () => {
  it("rejects bad, malformed and unknown tokens", async () => {
    expect(await x.ing.ingestAlert("nope", AMAZON)).toEqual({ status: "unauthorized" });
    expect(await x.ing.ingestAlert("dbk_" + "a".repeat(32), AMAZON)).toEqual({ status: "unauthorized" });
  });
  it("creates an expense from a bank SMS, categorised and linked to the token's account", async () => {
    const r = await x.ing.ingestAlert(token, AMAZON);
    expect(r).toMatchObject({ status: "created", type: "expense", amount: 124_900 });
    const t = (await x.db.withUser(U, (tx) => tx.query<{ account_id: string; source: string; category: string | null; amount_minor: number }>(
      "SELECT t.account_id, t.source, c.name AS category, t.amount_minor FROM transactions t LEFT JOIN categories c ON c.id=t.category_id")))[0]!;
    expect(t).toMatchObject({ account_id: acc, source: "integration", category: "Shopping", amount_minor: 124_900 });
  });
  it("the same alert delivered twice (automation retry) is a duplicate", async () => {
    expect(await x.ing.ingestAlert(token, AMAZON)).toEqual({ status: "duplicate" });
    expect((await x.db.withUser(U, (tx) => tx.query("SELECT 1 FROM transactions"))).length).toBe(1);
  });
  it("credits become income and flow into the balance", async () => {
    expect(await x.ing.ingestAlert(token, SALARY)).toMatchObject({ status: "created", type: "income", amount: 6_000_000 });
    const r = await x.db.withUser(U, async (tx) => {
      const p = await x.d.getProfile(tx, U);
      return x.e.computeSafeToSpend((await x.d.loadFinance(tx, U, p, x.d.todayFor(p))).input);
    });
    expect(r.availableNow).toBe(1_000_000 - 124_900 + 6_000_000);
  });
  it("ignores OTPs, failures and promos without creating anything", async () => {
    for (const t of ["123456 is your OTP for Rs 500 payment", "Your payment of Rs 500 failed", "Get 20% cashback today!"])
      expect((await x.ing.ingestAlert(token, t)).status).toBe("ignored");
    expect((await x.db.withUser(U, (tx) => tx.query("SELECT 1 FROM transactions"))).length).toBe(2);
  });
  it("honours receivedAt in the user's timezone", async () => {
    await x.ing.ingestAlert(token, "Rs 50.00 debited from A/c XX1234 at CHAI POINT UPI Ref 700000000001", "2026-10-21T19:00:00Z"); // 00:30 IST next day
    const d = (await x.db.withUser(U, (tx) => tx.query<{ txn_date: string }>("SELECT txn_date FROM transactions WHERE external_id='alert:700000000001'")))[0]!.txn_date;
    expect(d).toBe("2026-10-22");
  });
  it("tokens are tenant-scoped: V's token writes only to V, never to U", async () => {
    await x.ing.ingestAlert(tokenV, "Rs 10.00 debited from A/c 9999 at SHOP UPI Ref 800000000001");
    expect((await x.db.withUser(V, (tx) => tx.query("SELECT 1 FROM transactions"))).length).toBe(1);
    expect((await x.db.withUser(U, (tx) => tx.query("SELECT 1 FROM transactions WHERE external_id='alert:800000000001'"))).length).toBe(0);
  });
  it("revoked tokens stop working; tokens are stored only as hashes", async () => {
    const stored = await x.db.withAdmin((tx) => tx.query<{ token_hash: string }>("SELECT token_hash FROM ingest_tokens WHERE user_id=$1", [U]));
    expect(stored.some((s) => s.token_hash.includes(token) || s.token_hash === token)).toBe(false);
    const id = (await x.ing.listIngestTokens(U))[0]!.id;
    await x.ing.revokeIngestToken(U, id);
    expect(await x.ing.ingestAlert(token, "Rs 5.00 debited from A/c 1234 at X UPI Ref 900000000001")).toEqual({ status: "unauthorized" });
    await x.ing.revokeIngestToken(V, id); // V cannot revoke U's token (no-op)
  });
  it("captured transactions need review; labelling resolves them once; tenants are isolated", async () => {
    const pend = await x.db.withUser(U, (tx) => tx.query<{ id: string; needs_review: boolean }>("SELECT id, needs_review FROM transactions WHERE source='integration'"));
    expect(pend.length).toBeGreaterThan(0);
    expect(pend.every((p) => p.needs_review)).toBe(true);
    const cat = (await x.db.withUser(U, (tx) => tx.query<{ id: string }>("SELECT id FROM categories WHERE name='Salary'")))[0]!.id;
    const id = pend[0]!.id;
    await x.db.withUser(U, (tx) => x.m.reviewTransaction(tx, U, id, cat, "monthly pay"));
    const row = (await x.db.withUser(U, (tx) => tx.query<{ needs_review: boolean; category_id: string; notes: string }>("SELECT needs_review, category_id, notes FROM transactions WHERE id=$1", [id])))[0]!;
    expect(row).toMatchObject({ needs_review: false, category_id: cat, notes: "monthly pay" });
    await expect(x.db.withUser(U, (tx) => x.m.reviewTransaction(tx, U, id, cat, null))).rejects.toThrow(/Nothing to review/);
    const other = pend[1]!.id;
    await expect(x.db.withUser(V, (tx) => x.m.reviewTransaction(tx, V, other, null, null))).rejects.toThrow();
  });
  it("app_user cannot read ingest tokens", async () => {
    await expect(x.db.withUser(U, (tx) => tx.query("SELECT * FROM ingest_tokens"))).rejects.toThrow();
  });
});
