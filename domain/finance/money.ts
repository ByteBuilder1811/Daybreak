/** Money is always an integer count of minor units (paise for INR). No floats in arithmetic. */
export type Minor = number;

const EXPONENTS: Record<string, number> = { INR: 2, USD: 2, EUR: 2, GBP: 2, AED: 2, SGD: 2, JPY: 0 };

export function exponentOf(currency: string): number {
  return EXPONENTS[currency] ?? 2;
}

export const SUPPORTED_CURRENCIES = Object.keys(EXPONENTS);

/** "1,234.50" | "₹1234.5" | "1234" -> minor units. Returns null for anything ambiguous/invalid. */
export function parseMoney(input: string, currency = "INR"): Minor | null {
  const exp = exponentOf(currency);
  let s = input.trim().replace(/[\s,]/g, "");
  let negative = false;
  const strip = () => { s = s.replace(/^(INR|USD|EUR|GBP|Rs\.?|[₹$€£])/i, ""); };
  strip();
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  if (s.startsWith("-")) { negative = !negative; s = s.slice(1); strip(); }
  else if (s.startsWith("+")) { s = s.slice(1); strip(); }
  s = s.replace(/(INR|Rs\.?)$/i, "");
  if (/(dr|cr)$/i.test(s)) {
    if (/dr$/i.test(s)) negative = !negative;
    s = s.slice(0, -2);
  }
  if (!/^\d+(\.\d+)?$/.test(s) && !/^\.\d+$/.test(s)) return null;
  const [whole = "0", fracRaw = ""] = s.split(".");
  if (fracRaw.length > exp && /[1-9]/.test(fracRaw.slice(exp))) return null; // would lose precision
  const frac = (fracRaw + "0".repeat(exp)).slice(0, exp);
  const n = Number(whole || "0") * 10 ** exp + (frac ? Number(frac) : 0);
  if (!Number.isSafeInteger(n)) return null;
  return negative ? -n : n;
}

export function formatMoney(minor: Minor, currency = "INR", opts: { sign?: boolean; compact?: boolean } = {}): string {
  const exp = exponentOf(currency);
  const abs = Math.abs(minor);
  const whole = Math.trunc(abs / 10 ** exp);
  const frac = abs % 10 ** exp;
  const locale = currency === "INR" ? "en-IN" : "en-US";
  const symbol = new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 0 })
    .formatToParts(0)
    .find((p) => p.type === "currency")?.value ?? currency;
  let body = new Intl.NumberFormat(locale).format(whole);
  if (exp > 0 && !(opts.compact && frac === 0)) body += "." + String(frac).padStart(exp, "0");
  const sign = minor < 0 ? "−" : opts.sign && minor > 0 ? "+" : "";
  return `${sign}${symbol}${body}`;
}

/** Minor units per whole currency unit (100 for INR, 1 for JPY). */
export const unitOf = (currency: string): number => 10 ** exponentOf(currency);
/** Plain decimal string for form inputs ("1250.50", or "1250" for 0-decimal currencies). */
export function toInputString(minor: Minor, currency = "INR"): string {
  const exp = exponentOf(currency);
  const abs = Math.abs(minor);
  const s = exp === 0 ? String(abs) : `${Math.trunc(abs / 10 ** exp)}.${String(abs % 10 ** exp).padStart(exp, "0")}`;
  return minor < 0 ? `-${s}` : s;
}
/** Whole-unit number for charts. */
export const toMajor = (minor: Minor, currency = "INR"): number => minor / unitOf(currency);
export function currencySymbol(currency: string): string {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency }).formatToParts(0).find((p) => p.type === "currency")?.value ?? currency;
}

/** Floor-divide, returning quotient and remainder (both integers). Positive divisor only. */
export function divmod(n: Minor, d: number): { q: Minor; r: Minor } {
  if (d <= 0) throw new Error("divisor must be positive");
  const q = Math.floor(n / d);
  return { q, r: n - q * d };
}
