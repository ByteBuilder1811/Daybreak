import { describe, expect, it } from "vitest";
import { parseAlert, suggestCategory } from "@/domain/finance/sms";

const ok = (t: string) => { const r = parseAlert(t); if (!r.ok) throw new Error(`rejected: ${r.reason}`); return r.alert; };

describe("bank alert parser", () => {
  it("UPI debit to a merchant", () => {
    const a = ok("Rs.1,249.00 debited from A/c XX1234 on 22-10-26 to VPA amazon@apl (UPI Ref No 629012345678). Not you? Call 1800.");
    expect(a).toMatchObject({ type: "expense", amount: 124_900, accountLast4: "1234", reference: "629012345678" });
    expect(a.merchant?.toLowerCase()).toContain("amazon");
  });
  it("card spend at a merchant", () => {
    const a = ok("INR 799.50 spent on HDFC Bank Card XX9876 at AMAZON PAY INDIA on 22-Oct. Avl Bal INR 10,000.00");
    expect(a).toMatchObject({ type: "expense", amount: 79_950, accountLast4: "9876" });
    expect(a.merchant?.toLowerCase()).toContain("amazon");
  });
  it("UPI credit received", () => {
    const a = ok("Rs 5,000.00 credited to A/c XX1234 on 22-10-26 by UPI from rahul@okhdfc. UPI Ref 629099998888.");
    expect(a).toMatchObject({ type: "income", amount: 500_000, reference: "629099998888" });
    expect(a.merchant).toContain("rahul");
  });
  it("salary credit", () => {
    const a = ok("INR 60,000.00 credited to your A/c XX1234 on 28-Oct. Info: NEFT-ACME CORP SALARY");
    expect(a).toMatchObject({ type: "income", amount: 6_000_000 });
  });
  it("amounts keep paise exactly", () => expect(ok("Rs 0.29 debited from A/c 1234 at SHOP").amount).toBe(29));
  it("rejects OTPs, failures, reminders and balance notes", () => {
    for (const t of [
      "123456 is your OTP for transaction of Rs 500.00 at AMAZON. Do not share.",
      "Your payment of Rs 500 failed. Amount will be refunded in 3 days",
      "Rs 1,200 will be debited on 25-Oct for your EMI. Maintain balance.",
      "Your A/c balance is Rs 10,000",
      "Hello, get 20% off on your next purchase!",
      "Request for Rs 300 received from friend@upi. Pay now",
    ]) expect(parseAlert(t).ok, t).toBe(false);
  });
  it("rejects ambiguous direction and oversized input", () => {
    expect(parseAlert("Rs 100 credited and debited somewhere").ok).toBe(false);
    expect(parseAlert("x".repeat(1001)).ok).toBe(false);
  });
  it("suggests categories by rule", () => {
    expect(suggestCategory("amazon@apl", "")).toBe("Shopping");
    expect(suggestCategory("SWIGGY", "")).toBe("Dining");
    expect(suggestCategory("random shop", "")).toBeNull();
  });
});

import { buildCapturePayload } from "@/server/push";
describe("push payload", () => {
  it("is short, names the amount and counterparty, and links to the review inbox", () => {
    const p = buildCapturePayload({ type: "expense", amount: 124_900, merchant: "amazon@apl" }, "INR", "abc");
    expect(p).toMatchObject({ title: "Paid ₹1,249 to Amazon", url: "/review", tag: "tx-abc" });
    expect(buildCapturePayload({ type: "income", amount: 500_000, merchant: null }, "INR", "d").title).toBe("Received ₹5,000");
  });
});

import { payee } from "@/lib/payee";
describe("payee names", () => {
  it("turns UPI IDs into names and leaves everything else alone", () => {
    expect(payee("amazon@apl")).toBe("Amazon");
    expect(payee("apollo.pharmacy@ybl")).toBe("Apollo Pharmacy");
    expect(payee("9876543210@ybl")).toBe("9876543210@ybl");
    expect(payee("Cafe Coffee")).toBe("Cafe Coffee");
    expect(payee("chai point")).toBe("Chai Point");
    expect(payee("me@home for dinner")).toBe("me@home for dinner");
    expect(payee("  ")).toBeNull();
    expect(payee(null)).toBeNull();
  });
});
