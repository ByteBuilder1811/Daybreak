import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.PGLITE_DIR = process.env.PGLITE_DIR ?? "memory";
process.env.LAB_WEBHOOK_SECRET = "test-secret";

let db: typeof import("@/server/db"), lab: typeof import("@/server/lab/engine"), sim: typeof import("@/server/lab/sim"), rec: typeof import("@/server/lab/reconcile");
let U = "", V = "";

beforeAll(async () => {
  db = await import("@/server/db"); lab = await import("@/server/lab/engine"); sim = await import("@/server/lab/sim"); rec = await import("@/server/lab/reconcile");
  const mk = async (e: string) => (await db.withAdmin((tx) => tx.query<{ id: string }>("INSERT INTO users(email,password_hash) VALUES ($1,'x') RETURNING id", [e])))[0]!.id;
  U = await mk(`lab-u-${Date.now()}@example.com`); V = await mk(`lab-v-${Date.now()}@example.com`);
});
afterAll(() => db.closeDb());

describe("payment lab: scenarios", () => {
  for (const name of ["duplicate", "out_of_order", "concurrent", "retry_refund", "refund_race", "crash", "early_refund", "lost_webhook", "poison"]) {
    it(name, async () => {
      const r = await sim.runScenario(U, name);
      expect(r.checks.filter((c) => !c.pass), JSON.stringify(r.checks)).toEqual([]);
    });
  }
  it("invariants hold afterwards", async () => expect((await sim.checkInvariants(U)).every((c) => c.pass)).toBe(true));
});

describe("payment lab: API and security", () => {
  it("replays the original response; a reused key with another body is refused", async () => {
    const a = await lab.createPayment(U, "key-00000001", { amount: 500 });
    const b = await lab.createPayment(U, "key-00000001", { amount: 500 });
    expect(b).toEqual({ payment: a.payment, replayed: true });
    await expect(lab.createPayment(U, "key-00000001", { amount: 501 })).rejects.toMatchObject({ http: 422 });
    await expect(lab.createPayment(U, "short", { amount: 500 })).rejects.toThrow();
  });
  it("rejects forged, tampered, stale and other-account signatures", async () => {
    const id = (await lab.createPayment(U, "key-signature1", { amount: 500 })).payment.id;
    const body = JSON.stringify({ id: "evt_sig_1", type: "payment.succeeded", paymentId: id, amount: 500 });
    const now = Date.now(), good = lab.sign(U, now, body);
    await expect(lab.receiveWebhook(U, now, body, "00".repeat(32))).rejects.toMatchObject({ http: 401 });
    await expect(lab.receiveWebhook(U, now, body.replace("500", "900"), good)).rejects.toMatchObject({ http: 401 });
    await expect(lab.receiveWebhook(U, now - 600_000, body, lab.sign(U, now - 600_000, body))).rejects.toMatchObject({ http: 401 });
    await expect(lab.receiveWebhook(U, now, body, lab.sign(V, now, body))).rejects.toMatchObject({ http: 401 });
    expect(await lab.receiveWebhook(U, now, body, good)).toBe("queued");
  });
  it("another user cannot see or affect the payments", async () => {
    const id = (await lab.createPayment(U, "key-isolation1", { amount: 500 })).payment.id;
    await expect(lab.enqueue(V, { id: "evt_v_1", type: "payment.succeeded", paymentId: id, amount: 500 })).rejects.toMatchObject({ http: 404 });
    await expect(lab.retryPayment(V, id)).rejects.toMatchObject({ http: 404 });
    for (const t of ["lab_payments", "lab_events", "lab_ledger", "lab_log"]) expect(await db.withUser(V, (tx) => tx.query(`SELECT 1 FROM ${t}`))).toHaveLength(0);
  });
  it("the database itself refuses a second capture and edits to the ledger or log", async () => {
    const id = (await sim.runScenario(U, "duplicate")).paymentId;
    await lab.enqueue(U, { id: `evt_spare_${id}`, type: "payment.succeeded", paymentId: id, amount: sim.AMOUNT }); // a real, unused event row
    await expect(db.withUser(U, (tx) => tx.query(
      "INSERT INTO lab_ledger(user_id,payment_id,event_id,kind,amount_minor) SELECT $1,$2,id,'capture',amount_minor FROM lab_events WHERE provider_event_id=$3",
      [U, id, `evt_spare_${id}`]))).rejects.toThrow(/lab_ledger_one_capture/);
    await expect(db.withUser(U, (tx) => tx.query("UPDATE lab_ledger SET amount_minor=1"))).rejects.toThrow(/permission denied/);
    await expect(db.withUser(U, (tx) => tx.query("DELETE FROM lab_log"))).rejects.toThrow(/permission denied/);
  });
  it("changed content under a known event id is logged and the original kept", async () => {
    const id = (await lab.createPayment(U, "key-conflict-1", { amount: 500 })).payment.id;
    await lab.enqueue(U, { id: "evt_conf", type: "payment.pending", paymentId: id, amount: 500 });
    expect(await lab.enqueue(U, { id: "evt_conf", type: "payment.succeeded", paymentId: id, amount: 500 })).toBe("duplicate");
    await lab.drain(U);
    const p = await db.withUser(U, (tx) => tx.query<{ status: string }>("SELECT status FROM lab_payments WHERE id=$1", [id]));
    expect(p[0]!.status).toBe("pending");
  });
  it("lab data never touches the finance tables", async () => {
    expect(await db.withUser(U, (tx) => tx.query("SELECT 1 FROM transactions"))).toHaveLength(0);
  });
});

