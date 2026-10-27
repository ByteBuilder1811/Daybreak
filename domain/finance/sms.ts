/**
 * Parser for Indian bank / UPI transaction alerts (SMS or email text). Pure and conservative:
 * anything that is not clearly a completed debit/credit (OTPs, promos, balance enquiries, failed payments) is rejected.
 * Amounts are parsed from strings into integer minor units.
 */
import { parseMoney, type Minor } from "./money";

export interface ParsedAlert {
  type: "expense" | "income";
  amount: Minor;
  merchant: string | null;
  /** bank/UPI reference when present: the best dedupe key */
  reference: string | null;
  accountLast4: string | null;
  description: string;
}
export type ParseResult = { ok: true; alert: ParsedAlert } | { ok: false; reason: "NOT_A_TRANSACTION" | "NO_AMOUNT" | "AMBIGUOUS_DIRECTION" | "TOO_LONG" };

const REJECT = /\b(otp|one[- ]time password|verification code|login code|cvv|never share|request(ed)? for|declined|failed|unsuccessful|reversed? failed|insufficient|due (on|by)|will be debited|to be debited|autopay (set|scheduled)|mandate|statement (is )?(ready|generated)|available (bal|balance) (is|:)? ?(rs|inr)[^a-z]*$)\b/i;
const AMOUNT = /(?:rs\.?|inr|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;
const DEBIT = /\b(debited|spent|paid|purchase|withdrawn|sent|transferred to|payment of|txn of|debit)\b/i;
const CREDIT = /\b(credited|received|deposited|refund(ed)?|credit)\b/i;

function clean(s: string) { return s.replace(/\s+/g, " ").trim(); }

export function parseAlert(raw: string): ParseResult {
  if (raw.length > 1000) return { ok: false, reason: "TOO_LONG" };
  const text = clean(raw);
  if (REJECT.test(text) && !/\b(debited|credited)\b/i.test(text)) return { ok: false, reason: "NOT_A_TRANSACTION" };
  if (/\b(otp|one[- ]time password|verification code)\b/i.test(text)) return { ok: false, reason: "NOT_A_TRANSACTION" };
  // future-tense reminders are not completed transactions
  if (/\b(will be|to be|shall be|would be|is due)\b[^.]{0,20}\b(debited|credited|charged|deducted)\b/i.test(text)) return { ok: false, reason: "NOT_A_TRANSACTION" };

  const debit = DEBIT.test(text), credit = CREDIT.test(text);
  if (!debit && !credit) return { ok: false, reason: "NOT_A_TRANSACTION" };
  const am = AMOUNT.exec(text);
  if (!am) return { ok: false, reason: "NO_AMOUNT" };
  const amount = parseMoney(am[1]!);
  if (amount === null || amount <= 0) return { ok: false, reason: "NO_AMOUNT" };

  // Direction: prefer the first strong keyword that appears; "credited ... debited from" style texts are ambiguous
  const dIdx = text.search(DEBIT), cIdx = text.search(CREDIT);
  let type: "expense" | "income";
  if (debit && credit) {
    // e.g. "Rs 500 debited from A/c ... credited to X" (a payment) or "credited to A/c ... debited from X" (money received)
    if (/credited (to|in) (a\/c|account)|a\/c [x*0-9]+ (is )?credited/i.test(text)) type = "income";
    else if (/debited (from|in) (a\/c|account)|a\/c [x*0-9]+ (is )?debited/i.test(text)) type = "expense";
    else return { ok: false, reason: "AMBIGUOUS_DIRECTION" };
  } else type = debit ? "expense" : "income";
  void dIdx; void cIdx;

  const last4 = /(?:a\/c|acct|account|card)\s*(?:no\.?)?\s*(?:ending\s*)?[x*]*\s*([0-9]{3,4})\b/i.exec(text)?.[1] ?? null;
  const ref = /(?:upi\s*)?(?:ref(?:erence)?\.?\s*(?:no\.?|number|id)?|rrn|utr|txn\s*(?:id|no)|transaction\s*(?:id|no))\s*[:\-]?\s*([A-Za-z0-9]{8,22})/i.exec(text)?.[1] ?? null;

  let merchant: string | null = null;
  const m =
    /\b(?:at|to|towards|vpa|info:?|merchant)\s*[:\-]?\s*([A-Za-z0-9@._&' \-]{2,40}?)(?=\s+(?:on|via|using|ref|upi|txn|avl|avail|bal|from|a\/c|rrn|utr)|\s*[(.,;]|$)/i.exec(text);
  if (m) merchant = m[1]!.replace(/^(?:the|a|vpa)\s+/i, "").trim();
  if (type === "income") {
    const f = /\b(?:from|by)\s*[:\-]?\s*([A-Za-z0-9@._&' \-]{2,40}?)(?=\s+(?:on|via|ref|upi|txn|avl|avail|bal|a\/c|rrn|utr)|\s*[(.,;]|$)/i.exec(text);
    if (f) merchant = f[1]!.trim();
  }
  if (merchant && /^(a\/c|account|your|bank|card|rs|inr)\b/i.test(merchant)) merchant = null;
  return { ok: true, alert: { type, amount, merchant, reference: ref, accountLast4: last4, description: text.slice(0, 200) } };
}

const RULES: [RegExp, string][] = [
  [/amazon|flipkart|myntra|ajio|meesho|nykaa|croma/i, "Shopping"],
  [/swiggy|zomato|dominos|mcdonald|kfc|starbucks|cafe|restaurant|eatsure/i, "Dining"],
  [/bigbasket|blinkit|zepto|dmart|instamart|grofers|reliance fresh|more retail/i, "Groceries"],
  [/uber|ola|rapido|irctc|redbus|metro|fastag|indigo|air india|makemytrip/i, "Transport"],
  [/netflix|spotify|hotstar|prime video|bookmyshow|youtube|sonyliv|jiocinema/i, "Entertainment"],
  [/airtel|jio|vodafone|vi |bsnl|electricity|bescom|tata power|adani|gas|water bill|broadband|act fibernet/i, "Utilities"],
  [/apollo|pharmeasy|1mg|netmeds|hospital|clinic|medplus|practo/i, "Health"],
  [/rent|landlord|nobroker/i, "Rent & Housing"],
  [/salary|payroll/i, "Salary"],
];
/** Rule-based category name suggestion (no AI). */
export function suggestCategory(merchant: string | null, text: string): string | null {
  const hay = `${merchant ?? ""} ${text}`;
  for (const [re, name] of RULES) if (re.test(hay)) return name;
  return null;
}
