/**
 * Real PostgreSQL, real parallel connections, non-superuser application role.
 * (The embedded PGlite used elsewhere runs one transaction at a time, so it cannot prove anything about locking.)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PORT = 54000 + Math.floor(Math.random() * 900);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daybreak-pg-"));
const server = new EmbeddedPostgres({ databaseDir: path.join(dir, "data"), user: "postgres", password: "postgres", port: PORT, persistent: false, onLog: () => {} });

let db: typeof import("@/server/db"), lab: typeof import("@/server/lab/engine"), sim: typeof import("@/server/lab/sim"), ing: typeof import("@/server/ingest"), m: typeof import("@/server/mutations");
let U = "", V = "";

beforeAll(async () => {
  await server.initialise();
  await server.start();
  const su = server.getPgClient();
  await su.connect();
  await su.query("CREATE ROLE daybreak LOGIN CREATEROLE PASSWORD 'daybreak'");
  await su.query("CREATE DATABASE daybreak OWNER daybreak");
  await su.end();
  process.env.DATABASE_URL = `postgres://daybreak:daybreak@127.0.0.1:${PORT}/daybreak`;
  process.env.PG_POOL_MAX = "20";
  process.env.LAB_WEBHOOK_SECRET = "test-secret";
  db = await import("@/server/db"); lab = await import("@/server/lab/engine"); sim = await import("@/server/lab/sim");
  ing = await import("@/server/ingest"); m = await import("@/server/mutations");
  const mk = async (e: string) => (await db.withAdmin((tx) => tx.query<{ id: string }>("INSERT INTO users(email,password_hash) VALUES ($1,'x') RETURNING id", [e])))[0]!.id;
  U = await mk("cu@example.com"); V = await mk("cv@example.com");
  for (const id of [U, V]) await db.withUser(id, (tx) => tx.query("INSERT INTO profiles(user_id) VALUES ($1)", [id]));
});
afterAll(async () => {
  await db?.closeDb();
  await server.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

const AMOUNT = 100_000;
const pay = async (key: string) => (await lab.createPayment(U, key, { amount: AMOUNT })).payment.id;
const workers = (n: number) => Promise.all(Array.from({ length: n }, () => lab.drain(U)));
const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => db.withUser(U, (tx) => tx.query<T>(sql, params));

describe("locking and idempotency under real parallelism", () => {
  it("really does run transactions in parallel", async () => {
    const pids = await Promise.all(Array.from({ length: 8 }, () => db.withUser(U, async (tx) => (await tx.query<{ pid: number }>("SELECT pg_backend_pid() AS pid, pg_sleep(0.2)"))[0]!.pid)));
    expect(new Set(pids).size).toBe(8);
  });

  it("50 simultaneous API calls with one idempotency key create one payment", async () => {
    const r = await Promise.all(Array.from({ length: 50 }, () => lab.createPayment(U, "race-key-0001", { amount: AMOUNT })));
    expect(new Set(r.map((x) => x.payment.id)).size).toBe(1);
    expect(r.filter((x) => !x.replayed)).toHaveLength(1);
  });

  it("40 simultaneous deliveries of one webhook are stored once", async () => {
    const id = await pay("dup-key-00001");
    const w = { id: "evt_same", type: "payment.succeeded" as const, paymentId: id, amount: AMOUNT };
    const r = await Promise.all(Array.from({ length: 40 }, () => lab.enqueue(U, w)));
    expect(r.filter((x) => x === "queued")).toHaveLength(1);
    expect(await q("SELECT delivery_count FROM lab_events WHERE payment_id=$1", [id])).toEqual([{ delivery_count: 40 }]);
  });

  it("30 different success events and 8 workers: one capture, no failed transactions", async () => {
    const id = await pay("cap-key-00001");
    for (let i = 0; i < 30; i++) await lab.enqueue(U, { id: `evt_cap_${i}`, type: "payment.succeeded", paymentId: id, amount: AMOUNT });
    await workers(8);
    expect(await q("SELECT kind, amount_minor FROM lab_ledger WHERE payment_id=$1", [id])).toEqual([{ kind: "capture", amount_minor: AMOUNT }]);
    // the row lock serialised them: nobody had to fail on a constraint and retry
    expect(await q("SELECT DISTINCT tries FROM lab_events WHERE payment_id=$1", [id])).toEqual([{ tries: 1 }]);
  });

  it("10 concurrent ₹300 refunds on ₹1,000: exactly three succeed", async () => {
    const id = await pay("ref-key-00001");
    await lab.enqueue(U, { id: "evt_ref_cap", type: "payment.succeeded", paymentId: id, amount: AMOUNT });
    await workers(1);
    for (let i = 0; i < 10; i++) await lab.enqueue(U, { id: `evt_ref_${i}`, type: "refund.succeeded", paymentId: id, amount: 30_000, refundId: `r${i}` });
    await workers(10);
    expect(await q("SELECT count(*)::int AS n FROM lab_ledger WHERE payment_id=$1 AND kind='refund'", [id])).toEqual([{ n: 3 }]);
    expect(await q("SELECT status, refunded_minor FROM lab_payments WHERE id=$1", [id])).toEqual([{ status: "partially_refunded", refunded_minor: 90_000 }]);
    expect(await q("SELECT count(*)::int AS n FROM lab_events WHERE payment_id=$1 AND status='dead'", [id])).toEqual([{ n: 7 }]);
  });

  it("two concurrent retries of a failed payment start one new attempt", async () => {
    const id = await pay("retry-key-001");
    await lab.enqueue(U, { id: "evt_fail_1", type: "payment.failed", paymentId: id, amount: AMOUNT });
    await workers(1);
    const r = await Promise.allSettled([lab.retryPayment(U, id), lab.retryPayment(U, id), lab.retryPayment(U, id)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await q("SELECT attempt FROM lab_payments WHERE id=$1", [id])).toEqual([{ attempt: 2 }]);
  });

  it("load: 100 payments, 400 shuffled events arriving while 8 workers process them", async () => {
    const ids = await Promise.all(Array.from({ length: 100 }, (_, i) => pay(`load-key-${String(i).padStart(4, "0")}`)));
    const events = ids.flatMap((id, i) => [
      { id: `l_s_${i}`, type: "payment.succeeded" as const, paymentId: id, amount: AMOUNT },
      { id: `l_s_${i}`, type: "payment.succeeded" as const, paymentId: id, amount: AMOUNT }, // duplicate
      { id: `l_p_${i}`, type: "payment.pending" as const, paymentId: id, amount: AMOUNT },
      { id: `l_r_${i}`, type: "refund.succeeded" as const, paymentId: id, amount: 10_000, refundId: "only" },
    ]).sort(() => Math.random() - 0.5);
    let delivering = true;
    const send = Promise.all(events.map((e) => lab.enqueue(U, e))).finally(() => (delivering = false));
    const work = Promise.all(Array.from({ length: 8 }, async () => { while (delivering) await lab.drain(U); }));
    await Promise.all([send, work]);
    for (let i = 0; i < 40; i++) {
      await workers(8);
      const [{ n }] = (await q<{ n: number }>("SELECT count(*)::int AS n FROM lab_events WHERE status='queued' AND payment_id = ANY($1::uuid[])", [ids])) as [{ n: number }];
      if (!n) break;
      await new Promise((r) => setTimeout(r, 500)); // early refunds wait out their backoff
    }
    const totals = await q("SELECT count(*) FILTER (WHERE kind='capture')::int AS captures, count(*) FILTER (WHERE kind='refund')::int AS refunds, sum(amount_minor)::bigint AS net FROM lab_ledger WHERE payment_id = ANY($1::uuid[])", [ids]);
    expect(totals[0]).toMatchObject({ captures: 100, refunds: 100 });
    expect(Number((totals[0] as { net: string | number }).net)).toBe(100 * 90_000);
    expect(await q("SELECT DISTINCT status FROM lab_payments WHERE id = ANY($1::uuid[])", [ids])).toEqual([{ status: "partially_refunded" }]);
    expect((await sim.checkInvariants(U)).filter((c) => !c.pass)).toEqual([]);
  });

  it("every dashboard scenario passes on real Postgres", async () => {
    for (const name of Object.keys(sim.SCENARIOS)) {
      const r = await sim.runScenario(U, name);
      expect(r.checks.filter((c) => !c.pass), name).toEqual([]);
    }
  });

  it("the background worker finds and processes due events as a non-superuser", async () => {
    const id = await pay("worker-key-01");
    await lab.enqueue(U, { id: "evt_bg", type: "payment.succeeded", paymentId: id, amount: AMOUNT });
    const { startLabWorker } = await import("@/server/lab/worker");
    startLabWorker(50);
    await expect.poll(() => q("SELECT status FROM lab_payments WHERE id=$1", [id]), { timeout: 10_000 }).toEqual([{ status: "succeeded" }]);
    clearInterval((globalThis as { __labWorker?: NodeJS.Timeout }).__labWorker);
  });

  it("refunds racing their own payment: no deadlock, all apply", async () => {
    for (let n = 0; n < 15; n++) {
      const id = await pay(`wake-key-${n}-000`);
      for (let i = 0; i < 4; i++) await lab.enqueue(U, { id: `w${n}_r${i}`, type: "refund.succeeded", paymentId: id, amount: 10_000, refundId: `r${i}` });
      await lab.enqueue(U, { id: `w${n}_s`, type: "payment.succeeded", paymentId: id, amount: AMOUNT });
      await workers(5);
      await expect.poll(async () => { await workers(3); return q("SELECT refunded_minor FROM lab_payments WHERE id=$1", [id]); }, { timeout: 15_000, interval: 200 }).toEqual([{ refunded_minor: 40_000 }]);
      expect(await q("SELECT 1 FROM lab_log WHERE payment_id=$1 AND message LIKE '%deadlock%'", [id])).toHaveLength(0);
    }
  });
});

describe("the rest of the app on real Postgres", () => {
  it("row-level security isolates users", async () => {
    for (const t of ["lab_payments", "lab_events", "lab_ledger", "lab_log", "lab_provider_payments"]) expect(await db.withUser(V, (tx) => tx.query(`SELECT 1 FROM ${t}`))).toHaveLength(0);
  });
  it("alert capture works: token creation, ingest, duplicate", async () => {
    const acc = await db.withUser(U, (tx) => m.saveAccount(tx, U, { name: "Main", kind: "bank", openingBalance: 1000, openingAsOf: "2026-01-01", includeInSpendable: true }));
    const token = await ing.createIngestToken(U, "phone", acc);
    const sms = "Rs 90.00 debited from A/c XX1 at CHAI UPI Ref 730000000001";
    expect(await ing.ingestAlert(token, sms)).toMatchObject({ status: "created" });
    expect(await ing.ingestAlert(token, sms)).toEqual({ status: "duplicate" });
  });
});
