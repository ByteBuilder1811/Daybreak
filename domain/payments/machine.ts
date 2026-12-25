/**
 * Payment state machine. Pure: no I/O, no clock.
 * Delivery is at-least-once and unordered, so every rule must be safe under duplicates and reordering:
 *  - success is final and monotonic: nothing moves a captured payment back to pending or failed
 *  - a success from an older attempt still counts (money moved); a second one is flagged, never captured twice
 *  - a refund that arrives before its success is deferred and retried, not dropped
 *  - refunds are identified by refund id (handled by the caller) and can never exceed the captured amount
 */
export type PaymentStatus = "created" | "pending" | "failed" | "succeeded" | "partially_refunded" | "refunded";
export type EventType = "payment.pending" | "payment.succeeded" | "payment.failed" | "refund.succeeded";

export interface PaymentState {
  status: PaymentStatus;
  amount: number; // minor units
  refunded: number;
  attempt: number;
  /** which attempt actually captured the money (null until captured) */
  capturedAttempt?: number | null;
}
export interface PaymentEvent { type: EventType; amount: number; attempt: number }

export type Decision =
  | { kind: "apply"; status: PaymentStatus; refunded: number; ledger: { type: "capture" | "refund"; amount: number } | null; note: string }
  | { kind: "ignore"; reason: string; anomaly?: boolean }
  | { kind: "defer"; reason: string }
  | { kind: "reject"; reason: string };

export const CAPTURED: ReadonlySet<PaymentStatus> = new Set(["succeeded", "partially_refunded", "refunded"]);

export function decide(p: PaymentState, e: PaymentEvent): Decision {
  if (!Number.isSafeInteger(e.amount) || e.amount <= 0) return { kind: "reject", reason: "amount must be a positive integer" };
  if (e.attempt > p.attempt) return { kind: "reject", reason: `unknown attempt ${e.attempt}` };
  const captured = CAPTURED.has(p.status);

  if (e.type === "refund.succeeded") {
    if (!captured) return { kind: "defer", reason: "refund arrived before the payment succeeded" };
    const refunded = p.refunded + e.amount;
    if (refunded > p.amount) return { kind: "reject", reason: "refund would exceed the captured amount" };
    return { kind: "apply", status: refunded === p.amount ? "refunded" : "partially_refunded", refunded, ledger: { type: "refund", amount: -e.amount }, note: "refund recorded" };
  }

  if (e.amount !== p.amount) return { kind: "reject", reason: "amount does not match the payment" };

  if (e.type === "payment.succeeded") {
    if (captured) {
      return e.attempt === (p.capturedAttempt ?? p.attempt)
        ? { kind: "ignore", reason: "already captured (duplicate success)" }
        : { kind: "ignore", reason: "second success from another attempt: possible double charge at the provider", anomaly: true };
    }
    return { kind: "apply", status: "succeeded", refunded: 0, ledger: { type: "capture", amount: p.amount }, note: "payment captured" };
  }

  // pending / failed
  if (captured) return { kind: "ignore", reason: `stale ${e.type}: payment already succeeded` };
  if (e.attempt < p.attempt) return { kind: "ignore", reason: `stale ${e.type} from attempt ${e.attempt}` };
  if (e.type === "payment.pending") {
    if (p.status !== "created") return { kind: "ignore", reason: `stale pending: payment is already ${p.status}` };
    return { kind: "apply", status: "pending", refunded: 0, ledger: null, note: "awaiting provider" };
  }
  if (p.status === "failed") return { kind: "ignore", reason: "duplicate failure" };
  return { kind: "apply", status: "failed", refunded: 0, ledger: null, note: "attempt failed" };
}

/** Exponential backoff with a ceiling, in milliseconds. */
export const backoffMs = (attempts: number, base = 500, cap = 30_000) => Math.min(cap, base * 2 ** Math.max(0, attempts - 1));
