import { z } from "zod";
import { parseMoney } from "@/domain/finance/money";
import { parseBankDate } from "@/domain/finance/csv";

const text = (max: number) => z.string().trim().max(max);
export const money = (currency = "INR") =>
  z.string().trim().transform((s, ctx) => {
    const v = parseMoney(s, currency);
    if (v === null) { ctx.addIssue({ code: "custom", message: "Enter a valid amount, e.g. 1250.50" }); return z.NEVER; }
    return v;
  });
export const positiveMoney = (currency = "INR") => money(currency).refine((v) => v > 0, "Amount must be greater than zero");
/** Blank means "not known yet" (null). Written as one transform: a union would hide the helpful message behind "Invalid input". */
export const optionalMoney = (currency = "INR") =>
  z.string().trim().default("").transform((s, ctx) => {
    if (s === "") return null;
    const v = parseMoney(s, currency);
    if (v === null) { ctx.addIssue({ code: "custom", message: "Enter a valid amount, e.g. 1250.50" }); return z.NEVER; }
    return v;
  });
export const localDate = z.string().trim().refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && parseBankDate(s) === s, "Enter a valid date");
export const optionalDate = z.string().trim().default("").transform((s, ctx) => {
  if (s === "") return null;
  if (!localDate.safeParse(s).success) { ctx.addIssue({ code: "custom", message: "Enter a valid date" }); return z.NEVER; }
  return s;
});
const uuid = z.string().uuid();
const optUuid = z.string().trim().default("").transform((s) => (s === "" ? null : s)).pipe(z.union([z.null(), uuid]));

export const signUpSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(10, "Use at least 10 characters").max(200),
});

/** Schemas whose money fields parse with the user's currency precision. */
export function schemasFor(c = "INR") {
const accountSchema = z.object({
    name: text(80).min(1, "Name is required"),
    kind: z.enum(["bank", "cash", "wallet", "savings", "credit"]),
    openingBalance: optionalMoney(c),
    openingAsOf: optionalDate,
    includeInSpendable: z.boolean(),
  }).refine((a) => (a.openingBalance === null) === (a.openingAsOf === null), {
    message: "Provide both a starting balance and its date, or neither", path: ["openingAsOf"],
  });
  
  const txSchema = z.object({
    type: z.enum(["expense", "income", "refund", "transfer"]),
    status: z.enum(["pending", "posted", "reversed"]).default("posted"),
    amount: positiveMoney(c),
    date: localDate,
    accountId: uuid,
    toAccountId: optUuid,
    categoryId: optUuid,
    description: text(300).default(""),
    merchant: text(120).default("").transform((s) => s || null),
    notes: text(1000).default("").transform((s) => s || null),
    originalTransactionId: optUuid,
    goalId: optUuid,
  }).superRefine((t, ctx) => {
    if (t.type === "transfer") {
      if (!t.toAccountId) ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "Choose the destination account" });
      else if (t.toAccountId === t.accountId) ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "Choose a different account" });
    }
  });
  
  const settleSchema = z.object({ accountId: uuid, date: localDate });
  
  const scheduleSchema = z.object({
    kind: z.enum(["bill", "income"]),
    name: text(80).min(1, "Name is required"),
    amount: optionalMoney(c),
    isEstimate: z.boolean(),
    frequency: z.enum(["once", "weekly", "biweekly", "monthly", "yearly"]),
    anchorDate: localDate,
    endDate: optionalDate,
    categoryId: optUuid,
    accountId: optUuid,
    confirmed: z.boolean(),
  });
  
  const goalSchema = z.object({
    name: text(80).min(1, "Name is required"),
    target: positiveMoney(c),
    deadline: optionalDate,
    planned: money(c).refine((v) => v >= 0, "Cannot be negative"),
    accountId: optUuid,
    trackedSeparately: z.boolean(),
  }).refine((g) => !g.trackedSeparately || g.accountId, { message: "Pick the savings account holding this money", path: ["accountId"] });
  
  const budgetSchema = z.object({
    categoryId: optUuid,
    limit: positiveMoney(c),
    warnPercent: z.coerce.number().int().min(1).max(100),
  });
  
  
  return { accountSchema, txSchema, settleSchema, scheduleSchema, goalSchema, budgetSchema };
}
const inr = schemasFor("INR");
export const { accountSchema, txSchema, settleSchema, scheduleSchema, goalSchema, budgetSchema } = inr;

export const profileSchema = z.object({
  displayName: text(80).default(""),
  currency: z.string().regex(/^[A-Z]{3}$/),
  timezone: z.string().refine((tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } }, "Unknown timezone"),
  budgetStartDay: z.coerce.number().int().min(1).max(31),
});

/** Convert FormData to a plain object; checkboxes become booleans via names listed. */
export function formToObject(fd: FormData, booleans: string[] = []): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") o[k] = v;
  for (const b of booleans) o[b] = fd.get(b) === "on" || fd.get(b) === "true";
  return o;
}

export type ActionState = { error?: string; fieldErrors?: Record<string, string>; ok?: string; undo?: { kind: "add" | "delete" | "settle" | "skip"; id: string } } | undefined;
export function zodState(e: z.ZodError): ActionState {
  const fieldErrors: Record<string, string> = {};
  for (const i of e.issues) fieldErrors[String(i.path[0] ?? "form")] ??= i.message;
  return { error: Object.values(fieldErrors)[0] ?? "Invalid input", fieldErrors };
}
