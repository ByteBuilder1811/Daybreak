import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { analyzeRows, csvCell, detectMapping, parseBankDate, parseCsv, toCsv, type ColumnMapping, type ExistingTxIndex } from "@/domain/finance/csv";
import { formatMoney, parseMoney } from "@/domain/finance/money";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const none = (): ExistingTxIndex => ({ providerIds: new Set(), fingerprints: new Set(), manual: new Set() });

describe("money", () => {
  it("parses decimals via strings, never floats", () => {
    expect(parseMoney("1,234.50")).toBe(123_450);
    expect(parseMoney("₹1,00,000.5")).toBe(10_000_050);
    expect(parseMoney("0.29")).toBe(29);
    expect(parseMoney("1.1")).toBe(110);
    expect(parseMoney("(500.00)")).toBe(-50_000);
    expect(parseMoney("250 Dr")).toBe(-25_000);
    expect(parseMoney("250 Cr")).toBe(25_000);
    expect(parseMoney("-12")).toBe(-1_200);
    expect(parseMoney("Rs. 1,250")).toBe(125_000);
    expect(parseMoney("1250 INR")).toBe(125_000);
    expect(parseMoney("-Rs 100")).toBe(-10_000);
    expect(parseMoney("-₹100.50")).toBe(-10_050);
  });
  it("rejects invalid or lossy input", () => {
    for (const bad of ["abc", "1.234", "", "1..2", "12,,x", "--5"]) expect(parseMoney(bad)).toBeNull();
    expect(parseMoney("1.230")).toBe(123); // trailing zero is not precision loss
  });
  it("formats with Indian grouping and explicit sign", () => {
    expect(formatMoney(10_000_050)).toBe("₹1,00,000.50");
    expect(formatMoney(-50_000)).toBe("−₹500.00");
    expect(formatMoney(100_000, "INR", { compact: true })).toBe("₹1,000");
  });
});

