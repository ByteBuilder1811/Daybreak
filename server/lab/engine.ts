import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { withAdmin, withUser, type Tx } from "../db";
import { backoffMs, decide, type EventType, type PaymentStatus } from "@/domain/payments/machine";

export const MAX_TRIES = 5;
/** how long an early refund waits for its payment before being parked for a human */
export const DEFER_LIMIT_MS = 24 * 3600_000;
export const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export interface Payment { id: string; amount_minor: number; currency: string; status: PaymentStatus; refunded_minor: number; attempt: number; captured_attempt?: number | null; label: string | null }

export class LabError extends Error {
  constructor(message: string, readonly http = 400) { super(message); }
}

// ---------------------------------------------------------------- webhook signing
let master: string | null = null;
function masterSecret(): string {
  if (master) return master;
  if (process.env.LAB_WEBHOOK_SECRET) return (master = process.env.LAB_WEBHOOK_SECRET);
  if (process.env.PGLITE_DIR === "memory") return (master = crypto.randomBytes(32).toString("hex"));
  // several instances sharing a database must share the secret, so it cannot be generated per machine
  if (process.env.DATABASE_URL && process.env.NODE_ENV === "production") throw new Error("LAB_WEBHOOK_SECRET must be set");
  const file = path.join(process.cwd(), ".data", "lab-webhook-secret");
  let stored = "";
  try { stored = fs.readFileSync(file, "utf8").trim(); } catch { /* first run */ }
  if (stored.length >= 32) return (master = stored);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fresh = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(`${file}.tmp`, fresh, { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file); // never leave a half-written secret behind
  return (master = fresh);
}
const accountSecret = (userId: string) => crypto.createHmac("sha256", masterSecret()).update(userId).digest("hex");

/** Signature over `timestamp.body`, so a captured request cannot be replayed with a new timestamp. */
export function sign(userId: string, timestamp: number, body: string): string {
  return crypto.createHmac("sha256", accountSecret(userId)).update(`${timestamp}.${body}`).digest("hex");
}
export function verifySignature(userId: string, timestamp: number, body: string, signature: string, now = Date.now()) {
  if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > 5 * 60_000) return false;
  const a = Buffer.from(sign(userId, timestamp, body), "hex"), b = Buffer.from(signature, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------------------------------------------------------------- idempotent payment API
const text = (min: number, max: number) => z.string().min(min).max(max).refine((v) => !v.includes("\u0000"), "invalid character");
export const createSchema = z.object({ amount: z.number().int().positive().max(100_000_000), label: text(0, 80).optional() });

/**
 * Same key + same body -> the original response, however many times or concurrently it is sent.
 * Same key + different body -> 422. The key row and the payment are written in ONE transaction;
 * a concurrent duplicate blocks on the primary key until the first commits, then reads its response.
 */
export async function createPayment(userId: string, key: string, input: z.infer<typeof createSchema>): Promise<{ payment: Payment; replayed: boolean }> {
  if (key.length < 8 || key.length > 100) throw new LabError("Idempotency-Key must be 8-100 characters.");
  const hash = sha(JSON.stringify([input.amount, input.label ?? null]));
  return withUser(userId, async (tx) => {
    const claimed = await tx.query(
      "INSERT INTO lab_idempotency_keys(user_id,key,request_hash) VALUES ($1,$2,$3) ON CONFLICT (user_id,key) DO NOTHING RETURNING key", [userId, key, hash]);
    if (!claimed.length) {
      const prior = (await tx.query<{ request_hash: string; response: Payment }>("SELECT request_hash, response FROM lab_idempotency_keys WHERE key=$1", [key]))[0]!;
      if (prior.request_hash !== hash) throw new LabError("This Idempotency-Key was already used with a different request.", 422);
      return { payment: prior.response, replayed: true };
    }
    const payment = (await tx.query<Payment>(
      `INSERT INTO lab_payments(user_id,amount_minor,label) VALUES ($1,$2,$3)
       RETURNING id,amount_minor,currency,status,refunded_minor,attempt,label`, [userId, input.amount, input.label ?? null]))[0]!;
    await tx.query("INSERT INTO lab_provider_payments(payment_id,user_id,status,amount_minor) VALUES ($1,$2,'pending',$3)", [payment.id, userId, input.amount]);
    await log(tx, userId, payment.id, "payment created", null, "created");
    await tx.query("UPDATE lab_idempotency_keys SET response=$2 WHERE key=$1", [key, JSON.stringify(payment)]);
    return { payment, replayed: false };
  });
}

/** A failed payment may be retried as a new attempt. Row lock makes two concurrent retries produce one. */
export async function retryPayment(userId: string, paymentId: string): Promise<number> {
  return withUser(userId, async (tx) => {
    const p = await lockPayment(tx, paymentId);
    if (p.status !== "failed") throw new LabError(`Only failed payments can be retried (this one is ${p.status}).`, 409);
    const charged = await tx.query("SELECT 1 FROM lab_provider_payments WHERE payment_id=$1 AND status='succeeded'", [paymentId]);
    if (charged.length) throw new LabError("The provider reports this payment as successful. Reconcile instead of retrying.", 409);
    await tx.query("UPDATE lab_payments SET status='created', attempt=attempt+1, updated_at=now() WHERE id=$1", [paymentId]);
    await tx.query("INSERT INTO lab_provider_payments(payment_id,attempt,user_id,status,amount_minor) VALUES ($1,$2,$3,'pending',$4)", [paymentId, p.attempt + 1, userId, p.amount_minor]);
    await log(tx, userId, paymentId, `retry started (attempt ${p.attempt + 1})`, "failed", "created");
    return p.attempt + 1;
  });
}

// ---------------------------------------------------------------- webhook inbox
export const webhookSchema = z.object({
  id: text(4, 100),
  type: z.enum(["payment.pending", "payment.succeeded", "payment.failed", "refund.succeeded"]),
  paymentId: z.string().uuid(),
  amount: z.number().int().positive().max(100_000_000),
  attempt: z.number().int().min(1).max(1000).default(1),
  refundId: text(1, 100).optional(),
}).refine((w) => (w.type === "refund.succeeded") === Boolean(w.refundId), "refundId is required for refunds only");
export type Webhook = z.input<typeof webhookSchema>;

/** Persist first, process later: the webhook answers as soon as the event is durably stored. */
export async function enqueue(userId: string, w: Webhook, opts: { failTimes?: number } = {}): Promise<"queued" | "duplicate"> {
  const e = webhookSchema.parse(w);
  const hash = sha(JSON.stringify([e.type, e.paymentId, e.amount, e.attempt, e.refundId ?? null]));
  return withUser(userId, async (tx) => {
    const own = await tx.query("SELECT 1 FROM lab_payments WHERE id=$1", [e.paymentId]);
    if (!own.length) throw new LabError("Unknown payment.", 404);
    const inserted = await tx.query(
      `INSERT INTO lab_events(user_id,provider_event_id,payment_id,type,amount_minor,attempt,refund_id,payload_hash,fail_times)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (user_id,provider_event_id) DO NOTHING RETURNING id`,
      [userId, e.id, e.paymentId, e.type, e.amount, e.attempt, e.refundId ?? null, hash, opts.failTimes ?? 0]);
    if (inserted.length) return "queued";
    const prior = (await tx.query<{ payload_hash: string; payment_id: string }>(
      "UPDATE lab_events SET delivery_count = delivery_count + 1 WHERE provider_event_id=$1 RETURNING payload_hash, payment_id", [e.id]))[0]!;
    const conflict = prior.payload_hash !== hash;
    await log(tx, userId, prior.payment_id, conflict ? `event ${e.id} redelivered with DIFFERENT content; original kept` : `duplicate delivery of ${e.id} ignored`, null, null, conflict ? "error" : "info");
    return "duplicate";
  });
}

export async function receiveWebhook(userId: string, timestamp: number, body: string, signature: string) {
  if (!verifySignature(userId, timestamp, body, signature)) throw new LabError("Invalid signature.", 401);
  let json: unknown;
  try { json = JSON.parse(body); } catch { throw new LabError("Body is not JSON."); }
  const parsed = webhookSchema.safeParse(json);
  if (!parsed.success) throw new LabError("Invalid event.");
  return enqueue(userId, parsed.data);
}

// ---------------------------------------------------------------- processing
interface EventRow { id: string; payment_id: string; type: EventType; amount_minor: number; attempt: number; refund_id: string | null; tries: number; defers: number; fail_times: number; provider_event_id: string; received_at: string | Date }

async function log(tx: Tx, userId: string, paymentId: string, message: string, from: string | null, to: string | null, level: "info" | "warn" | "error" = "info") {
  await tx.query("INSERT INTO lab_log(user_id,payment_id,level,message,from_status,to_status) VALUES ($1,$2,$3,$4,$5,$6)", [userId, paymentId, level, message, from, to]);
}
async function lockPayment(tx: Tx, id: string): Promise<Payment> {
  const p = (await tx.query<Payment>("SELECT * FROM lab_payments WHERE id=$1 FOR NO KEY UPDATE", [id]))[0];
  if (!p) throw new LabError("Unknown payment.", 404);
  return p;
}

/**
 * Process at most one due event, in one transaction: claim (SKIP LOCKED), lock the payment (FOR NO KEY UPDATE, so new events can still be stored),
 * decide, write ledger + status + log, mark the event. A refund that is early just waits (no failure counted). A crash anywhere rolls all of it back and releases
 * the locks; the failure is then recorded separately and retried with backoff, then dead-lettered.
 */
export async function processNext(userId: string): Promise<boolean> {
  let claimed: EventRow | undefined;
  try {
    return await withUser(userId, async (tx) => {
      const e = (await tx.query<EventRow>(
        `SELECT * FROM lab_events WHERE status='queued' AND next_attempt_at <= clock_timestamp()
          ORDER BY next_attempt_at, received_at LIMIT 1 FOR UPDATE SKIP LOCKED`))[0];
      if (!e) return false;
      claimed = e;
      const p = await lockPayment(tx, e.payment_id);
      let d = decide({ status: p.status, amount: p.amount_minor, refunded: p.refunded_minor, attempt: p.attempt, capturedAttempt: p.captured_attempt }, { type: e.type, amount: e.amount_minor, attempt: e.attempt });
      if (e.refund_id && d.kind !== "defer") {
        // same refund announced under a different event id
        const seen = (await tx.query<{ amount_minor: number }>("SELECT amount_minor FROM lab_ledger WHERE payment_id=$1 AND refund_id=$2", [p.id, e.refund_id]))[0];
        if (seen) d = -Number(seen.amount_minor) === Number(e.amount_minor)
          ? { kind: "ignore", reason: `refund ${e.refund_id} already applied` }
          : { kind: "reject", reason: `refund ${e.refund_id} was already applied with a different amount` };
      }
      const finish = (status: string, outcome: string) => tx.query("UPDATE lab_events SET status=$2, outcome=$3, tries=tries+1 WHERE id=$1", [e.id, status, outcome]);

      if (d.kind === "apply") {
        if (d.ledger)
          await tx.query("INSERT INTO lab_ledger(user_id,payment_id,event_id,kind,refund_id,amount_minor) VALUES ($1,$2,$3,$4,$5,$6)", [userId, p.id, e.id, d.ledger.type, e.refund_id, d.ledger.amount]);
        if (e.fail_times > e.tries) throw new Error("injected crash after ledger write, before commit");
        await tx.query("UPDATE lab_payments SET status=$2, refunded_minor=$3, captured_attempt=COALESCE(captured_attempt,$4), updated_at=now() WHERE id=$1", [p.id, d.status, d.refunded, d.ledger?.type === "capture" ? e.attempt : null]);
        if (d.ledger?.type === "capture")
          // wake refunds that were waiting. SKIP LOCKED: one already claimed by a worker runs after us anyway (and waiting would deadlock)
          await tx.query(
            `UPDATE lab_events SET next_attempt_at=clock_timestamp() WHERE id IN (
               SELECT id FROM lab_events WHERE payment_id=$1 AND type='refund.succeeded' AND status='queued' AND id<>$2 FOR UPDATE SKIP LOCKED)`, [p.id, e.id]);
        await log(tx, userId, p.id, `${e.type}: ${d.note}`, p.status, d.status);
        await finish("processed", d.note);
      } else if (d.kind === "ignore") {
        await log(tx, userId, p.id, `${e.type}: ${d.reason}`, p.status, p.status, d.anomaly ? "error" : "info");
        await finish("ignored", d.reason);
      } else if (d.kind === "reject") {
        await log(tx, userId, p.id, `${e.type} rejected: ${d.reason}`, p.status, p.status, "error");
        await finish("dead", d.reason);
      } else {
        const expired = Date.now() - new Date(e.received_at).getTime() > DEFER_LIMIT_MS;
        const defers = e.defers + 1;
        await tx.query(
          `UPDATE lab_events SET defers=$2, status=$3, outcome=$4, next_attempt_at = clock_timestamp() + ($5::int * interval '1 millisecond') WHERE id=$1`,
          [e.id, defers, expired ? "dead" : "queued", d.reason, backoffMs(defers)]);
        if (defers === 1 || expired) await log(tx, userId, p.id, `${e.type}: ${d.reason}${expired ? " (waited too long, parked)" : "; waiting"}`, null, null, expired ? "error" : "warn");
      }
      return true;
    });
  } catch (err) {
    if (!claimed) throw err;
    const ev = claimed;
    await withUser(userId, async (tx) => {
      // guard on tries: if another worker already handled this event meanwhile, change nothing
      const tries = ev.tries + 1, dead = tries >= MAX_TRIES;
      const r = await tx.query(
        `UPDATE lab_events SET tries=$2, status=$3, outcome=$4, next_attempt_at = clock_timestamp() + ($5::int * interval '1 millisecond')
          WHERE id=$1 AND status='queued' AND tries=$6 RETURNING id`,
        [ev.id, tries, dead ? "dead" : "queued", (err as Error).message.slice(0, 200), backoffMs(tries), ev.tries]);
      if (r.length) await log(tx, userId, ev.payment_id, `${ev.type} attempt ${tries} failed: ${(err as Error).message.slice(0, 120)}${dead ? " (moved to dead letter)" : `; retry in ${backoffMs(tries)} ms`}`, null, null, dead ? "error" : "warn");
    });
    return true;
  }
}

/** Process everything currently due. */
export async function drain(userId: string, limit = 500): Promise<number> {
  let n = 0;
  while (n < limit && (await processNext(userId))) n++;
  return n;
}

/** One background pass over every user with due events. */
export async function drainAll(): Promise<void> {
  const users = await withAdmin((tx) => tx.query<{ user_id: string }>("SELECT DISTINCT user_id FROM lab_events WHERE status='queued' AND next_attempt_at <= clock_timestamp() LIMIT 100"));
  for (const u of users) {
    try { await drain(u.user_id, 100); } catch (e) { console.error("lab drain", (e as Error).message.slice(0, 200)); } // one user's error must not stall the rest
  }
}

/** Put a dead-lettered event back on the queue (after the cause has been fixed). */
export async function requeueDead(userId: string, eventId: string) {
  await withUser(userId, async (tx) => {
    const r = await tx.query<{ payment_id: string }>(
      "UPDATE lab_events SET status='queued', tries=0, defers=0, fail_times=0, received_at=clock_timestamp(), next_attempt_at=clock_timestamp() WHERE id=$1 AND status='dead' RETURNING payment_id", [eventId]);
    if (!r.length) throw new LabError("No dead event with that id.", 404);
    await log(tx, userId, r[0]!.payment_id, "dead-lettered event requeued by operator", null, null, "warn");
  });
}
