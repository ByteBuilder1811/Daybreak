import "server-only";
import crypto from "node:crypto";
import { withUser } from "../db";
import { createPayment, drain, receiveWebhook, requeueDead, retryPayment, sign, enqueue, type Webhook } from "./engine";
import { findDiscrepancies, reconcile } from "./reconcile";

/** A fake payment provider plus the failure scenarios. Synthetic data only: no money, no bank, no network. */
export const AMOUNT = 100_000; // ₹1,000

export interface Check { label: string; pass: boolean }
export interface ScenarioResult { scenario: string; paymentId: string; checks: Check[] }

const uid = () => crypto.randomUUID().slice(0, 12);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function newPayment(userId: string, label: string) {
  return (await createPayment(userId, `sim-${uid()}`, { amount: AMOUNT, label })).payment.id;
}
const event = (paymentId: string, type: Webhook["type"], extra: Partial<Webhook> = {}): Webhook => ({ id: `evt_${uid()}`, type, paymentId, amount: AMOUNT, attempt: 1, ...extra });

/** Deliver exactly as the provider would over HTTP: signed body, verified on receipt. */
async function deliver(userId: string, w: Webhook) {
  const body = JSON.stringify(w), ts = Date.now();
  return receiveWebhook(userId, ts, body, sign(userId, ts, body));
}

const providerSays = (userId: string, paymentId: string, status: "failed" | "succeeded", attempt = 1) =>
  withUser(userId, (tx) => tx.query("UPDATE lab_provider_payments SET status=$2 WHERE payment_id=$1 AND attempt=$3", [paymentId, status, attempt]));
