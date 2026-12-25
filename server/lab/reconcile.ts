import "server-only";
import { withUser } from "../db";
import { drain, enqueue, requeueDead, type Webhook } from "./engine";
import { CAPTURED, type PaymentStatus } from "@/domain/payments/machine";

export interface Finding { paymentId: string; issue: string; repair: Webhook | null }

/**
 * Compare our records with the provider's, in both directions, and check the ledger. Read-only.
 * Only "the provider has something we are missing, and it is consistent" is auto-repairable.
 * Anything that disagrees about money (amounts, extra entries) is left for a human.
 */
export async function findDiscrepancies(userId: string): Promise<Finding[]> {
  return withUser(userId, async (tx) => {
    const payments = await tx.query<{ id: string; amount_minor: number; status: PaymentStatus; refunded_minor: number; attempt: number; captured_attempt: number | null; ledger: number }>(
      `SELECT p.id, p.amount_minor, p.status, p.refunded_minor, p.attempt, p.captured_attempt,
              COALESCE((SELECT sum(l.amount_minor) FROM lab_ledger l WHERE l.payment_id=p.id),0)::bigint AS ledger
         FROM lab_payments p`);
    const attempts = await tx.query<{ payment_id: string; attempt: number; status: string; amount_minor: number }>("SELECT payment_id,attempt,status,amount_minor FROM lab_provider_payments ORDER BY attempt");
    const theirs = await tx.query<{ payment_id: string; refund_id: string; amount_minor: number }>("SELECT payment_id,refund_id,amount_minor FROM lab_provider_refunds");
    const ours = await tx.query<{ payment_id: string; refund_id: string; amount_minor: number }>("SELECT payment_id,refund_id,-amount_minor AS amount_minor FROM lab_ledger WHERE kind='refund'");

    const out: Finding[] = [];
    const human = (paymentId: string, issue: string) => out.push({ paymentId, issue: `${issue} (needs a human)`, repair: null });
    for (const p of payments) {
      const captured = CAPTURED.has(p.status);
      const mine = attempts.filter((a) => a.payment_id === p.id);
      const successes = mine.filter((a) => a.status === "succeeded");
      const latest = mine[mine.length - 1];

      if (successes.length > 1) human(p.id, `the provider charged ${successes.length} attempts: double charge`);
      const win = successes[0];
      if (win && Number(win.amount_minor) !== Number(p.amount_minor)) human(p.id, `provider charged ${win.amount_minor}, payment is for ${p.amount_minor}`);
      else if (win && !captured)
        out.push({ paymentId: p.id, issue: "provider says succeeded, we do not", repair: { id: `recon:${p.id}:success`, type: "payment.succeeded", paymentId: p.id, amount: Number(win.amount_minor), attempt: win.attempt } });
      if (!win && captured) human(p.id, "we captured but the provider has no success");
      if (!win && latest?.status === "failed" && latest.attempt === p.attempt && (p.status === "created" || p.status === "pending"))
        out.push({ paymentId: p.id, issue: "provider says failed, we are still waiting", repair: { id: `recon:${p.id}:failed:${latest.attempt}`, type: "payment.failed", paymentId: p.id, amount: Number(p.amount_minor), attempt: latest.attempt } });

      const expected = captured ? p.amount_minor - p.refunded_minor : 0;
      if (Number(p.ledger) !== expected) human(p.id, `ledger ${p.ledger} does not match status (expected ${expected})`);

      const pRefunds = theirs.filter((r) => r.payment_id === p.id);
      const oRefunds = ours.filter((r) => r.payment_id === p.id);
      for (const o of oRefunds) {
        const match = pRefunds.find((r) => r.refund_id === o.refund_id);
        if (!match) human(p.id, `we recorded refund ${o.refund_id} that the provider never made`);
        else if (Number(match.amount_minor) !== Number(o.amount_minor)) human(p.id, `refund ${o.refund_id}: provider ${match.amount_minor}, ours ${o.amount_minor}`);
      }
      let refunded = Number(p.refunded_minor);
      for (const f of pRefunds.filter((r) => !oRefunds.some((o) => o.refund_id === r.refund_id))) {
        refunded += Number(f.amount_minor);
        if (refunded > p.amount_minor) human(p.id, `provider refund ${f.refund_id} would exceed the payment`);
        else out.push({ paymentId: p.id, issue: `provider refund ${f.refund_id} not recorded`, repair: { id: `recon:${p.id}:refund:${f.refund_id}`, type: "refund.succeeded", paymentId: p.id, amount: Number(f.amount_minor), refundId: f.refund_id, attempt: 1 } });
      }
    }
    return out;
  });
}

/** Repair what can be repaired by feeding events through the normal pipeline (never by editing rows). */
export async function reconcile(userId: string) {
  const before = await findDiscrepancies(userId);
  for (const f of before) {
    if (!f.repair || (await enqueue(userId, f.repair)) !== "duplicate") continue;
    // an earlier repair with this id may have been dead-lettered; give it another chance
    const dead = await withUser(userId, (tx) => tx.query<{ id: string }>("SELECT id FROM lab_events WHERE provider_event_id=$1 AND status='dead'", [f.repair!.id]));
    if (dead[0]) await requeueDead(userId, dead[0].id);
  }
  await drain(userId);
  return { found: before, remaining: await findDiscrepancies(userId) };
}
