import { describe, expect, it } from "vitest";
import { backoffMs, decide, type EventType, type PaymentState, type PaymentStatus } from "@/domain/payments/machine";

const p = (status: PaymentStatus, extra: Partial<PaymentState> = {}): PaymentState => ({ status, amount: 100_000, refunded: 0, attempt: 1, ...extra });
const ev = (type: EventType, amount = 100_000, attempt = 1) => ({ type, amount, attempt });

describe("payment state machine", () => {
  it("captures once from created, pending or failed", () => {
    for (const s of ["created", "pending", "failed"] as const)
      expect(decide(p(s), ev("payment.succeeded"))).toMatchObject({ kind: "apply", status: "succeeded", ledger: { type: "capture", amount: 100_000 } });
  });
  it("never captures twice; a second attempt's success is flagged", () => {
    for (const s of ["succeeded", "partially_refunded", "refunded"] as const) expect(decide(p(s), ev("payment.succeeded")).kind).toBe("ignore");
    expect(decide(p("succeeded", { attempt: 2 }), ev("payment.succeeded", 100_000, 1))).toMatchObject({ kind: "ignore", anomaly: true });
  });
  it("flags the double charge by the attempt that captured, not the current one", () => {
    // retried (attempt 2), then the late attempt-1 success captured first
    const late = p("succeeded", { attempt: 2, capturedAttempt: 1 });
    expect(decide(late, ev("payment.succeeded", 100_000, 2))).toMatchObject({ kind: "ignore", anomaly: true });
    expect(decide(late, ev("payment.succeeded", 100_000, 1))).not.toHaveProperty("anomaly");
  });
  it("stale pending or failed never moves a captured payment back", () => {
    for (const s of ["succeeded", "partially_refunded", "refunded"] as const)
      for (const t of ["payment.pending", "payment.failed"] as const) expect(decide(p(s), ev(t)).kind).toBe("ignore");
  });
  it("events from an older attempt are ignored, except success", () => {
    const retried = p("created", { attempt: 2 });
    expect(decide(retried, ev("payment.failed", 100_000, 1)).kind).toBe("ignore");
    expect(decide(retried, ev("payment.pending", 100_000, 1)).kind).toBe("ignore");
    expect(decide(retried, ev("payment.succeeded", 100_000, 1))).toMatchObject({ kind: "apply", status: "succeeded" });
  });
  it("pending after failed (same attempt) is stale", () => expect(decide(p("failed"), ev("payment.pending")).kind).toBe("ignore"));
  it("refunds: deferred before success, partial then full, never above the amount", () => {
    expect(decide(p("pending"), ev("refund.succeeded", 1)).kind).toBe("defer");
    expect(decide(p("succeeded"), ev("refund.succeeded", 40_000))).toMatchObject({ status: "partially_refunded", refunded: 40_000, ledger: { amount: -40_000 } });
    expect(decide(p("partially_refunded", { refunded: 40_000 }), ev("refund.succeeded", 60_000))).toMatchObject({ status: "refunded", refunded: 100_000 });
    expect(decide(p("partially_refunded", { refunded: 40_000 }), ev("refund.succeeded", 60_001)).kind).toBe("reject");
    expect(decide(p("refunded", { refunded: 100_000 }), ev("refund.succeeded", 1)).kind).toBe("reject");
  });
  it("rejects wrong amounts, bad numbers and unknown attempts", () => {
    expect(decide(p("pending"), ev("payment.succeeded", 99_999)).kind).toBe("reject");
    expect(decide(p("pending"), ev("payment.succeeded", 0)).kind).toBe("reject");
    expect(decide(p("pending"), ev("payment.succeeded", 1.5)).kind).toBe("reject");
    expect(decide(p("pending"), ev("payment.succeeded", 100_000, 3)).kind).toBe("reject");
  });
  it("backs off exponentially with a ceiling", () => expect([1, 2, 3, 4, 20].map((n) => backoffMs(n))).toEqual([500, 1000, 2000, 4000, 30_000]));

  it("no sequence of events can break the money invariant (exhaustive, 4 events deep)", () => {
    const events = [ev("payment.pending"), ev("payment.failed"), ev("payment.succeeded"), ev("refund.succeeded", 40_000), ev("refund.succeeded", 70_000)];
    const walk = (s: PaymentState, ledger: number, captures: number, depth: number) => {
      expect(captures).toBeLessThanOrEqual(1);
      expect(ledger).toBe(captures ? s.amount - s.refunded : 0);
      expect(ledger).toBeGreaterThanOrEqual(0);
      if (!depth) return;
      for (const e of events) {
        const d = decide(s, e);
        if (d.kind !== "apply") continue;
        walk({ ...s, status: d.status, refunded: d.refunded }, ledger + (d.ledger?.amount ?? 0), captures + (d.ledger?.type === "capture" ? 1 : 0), depth - 1);
      }
    };
    walk(p("created"), 0, 0, 4);
    walk(p("created", { attempt: 2 }), 0, 0, 4);
  });
});