const providerRefunds = (userId: string, paymentId: string, refundId: string, amount: number) =>
  withUser(userId, (tx) => tx.query("INSERT INTO lab_provider_refunds(payment_id,refund_id,user_id,amount_minor) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [paymentId, refundId, userId, amount]));

async function state(userId: string, paymentId: string) {
  return withUser(userId, async (tx) => ({
    p: (await tx.query<{ status: string; refunded_minor: number; attempt: number }>("SELECT status,refunded_minor,attempt FROM lab_payments WHERE id=$1", [paymentId]))[0]!,
    ledger: await tx.query<{ kind: string; amount_minor: number }>("SELECT kind,amount_minor FROM lab_ledger WHERE payment_id=$1", [paymentId]),
    events: await tx.query<{ id: string; status: string; tries: number; defers: number; delivery_count: number; type: string; outcome: string | null }>("SELECT id,status,tries,defers,delivery_count,type,outcome FROM lab_events WHERE payment_id=$1 ORDER BY received_at", [paymentId]),
  }));
}
/** Drain until no event of this payment is queued (waits out retry backoff). */
async function settle(userId: string, paymentId: string, timeoutMs = 20_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    await drain(userId);
    const s = await state(userId, paymentId);
    if (!s.events.some((e) => e.status === "queued") || Date.now() > end) return s;
    await sleep(150);
  }
}
const net = (l: { amount_minor: number }[]) => l.reduce((s, x) => s + Number(x.amount_minor), 0);
const captures = (l: { kind: string }[]) => l.filter((x) => x.kind === "capture").length;

type Scenario = (userId: string) => Promise<{ paymentId: string; checks: Check[] }>;

export const SCENARIOS: Record<string, { title: string; description: string; run: Scenario }> = {
  duplicate: {
    title: "Duplicate success webhook",
    description: "The same success notification arrives six times, five of them at once.",
    run: async (u) => {
      const id = await newPayment(u, "duplicate webhooks");
      const w = event(id, "payment.succeeded");
      await providerSays(u, id, "succeeded");
      await deliver(u, w);
      await Promise.all(Array.from({ length: 5 }, () => deliver(u, w)));
      const s = await settle(u, id);
      return { paymentId: id, checks: [
        { label: "stored as one event, six deliveries counted", pass: s.events.length === 1 && s.events[0]!.delivery_count === 6 },
        { label: "captured exactly once (₹1,000)", pass: captures(s.ledger) === 1 && net(s.ledger) === AMOUNT },
        { label: "status succeeded", pass: s.p.status === "succeeded" },
      ] };
    },
  },
  out_of_order: {
    title: "Old pending after success",
    description: "Success is processed first, then an older pending notification shows up.",
    run: async (u) => {
      const id = await newPayment(u, "out of order");
      await providerSays(u, id, "succeeded");
      await deliver(u, event(id, "payment.succeeded"));
      await settle(u, id);
      await deliver(u, event(id, "payment.pending"));
      await deliver(u, event(id, "payment.failed"));
      const s = await settle(u, id);
      return { paymentId: id, checks: [
        { label: "stays succeeded", pass: s.p.status === "succeeded" },
        { label: "both stale events ignored", pass: s.events.filter((e) => e.status === "ignored").length === 2 },
        { label: "money unchanged", pass: net(s.ledger) === AMOUNT },
      ] };
    },
  },
  concurrent: {
    title: "Simultaneous requests",
    description: "Ten identical API calls with one idempotency key, then eight success events handled by several workers.",
    run: async (u) => {
      const key = `sim-race-${uid()}`;
      const calls = await Promise.all(Array.from({ length: 10 }, () => createPayment(u, key, { amount: AMOUNT, label: "simultaneous requests" })));
      const id = calls[0]!.payment.id;
      await providerSays(u, id, "succeeded");
      await Promise.all(Array.from({ length: 8 }, () => deliver(u, event(id, "payment.succeeded"))));
      await Promise.all([drain(u), drain(u), drain(u), drain(u)]);
      const s = await settle(u, id);
      return { paymentId: id, checks: [
        { label: "ten requests created one payment", pass: new Set(calls.map((c) => c.payment.id)).size === 1 && calls.filter((c) => !c.replayed).length === 1 },
        { label: "eight success events, one capture", pass: captures(s.ledger) === 1 && net(s.ledger) === AMOUNT },
      ] };
    },
  },
  retry_refund: {
    title: "Fail, retry, then refund",
    description: "First attempt fails, the retry succeeds, a late failure arrives, then two partial refunds.",
    run: async (u) => {
      const id = await newPayment(u, "fail, retry, refund");
      await providerSays(u, id, "failed");
      await deliver(u, event(id, "payment.failed"));
      await settle(u, id);
      await retryPayment(u, id);
      await providerSays(u, id, "succeeded", 2);
      await deliver(u, event(id, "payment.succeeded", { attempt: 2 }));
      await settle(u, id);
      await deliver(u, event(id, "payment.failed", { attempt: 1 }));
      for (const [rid, amt] of [["r1", 40_000], ["r2", 60_000]] as const) {
        await providerRefunds(u, id, rid, amt);
        await deliver(u, event(id, "refund.succeeded", { amount: amt, refundId: rid }));
      }
      await deliver(u, event(id, "refund.succeeded", { amount: 40_000, refundId: "r1" })); // same refund, new event id
      const s = await settle(u, id);
      return { paymentId: id, checks: [
        { label: "ends refunded on attempt 2", pass: s.p.status === "refunded" && s.p.attempt === 2 },
        { label: "one capture and two refunds, net ₹0", pass: captures(s.ledger) === 1 && s.ledger.length === 3 && net(s.ledger) === 0 },
      ] };
    },
  },
  refund_race: {
    title: "Two refunds race",
    description: "Two ₹700 refunds for a ₹1,000 payment are sent to two workers together.",
    run: async (u) => {
      const id = await newPayment(u, "refund race");
      await providerSays(u, id, "succeeded");
      await deliver(u, event(id, "payment.succeeded"));
      await settle(u, id);
      await Promise.all(["a", "b"].map((r) => deliver(u, event(id, "refund.succeeded", { amount: 70_000, refundId: r }))));
      await Promise.all([drain(u), drain(u)]);
      const s = await settle(u, id);
      // the provider only honours one of the two; record that one
      await withUser(u, (tx) => tx.query("INSERT INTO lab_provider_refunds(payment_id,refund_id,user_id,amount_minor) SELECT payment_id,refund_id,user_id,-amount_minor FROM lab_ledger WHERE payment_id=$1 AND kind='refund' ON CONFLICT DO NOTHING", [id]));
      return { paymentId: id, checks: [
        { label: "exactly one refund applied", pass: s.ledger.filter((l) => l.kind === "refund").length === 1 && net(s.ledger) === 30_000 },
        { label: "the other rejected to dead letter", pass: s.events.filter((e) => e.status === "dead").length === 1 },
      ] };
    },
  },
  crash: {
    title: "Worker crashes mid-processing",
    description: "The processor throws after writing the ledger, twice, before it gets through.",
    run: async (u) => {
      const id = await newPayment(u, "crash recovery");
      await providerSays(u, id, "succeeded");
      await enqueue(u, event(id, "payment.succeeded"), { failTimes: 2 });
      const s = await settle(u, id);
      return { paymentId: id, checks: [
        { label: "succeeded on the third try", pass: s.events[0]!.status === "processed" && s.events[0]!.tries === 3 },
        { label: "rolled-back writes left no extra ledger rows", pass: s.ledger.length === 1 && net(s.ledger) === AMOUNT },
      ] };
    },
  },
  early_refund: {
    title: "Refund arrives before success",
    description: "The refund webhook overtakes the payment success.",
    run: async (u) => {
      const id = await newPayment(u, "early refund");
      await providerSays(u, id, "succeeded");
      await providerRefunds(u, id, "early", 25_000);
      await deliver(u, event(id, "refund.succeeded", { amount: 25_000, refundId: "early" }));
      await drain(u);
      await deliver(u, event(id, "payment.succeeded"));
      const s = await settle(u, id);
      return { paymentId: id, checks: [
        { label: "refund deferred, then applied", pass: s.p.status === "partially_refunded" && s.events.find((e) => e.type === "refund.succeeded")!.defers >= 1 },
        { label: "net ₹750", pass: net(s.ledger) === 75_000 },
      ] };
    },
  },
  lost_webhook: {
    title: "Lost webhook (reconciliation)",
    description: "The provider captured the money but the notification never arrives.",
    run: async (u) => {
      const id = await newPayment(u, "lost webhook");
      await providerSays(u, id, "succeeded");
      const before = (await findDiscrepancies(u)).filter((f) => f.paymentId === id);
      await reconcile(u);
      await reconcile(u); // running it again must change nothing
      const s = await settle(u, id);
      const after = (await findDiscrepancies(u)).filter((f) => f.paymentId === id);
      return { paymentId: id, checks: [
        { label: "mismatch detected", pass: before.length === 1 },
        { label: "repaired through the normal event pipeline", pass: s.p.status === "succeeded" && after.length === 0 },
        { label: "captured once despite two runs", pass: captures(s.ledger) === 1 },
      ] };
    },
  },
  poison: {
    title: "Poison event and dead letter",
    description: "An event keeps failing, is parked after five tries, then requeued by an operator. Takes about 8 seconds.",
    run: async (u) => {
      const id = await newPayment(u, "poison event");
      await providerSays(u, id, "succeeded");
      await enqueue(u, event(id, "payment.succeeded"), { failTimes: 99 });
      const parked = await settle(u, id);
      const eventId = parked.events[0]!.id;
      const wasDead = parked.events[0]!.status === "dead" && parked.events[0]!.tries === 5 && parked.ledger.length === 0;
      if (wasDead) await requeueDead(u, eventId);
      const s = await settle(u, id);
      return { paymentId: id, checks: [
        { label: "parked after five tries with no money recorded", pass: wasDead },
        { label: "processed once after requeue", pass: s.p.status === "succeeded" && s.ledger.length === 1 },
      ] };
    },
  },
};

export async function runScenario(userId: string, name: string): Promise<ScenarioResult> {
  const s = SCENARIOS[name];
  if (!s) throw new Error("unknown scenario");
  return { scenario: name, ...(await s.run(userId)) };
}

/** Invariants that must hold for every payment at any moment. */
export async function checkInvariants(userId: string): Promise<Check[]> {
  const rows = await withUser(userId, (tx) =>
    tx.query<{ status: string; amount_minor: number; refunded_minor: number; captures: number; net: number }>(
      `SELECT p.status, p.amount_minor, p.refunded_minor,
              count(l.id) FILTER (WHERE l.kind='capture')::int AS captures, COALESCE(sum(l.amount_minor),0)::bigint AS net
         FROM lab_payments p LEFT JOIN lab_ledger l ON l.payment_id=p.id GROUP BY p.id`));
  const captured = (s: string) => ["succeeded", "partially_refunded", "refunded"].includes(s);
  return [
    { label: "no payment captured more than once", pass: rows.every((r) => r.captures <= 1) },
    { label: "captured status and capture entry always agree", pass: rows.every((r) => captured(r.status) === (r.captures === 1)) },
    { label: "ledger net equals captured minus refunded", pass: rows.every((r) => Number(r.net) === (captured(r.status) ? r.amount_minor - r.refunded_minor : 0)) },
    { label: "refunds never exceed the payment", pass: rows.every((r) => r.refunded_minor <= r.amount_minor && Number(r.net) >= 0) },
  ];
}
