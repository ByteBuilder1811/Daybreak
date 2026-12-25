import { describe, expect, it } from "vitest";
import { parseQuick } from "@/domain/finance/quick";
import { canAfford } from "@/domain/finance/afford";
import { groupAmount } from "@/components/currency";
import { parseMoney } from "@/domain/finance/money";

describe("one-line entry", () => {
  const q = (s: string) => parseQuick(s);
  it("reads the amount and payee in either order", () => {
    expect(q("250 swiggy")).toEqual({ amount: 25_000, payee: "Swiggy", daysAgo: 0, type: "expense" });
    expect(q("big basket 1,250.50")).toMatchObject({ amount: 125_050, payee: "Big Basket" });
    expect(q("₹99 Netflix")).toMatchObject({ amount: 9_900, payee: "Netflix" });
    expect(q("Rs.40 chai")).toMatchObject({ amount: 4_000, payee: "Chai" });
    expect(q("1.5k shoes")).toMatchObject({ amount: 150_000, payee: "Shoes" });
  });
  it("understands yesterday, small words and money in", () => {
    expect(q("paid 60 to auto yesterday")).toMatchObject({ amount: 6_000, payee: "Auto", daysAgo: 1 });
    expect(q("+5000 rahul")).toMatchObject({ amount: 500_000, payee: "Rahul", type: "income" });
    expect(q("got 200 from amma")).toMatchObject({ amount: 20_000, payee: "Amma", type: "income" });
  });
  it("does not mistake names with digits for money", () => {
    expect(q("7eleven 120")).toMatchObject({ amount: 12_000, payee: "7eleven" });
    expect(q("4G recharge 299")).toMatchObject({ amount: 29_900, payee: "4G recharge" });
  });
  it("a bare number is a price to check; nonsense is nothing", () => {
    expect(q("3000")).toMatchObject({ amount: 300_000, payee: "" });
    for (const s of ["", "swiggy", "0 chai", "12.345 x", "9".repeat(20)]) expect(q(s), s).toBeNull();
  });
});

describe("can I afford it", () => {
  // 10,000 left, 10 days, 1,000 a day, nothing spent today; tomorrow would get floor(10000/9)=1,111
  const base = { safeToSpend: 1_000_000, todayRemaining: 100_000, remainingDays: 10, tomorrow: 111_100 };
  it("fits today", () => expect(canAfford({ ...base, amount: 40_000 })).toEqual({ verdict: "today", leftToday: 60_000 }));
  it("exactly today's money still fits", () => expect(canAfford({ ...base, amount: 100_000 })).toEqual({ verdict: "today", leftToday: 0 }));
  it("a stretch lowers the other days: (10,000 - 4,600) / 9 = 600", () => expect(canAfford({ ...base, amount: 460_000 })).toEqual({ verdict: "stretch", perDay: 60_000, before: 111_100 }));
  it("spending everything leaves zero a day, one rupee more is a no", () => {
    expect(canAfford({ ...base, amount: 1_000_000 })).toMatchObject({ verdict: "stretch", perDay: 0 });
    expect(canAfford({ ...base, amount: 1_000_100 })).toEqual({ verdict: "no", short: 100 });
  });
  it("already short: anything is a no", () => expect(canAfford({ ...base, safeToSpend: -5_000, todayRemaining: 0, amount: 100 })).toEqual({ verdict: "no", short: 5_100 }));
  it("last day has no other days to borrow from", () => expect(canAfford({ safeToSpend: 50_000, todayRemaining: 20_000, remainingDays: 1, tomorrow: null, amount: 30_000 })).toEqual({ verdict: "last-day", left: 20_000 }));
});

describe("amounts format while typing", () => {
  it("groups the Indian way and always parses back to the same money", () => {
    expect(groupAmount("1234567.5")).toBe("12,34,567.5");
    expect(groupAmount("1,2345")).toBe("12,345");
    expect(groupAmount("1234567", "USD")).toBe("1,234,567");
    expect(groupAmount("12.")).toBe("12.");
    for (const n of ["1", "999", "1000", "100000", "98765432.75"]) expect(parseMoney(groupAmount(n))).toBe(parseMoney(n));
  });
  it("leaves what it can't read for the person to fix", () => { for (const s of ["12abc", "-5", "1.2.3", ""]) expect(groupAmount(s)).toBe(s); });
});