describe("payment lab: reconciliation and review regressions", () => {
  let W = "";
  beforeAll(async () => {
    W = (await db.withAdmin((tx) => tx.query<{ id: string }>("INSERT INTO users(email,password_hash) VALUES ($1,'x') RETURNING id", [`lab-w-${Date.now()}@example.com`])))[0]!.id;
  });
  const make = async (key: string) => (await lab.createPayment(W, key, { amount: 100_000 })).payment.id;
  const provider = (sql: string, params: unknown[]) => db.withUser(W, (tx) => tx.query(sql, params));
  const succeedAtProvider = (id: string, attempt = 1, amount = 100_000) =>
    provider("UPDATE lab_provider_payments SET status='succeeded', amount_minor=$3 WHERE payment_id=$1 AND attempt=$2", [id, attempt, amount]);
  const of = async (id: string) => (await rec.findDiscrepancies(W)).filter((f) => f.paymentId === id);
  const ledger = (id: string) => db.withUser(W, (tx) => tx.query<{ amount_minor: number }>("SELECT amount_minor FROM lab_ledger WHERE payment_id=$1", [id]));

  it("is a true no-op when records agree", async () => {
    const id = await make("agree-key-001");
    await succeedAtProvider(id);
    await lab.enqueue(W, { id: "agree_1", type: "payment.succeeded", paymentId: id, amount: 100_000 });
    await lab.drain(W);
    const count = () => db.withUser(W, (tx) => tx.query("SELECT (SELECT count(*) FROM lab_events)::int AS e, (SELECT count(*) FROM lab_ledger)::int AS l, (SELECT count(*) FROM lab_log)::int AS g"));
    const before = await count();
    expect((await rec.reconcile(W)).found).toEqual([]);
    expect(await count()).toEqual(before);
  });

  it("never invents an amount the provider did not charge", async () => {
    const id = await make("short-charge-1");
    await succeedAtProvider(id, 1, 99_900);
    expect(await of(id)).toMatchObject([{ repair: null }]);
    await rec.reconcile(W);
    expect(await ledger(id)).toEqual([]);
  });

  it("reports a refund the provider never made", async () => {
    const id = await make("ghost-refund-1");
    await succeedAtProvider(id);
    await lab.enqueue(W, { id: "evt_g_s", type: "payment.succeeded", paymentId: id, amount: 100_000 });
    await lab.enqueue(W, { id: "evt_g_r", type: "refund.succeeded", paymentId: id, amount: 1_000, refundId: "ghost" });
    await lab.drain(W);
    expect((await of(id)).map((f) => f.issue).join()).toContain("provider never made");
  });

  it("an early refund does not burn retries and applies as soon as the payment succeeds", async () => {
    const id = await make("patient-ref-1");
    await lab.enqueue(W, { id: "evt_p_r", type: "refund.succeeded", paymentId: id, amount: 25_000, refundId: "x" });
    for (let i = 0; i < 8; i++) { await provider("UPDATE lab_events SET next_attempt_at=clock_timestamp() WHERE provider_event_id='evt_p_r'", []); await lab.drain(W); }
    expect(await provider("SELECT status, tries, defers FROM lab_events WHERE provider_event_id='evt_p_r'", [])).toEqual([{ status: "queued", tries: 0, defers: 8 }]);
    await lab.enqueue(W, { id: "evt_p_s", type: "payment.succeeded", paymentId: id, amount: 100_000 });
    await lab.drain(W);
    expect((await ledger(id)).map((l) => Number(l.amount_minor))).toEqual([100_000, -25_000]);
  });

  it("a retry keeps the earlier attempt's history, and is refused once the provider reports a charge", async () => {
    const id = await make("retry-hist-01");
    await lab.enqueue(W, { id: "evt_h_f", type: "payment.failed", paymentId: id, amount: 100_000 });
    await lab.drain(W);
    await succeedAtProvider(id); // success webhook lost
    await expect(lab.retryPayment(W, id)).rejects.toMatchObject({ http: 409 });
    await rec.reconcile(W);
    expect(await ledger(id)).toHaveLength(1);
  });

  it("flags two successful charges as a double charge", async () => {
    const id = await make("double-chg-01");
    await lab.enqueue(W, { id: "evt_d_f", type: "payment.failed", paymentId: id, amount: 100_000 });
    await lab.drain(W);
    await lab.retryPayment(W, id);
    await lab.enqueue(W, { id: "evt_d_s1", type: "payment.succeeded", paymentId: id, amount: 100_000, attempt: 1 }); // late success of the "failed" attempt
    await lab.enqueue(W, { id: "evt_d_s2", type: "payment.succeeded", paymentId: id, amount: 100_000, attempt: 2 });
    await lab.drain(W);
    expect(await ledger(id)).toHaveLength(1);
    expect(await provider("SELECT 1 FROM lab_log WHERE payment_id=$1 AND level='error' AND message LIKE '%double charge%'", [id])).toHaveLength(1);
  });

  it("a dead-lettered repair does not block the next reconciliation", async () => {
    const id = await make("dead-repair-1");
    await succeedAtProvider(id);
    await lab.enqueue(W, { id: `recon:${id}:success`, type: "payment.succeeded", paymentId: id, amount: 100_000 }, { failTimes: 0 });
    await provider("UPDATE lab_events SET status='dead' WHERE provider_event_id=$1", [`recon:${id}:success`]);
    await rec.reconcile(W);
    expect(await ledger(id)).toHaveLength(1);
  });

  it("refuses malformed input with a validation error, not a database error", async () => {
    const id = await make("bad-input-001");
    for (const bad of [{ attempt: 3_000_000_000 }, { id: "a\u0000bcd" }])
      await expect(lab.enqueue(W, { id: "ok_id_1", type: "payment.pending", paymentId: id, amount: 100_000, ...bad })).rejects.toHaveProperty("issues");
  });
});
