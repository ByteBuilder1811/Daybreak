/** One-line entry: "250 swiggy", "swiggy 1,250.50 yesterday", "+5000 rahul", "1.5k shoes". Pure and predictable, no AI. */
import { parseMoney, type Minor } from "./money";

export interface Quick { amount: Minor; payee: string; daysAgo: number; type: "expense" | "income" }

const WORDS = /\b(paid|spent|spend|on|at|to|for|rs\.?|inr|rupees)\b|[₹$€£]/gi;

export function parseQuick(input: string, currency = "INR"): Quick | null {
  let s = ` ${input.trim().slice(0, 120)} `;
  let type: Quick["type"] = "expense";
  if (/^\s*\+/.test(s) || /\b(received|got|salary)\b/i.test(s)) type = "income";
  let daysAgo = 0;
  s = s.replace(/\byesterday\b/i, () => { daysAgo = 1; return " "; }).replace(/\btoday\b/i, " ");
  // the amount is a number standing on its own: "7eleven" and "4G" are names, not money
  const m = /(?:^|[\s+₹$€£]|rs\.?|inr)(\d[\d,]*(?:\.\d{1,2})?)(k)?(?=\s|$)/i.exec(s);
  if (!m) return null;
  let amount = parseMoney(m[1]!, currency);
  if (amount !== null && m[2]) amount *= 1000;
  if (!amount || amount <= 0 || !Number.isSafeInteger(amount)) return null;
  const payee = (s.slice(0, m.index) + " " + s.slice(m.index + m[0].length)).replace(WORDS, " ").replace(/\b(received|got|from)\b/gi, " ").replace(/^[\s+]+/, "").replace(/\s+/g, " ").trim();
  return { amount, payee: payee && payee === payee.toLowerCase() ? payee.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase()) : payee, daysAgo, type };
}