describe("csv parsing", () => {
  it("handles quotes, embedded commas/newlines, CRLF and BOM", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","he said ""hi"""\r\n"l1\nl2",z')).toEqual([["a", "b"], ["x, y", 'he said "hi"'], ["l1\nl2", "z"]]);
  });
  it("neutralises formula injection on export", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("@x")).toBe("'@x");
    expect(csvCell(-5)).toBe("-5");
    expect(toCsv([["a", "b,c"]])).toBe('a,"b,c"\r\n');
  });
  it("dates are day-first", () => {
    expect(parseBankDate("05/10/2026")).toBe("2026-10-05");
    expect(parseBankDate("05-10-26")).toBe("2026-10-05");
    expect(parseBankDate("5 Oct 2026")).toBe("2026-10-05");
    expect(parseBankDate("05-Oct-2026")).toBe("2026-10-05");
    expect(parseBankDate("2026-10-05")).toBe("2026-10-05");
    expect(parseBankDate("29/02/2028")).toBe("2028-02-29");
    for (const bad of ["31/02/2026", "13/31/2026", "29/02/2027", "hello", ""]) expect(parseBankDate(bad)).toBeNull();
  });
  it("detects columns", () => {
    expect(detectMapping(["Date", "Narration", "Withdrawal Amt.", "Deposit Amt.", "Chq./Ref.No."])).toMatchObject({ date: 0, description: 1, debit: 2, credit: 3 });
    expect(detectMapping(["Date", "Description", "Amount"])).toMatchObject({ date: 0, description: 1, amount: 2 });
  });
});

describe("csv analysis (spec §8 33-34)", () => {
  const dc: ColumnMapping = { date: 0, description: 1, debit: 2, credit: 3 };
  it("33 debit/credit, ambiguous and invalid rows do not block valid ones", () => {
    const rows = [["Date", "Desc", "Debit", "Credit"], ["05/10/2026", "AMAZON PAY", "1,234.50", ""], ["06/10/2026", "X", "100", "100"], ["13/31/2026", "Y", "5", ""]];
    const r = analyzeRows(rows, dc, "A", none(), hash);
    expect(r[0]).toMatchObject({ line: 2, status: "valid", date: "2026-10-05", amount: 123_450, type: "expense" });
    expect(r[1]).toMatchObject({ line: 3, status: "error", errorCode: "AMBIGUOUS_AMOUNT" });
    expect(r[2]).toMatchObject({ line: 4, status: "error", errorCode: "INVALID_DATE" });
  });
  it("34 identical rows in one file are all kept; re-import flags them", () => {
    const rows = [["Date", "Desc", "Amount"], ["10/10/2026", "CHAI", "-20.00"], ["10/10/2026", "CHAI", "-20.00"]];
    const m: ColumnMapping = { date: 0, description: 1, amount: 2 };
    const first = analyzeRows(rows, m, "A", none(), hash);
    expect(first.map((x) => x.status)).toEqual(["valid", "valid"]);
    expect(first[0]!.fingerprint).not.toBe(first[1]!.fingerprint);
    expect(first.reduce((s, x) => s - x.amount!, 0)).toBe(-4_000);
    const again = analyzeRows(rows, m, "A", { ...none(), fingerprints: new Set(first.map((x) => x.fingerprint!)) }, hash);
    expect(again.map((x) => x.status)).toEqual(["possible_duplicate", "possible_duplicate"]);
  });
  it("provider ids dedupe against DB and within the file", () => {
    const rows = [["Date", "Desc", "Amount", "Ref"], ["10/10/2026", "A", "-5", "R1"], ["10/10/2026", "B", "-5", "R1"], ["11/10/2026", "C", "-5", "R2"]];
    const m: ColumnMapping = { date: 0, description: 1, amount: 2, providerId: 3 };
    expect(analyzeRows(rows, m, "A", none(), hash).map((x) => x.status)).toEqual(["valid", "duplicate", "valid"]);
    expect(analyzeRows(rows, m, "A", { ...none(), providerIds: new Set(["A:R2"]) }, hash).map((x) => x.status)).toEqual(["valid", "duplicate", "duplicate"]);
  });
  it("matches manual entries as possible duplicates; invertSign for card statements", () => {
    const rows = [["Date", "Desc", "Amount"], ["10/10/2026", "SWIGGY", "250.00"]];
    const m: ColumnMapping = { date: 0, description: 1, amount: 2, invertSign: true };
    const r = analyzeRows(rows, m, "A", { ...none(), manual: new Set(["2026-10-10|-25000"]) }, hash);
    expect(r[0]).toMatchObject({ status: "possible_duplicate", type: "expense", amount: 25_000 });
  });
});

import { txSchema } from "@/lib/schemas";
describe("form schemas", () => {
  it("accepts an expense form that omits transfer/refund-only fields", () => {
    const r = txSchema.parse({ type: "expense", amount: "500", date: "2026-10-22", accountId: "11111111-1111-4111-8111-111111111111", status: "posted", categoryId: "" });
    expect(r).toMatchObject({ amount: 50_000, toAccountId: null, categoryId: null, originalTransactionId: null });
  });
  it("requires a destination for transfers and rejects same-account transfers", () => {
    const base = { type: "transfer", amount: "5", date: "2026-10-22", accountId: "11111111-1111-4111-8111-111111111111" };
    expect(txSchema.safeParse(base).success).toBe(false);
    expect(txSchema.safeParse({ ...base, toAccountId: base.accountId }).success).toBe(false);
    expect(txSchema.safeParse({ ...base, toAccountId: "22222222-2222-4222-8222-222222222222" }).success).toBe(true);
  });
  it("rejects zero, negative and malformed amounts and impossible dates", () => {
    const b = { type: "expense", date: "2026-10-22", accountId: "11111111-1111-4111-8111-111111111111" };
    for (const amount of ["0", "-5", "abc", "1.234"]) expect(txSchema.safeParse({ ...b, amount }).success).toBe(false);
    expect(txSchema.safeParse({ ...b, amount: "5", date: "2026-02-30" }).success).toBe(false);
  });
});

import { schemasFor } from "@/lib/schemas";
import { toInputString, unitOf } from "@/domain/finance/money";
describe("per-currency precision", () => {
  it("parses/formats JPY with no decimals and rejects fractions", () => {
    expect(parseMoney("500", "JPY")).toBe(500);
    expect(parseMoney("500.5", "JPY")).toBeNull();
    expect(formatMoney(1500, "JPY")).toBe("¥1,500");
    expect(toInputString(1500, "JPY")).toBe("1500");
    expect(toInputString(123_450, "INR")).toBe("1234.50");
    expect(unitOf("JPY")).toBe(1);
  });
  it("form schemas use the profile currency", () => {
    const base = { type: "expense", date: "2026-10-22", accountId: "11111111-1111-4111-8111-111111111111" };
    expect(schemasFor("JPY").txSchema.parse({ ...base, amount: "500" }).amount).toBe(500);
    expect(schemasFor("INR").txSchema.parse({ ...base, amount: "500" }).amount).toBe(50_000);
    expect(schemasFor("JPY").txSchema.safeParse({ ...base, amount: "5.5" }).success).toBe(false);
  });
});

import { accountSchema } from "@/lib/schemas";
describe("messages a customer can act on", () => {
  const base = { name: "Main", kind: "bank", openingAsOf: "2026-10-01", includeInSpendable: true };
  it("explains a bad optional amount or date, and still accepts blanks", () => {
    const bad = accountSchema.safeParse({ ...base, openingBalance: "12abc" });
    expect(bad.success ? "" : bad.error.issues[0]!.message).toMatch(/valid amount/);
    const date = accountSchema.safeParse({ ...base, openingBalance: "10", openingAsOf: "2026-02-30" });
    expect(date.success ? "" : date.error.issues[0]!.message).toMatch(/valid date/);
    expect(accountSchema.parse({ ...base, openingBalance: "", openingAsOf: "" })).toMatchObject({ openingBalance: null, openingAsOf: null });
  });
});
