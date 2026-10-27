/** CSV parsing, validation and dedupe analysis. Pure; the hash function is injected (see server/imports). */
import { fmt, isValidDate, type LocalDate } from "./dates";
import { parseMoney, type Minor } from "./money";

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cur); rows.push(row); row = []; cur = "";
    } else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

/** Escape a cell; neutralise spreadsheet formula injection. */
export function csvCell(v: string | number | null | undefined): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !(typeof v === "number")) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: (string | number | null | undefined)[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Day-first only. Returns null when not a real calendar date. */
export function parseBankDate(raw: string): LocalDate | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]!; mo = +m[2]!; d = +m[3]!; }
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(s))) {
    d = +m[1]!; mo = +m[2]!; y = m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!;
  } else if ((m = /^(\d{1,2})[ -]([A-Za-z]{3})[A-Za-z]*[ ,-]*(\d{4})$/.exec(s))) {
    d = +m[1]!; mo = MONTHS.indexOf(m[2]!.toLowerCase()) + 1; y = +m[3]!;
    if (mo === 0) return null;
  } else return null;
  return isValidDate(y, mo, d) ? fmt(y, mo, d) : null;
}

export interface ColumnMapping {
  date: number;
  description: number;
  amount?: number; // signed single column
  debit?: number;
  credit?: number;
  providerId?: number;
  invertSign?: boolean; // single column where positive = spend (card statements)
}

export function detectMapping(header: string[]): Partial<ColumnMapping> {
  const find = (...names: RegExp[]) => header.findIndex((h) => names.some((r) => r.test(h.trim())));
  const idx = (n: number) => (n >= 0 ? n : undefined);
  const m: Partial<ColumnMapping> = {};
  const date = find(/^(txn |transaction |value |posting )?date$/i, /date/i);
  const desc = find(/^(description|narration|particulars|details|remarks)$/i, /narration|descri|particular|detail/i);
  if (date >= 0) m.date = date;
  if (desc >= 0) m.description = desc;
  const debit = idx(find(/^(debit|withdrawal)(\s*amt)?.*$/i, /withdraw|debit/i));
  const credit = idx(find(/^(credit|deposit)(\s*amt)?.*$/i, /deposit|credit/i));
  if (debit !== undefined && credit !== undefined) { m.debit = debit; m.credit = credit; }
  else { const a = idx(find(/^amount/i, /amount/i)); if (a !== undefined) m.amount = a; }
  const pid = idx(find(/(ref|reference|txn|transaction)\s*(no|id|number)/i, /utr|rrn/i));
  if (pid !== undefined) m.providerId = pid;
  return m;
}

export type RowStatus = "valid" | "error" | "duplicate" | "possible_duplicate";
export type ErrorCode = "INVALID_DATE" | "INVALID_AMOUNT" | "AMBIGUOUS_AMOUNT" | "ZERO_AMOUNT" | "MISSING_FIELD";
export interface AnalyzedRow {
  line: number; // 1-based physical row; header = 1
  status: RowStatus;
  errorCode?: ErrorCode;
  date?: LocalDate;
  amount?: Minor; // positive magnitude
  type?: "expense" | "income";
  description?: string;
  providerTxnId?: string | null;
  fingerprint?: string | null;
}

export interface ExistingTxIndex {
  providerIds: Set<string>;
  fingerprints: Set<string>;
  manual: Set<string>; // `${date}|${signedAmount}` of manually entered transactions
}

export const normDesc = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();

export function analyzeRows(
  rows: string[][],
  mapping: ColumnMapping,
  accountId: string,
  existing: ExistingTxIndex,
  hash: (s: string) => string,
  currency = "INR",
): AnalyzedRow[] {
  const out: AnalyzedRow[] = [];
  const seenPid = new Set<string>();
  const occurrence = new Map<string, number>();
  const cell = (r: string[], i?: number) => (i === undefined ? "" : (r[i] ?? "").trim());
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!;
    const line = i + 1;
    if (r.every((c) => c.trim() === "")) continue;
    const err = (errorCode: ErrorCode): AnalyzedRow => ({ line, status: "error", errorCode });
    const date = parseBankDate(cell(r, mapping.date));
    if (!date) { out.push(err(cell(r, mapping.date) ? "INVALID_DATE" : "MISSING_FIELD")); continue; }
    const description = cell(r, mapping.description);
    let signed: Minor | null;
    if (mapping.debit !== undefined && mapping.credit !== undefined) {
      const d = cell(r, mapping.debit), c = cell(r, mapping.credit);
      const dv = d ? parseMoney(d, currency) : null, cv = c ? parseMoney(c, currency) : null;
      if ((d && dv === null) || (c && cv === null)) { out.push(err("INVALID_AMOUNT")); continue; }
      const dNZ = dv !== null && dv !== 0, cNZ = cv !== null && cv !== 0;
      if (dNZ === cNZ) { out.push(err(dNZ ? "AMBIGUOUS_AMOUNT" : (d || c) ? "ZERO_AMOUNT" : "MISSING_FIELD")); continue; }
      signed = dNZ ? -Math.abs(dv!) : Math.abs(cv!);
    } else {
      const raw = cell(r, mapping.amount);
      if (!raw) { out.push(err("MISSING_FIELD")); continue; }
      signed = parseMoney(raw, currency);
      if (signed === null) { out.push(err("INVALID_AMOUNT")); continue; }
      if (mapping.invertSign) signed = -signed;
    }
    if (signed === 0) { out.push(err("ZERO_AMOUNT")); continue; }
    const providerTxnId = cell(r, mapping.providerId) || null;
    const base: AnalyzedRow = {
      line, status: "valid", date, amount: Math.abs(signed), type: signed < 0 ? "expense" : "income",
      description, providerTxnId, fingerprint: null,
    };
    if (providerTxnId) {
      const pid = `${accountId}:${providerTxnId}`;
      if (existing.providerIds.has(pid) || seenPid.has(pid)) { out.push({ ...base, status: "duplicate" }); continue; }
      seenPid.add(pid);
    } else {
      const b = `${accountId}|${date}|${signed}|${normDesc(description)}`;
      const n = (occurrence.get(b) ?? 0) + 1;
      occurrence.set(b, n);
      base.fingerprint = hash(`${b}|${n}`);
      if (existing.fingerprints.has(base.fingerprint)) { out.push({ ...base, status: "possible_duplicate" }); continue; }
    }
    if (existing.manual.has(`${date}|${signed}`)) { out.push({ ...base, status: "possible_duplicate" }); continue; }
    out.push(base);
  }
  return out;
}
