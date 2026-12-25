"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import * as auth from "./auth";
import { withUser, type Tx } from "./db";
import { getProfile, todayFor, type Profile } from "./data";
import * as m from "./mutations";
import { formToObject, profileSchema, schemasFor, signUpSchema, zodState, type ActionState } from "@/lib/schemas";
import { positiveMoney } from "@/lib/schemas";
import { FLASH_COOKIE, type Flash, type UndoKind } from "@/lib/flash";
import { formatMoney, toInputString, unitOf } from "@/domain/finance/money";
import { addDays } from "@/domain/finance/dates";
import { parseQuick } from "@/domain/finance/quick";
import { guessCategory, usualAccount } from "./habits";
import { computeSafeToSpend } from "@/domain/finance/engine";
import { loadFinance } from "./data";
import * as ing from "./ingest";
import * as push from "./push";
import { detectMapping, parseCsv, type ColumnMapping } from "@/domain/finance/csv";

type Ctx = { uid: string; tx: Tx; profile: Profile; today: string };

async function run(fn: (c: Ctx) => Promise<ActionState | void>, opts: { revalidate?: boolean } = {}): Promise<ActionState> {
  const user = await auth.getUser();
  if (!user) redirect("/login");
  try {
    const res = await withUser(user.id, async (tx) => {
      const profile = await getProfile(tx, user.id);
      return fn({ uid: user.id, tx, profile, today: todayFor(profile) });
    });
    if (opts.revalidate !== false) revalidatePath("/", "layout");
    return res ?? { ok: "Saved" };
  } catch (e) {
    if (e instanceof ZodError) return zodState(e);
    if (e instanceof m.UserError) return { error: e.message };
    if (e && typeof e === "object" && "digest" in e) throw e; // Next redirect
    const code = (e as { code?: string })?.code;
    if (code === "23505") return { error: "That already exists." };
    if (code === "23503" || code === "42501" || code === "23514") return { error: "That change isn't allowed." };
    console.error("action failed", (e as Error)?.message?.slice(0, 200)); // no payloads in logs
    return { error: "Something went wrong. Please try again." };
  }
}

/** Message shown by the toast on the next screen (readable by the page, never sensitive beyond what the page shows). */
async function flash(f: Flash) {
  (await cookies()).set(FLASH_COOKIE, JSON.stringify(f), { path: "/", maxAge: 30, sameSite: "lax", secure: auth.secureCookies() });
}
/** For button actions: report success or the reason it failed. */
async function report(res: ActionState, ok: Flash) {
  await flash(res?.error ? { text: res.error, tone: "error" } : ok);
}

const str = (fd: FormData, k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string) : "");

// ---------------- auth ----------------
async function clientKey() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "local").split(",")[0]!.trim();
}

export async function signUpAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = signUpSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodState(parsed.error);
  const sk = `signup:${await clientKey()}`;
  if (!auth.rateLimitOk(sk, Number(process.env.SIGNUP_LIMIT) || 10)) return { error: "Too many attempts. Try again later." };
  auth.rateLimitHit(sk);
  try {
    const id = await auth.signUp(parsed.data.email, parsed.data.password);
    await auth.createSession(id);
  } catch (e) {
    if (e instanceof auth.AuthError) return { error: e.message };
    throw e;
  }
  redirect("/onboarding");
}

export async function signInAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = str(fd, "email").trim(), password = str(fd, "password");
  if (!email || !password) return { error: "Enter your email and password." };
  // per-account key (independent of client-controlled headers) + per-IP key; the attempt is counted before verifying
  const lk = `login:${email.toLowerCase()}`, ik = `login-ip:${await clientKey()}`;
  if (!auth.rateLimitOk(lk) || !auth.rateLimitOk(ik, 40)) return { error: "Too many attempts. Try again in a few minutes." };
  auth.rateLimitHit(lk); auth.rateLimitHit(ik);
  try {
    await auth.createSession(await auth.signIn(email, password));
    auth.rateLimitReset(lk);
  } catch (e) {
    if (e instanceof auth.AuthError) return { error: e.message };
    throw e;
  }
  redirect("/");
}

export async function signOutAction() {
  await auth.destroySession();
  redirect("/login");
}
export async function signOutEverywhereAction() {
  const u = await auth.requireUser();
  await auth.destroyAllSessions(u.id);
  redirect("/login");
}

export async function deleteAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await auth.requireUser();
  if (str(fd, "confirm") !== "DELETE") return { error: "Type DELETE to confirm." };
  await auth.deleteAccount(u.id);
  redirect("/signup");
}

export async function wipeFinancialDataAction(_: ActionState, fd: FormData): Promise<ActionState> {
  if (str(fd, "confirm") !== "DELETE") return { error: "Type DELETE to confirm." };
  return run(async ({ tx, uid }) => {
    for (const t of ["deleted_transactions", "transactions", "schedule_occurrences", "schedules", "savings_goals", "category_budgets", "import_batches", "accounts", "lab_payments", "lab_idempotency_keys"])
      await tx.query(`DELETE FROM ${t}`);
    await tx.query("UPDATE profiles SET onboarding_done=false, onboarding_step=0 WHERE user_id=$1", [uid]);
    await m.audit(tx, uid, "data.wipe");
    return { ok: "All financial data deleted." };
  });
}

// ---------------- accounts ----------------
export async function saveAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async ({ tx, uid, profile }) => {
    const a = schemasFor(profile.currency).accountSchema.parse(formToObject(fd, ["includeInSpendable"]));
    await m.saveAccount(tx, uid, a, str(fd, "id") || undefined, profile.currency);
    return { ok: "Account saved" };
  });
}
export async function deleteAccountRowAction(fd: FormData) {
  const res = await run(async ({ tx }) => { await m.deleteAccountRow(tx, str(fd, "id")); });
  await report(res, { text: "Account deleted" });
}

// ---------------- transactions ----------------
/** "₹500 added. ₹1,426 left today": the answer people want right after spending. */
async function addedMessage({ tx, uid, profile, today }: Ctx, amount: number) {
  const money = (v: number) => formatMoney(v, profile.currency, { compact: true });
  const r = computeSafeToSpend((await loadFinance(tx, uid, profile, today)).input);
  const left = r.status === "ok" ? `. ${money(r.todayRemaining!)} left today` : r.status === "shortfall" ? `. You’re ${money(r.shortfall!)} short this period` : "";
  return `${money(amount)} added${left}`;
}
export async function saveTransactionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = str(fd, "id");
  const res = await run(async (c) => {
    const t = schemasFor(c.profile.currency).txSchema.parse(formToObject(fd));
    if (id) { await m.updateTransaction(c.tx, c.uid, id, t); return { ok: "Changes saved" }; }
    const made = await m.createTransaction(c.tx, c.uid, t);
    return { ok: await addedMessage(c, t.amount), undo: { kind: "add", id: made } };
  });
  if (!res?.ok) return res;
  await flash({ text: res.ok, undo: res.undo });
  const to = str(fd, "returnTo");
  redirect(/^\/(?![/\\])/.test(to) ? to : "/transactions");
}
/** One-line entry from the smart box: "250 swiggy". */
export async function quickAddAction(text: string): Promise<ActionState> {
  return run(async (c) => {
    const q = parseQuick(String(text ?? ""), c.profile.currency);
    if (!q) throw new m.UserError("Start with an amount, like 250 swiggy.");
    const accountId = await usualAccount(c.tx);
    if (!accountId) throw new m.UserError("Add an account first.");
    const t = schemasFor(c.profile.currency).txSchema.parse({
      type: q.type, amount: toInputString(q.amount, c.profile.currency), date: addDays(c.today, -q.daysAgo), accountId, merchant: q.payee,
      categoryId: (q.type === "expense" ? await guessCategory(c.tx, q.payee) : null) ?? "",
    });
    const id = await m.createTransaction(c.tx, c.uid, t);
    return { ok: await addedMessage(c, t.amount), undo: { kind: "add", id } };
  });
}
export async function deleteTransactionAction(fd: FormData) {
  const id = str(fd, "id");
  const res = await run(async ({ tx, uid }) => { await m.deleteTransaction(tx, uid, id); });
  await report(res, { text: "Transaction deleted", undo: { kind: "delete", id } });
  redirect("/transactions");
}
export async function undoAction(kind: UndoKind, id: string): Promise<Flash> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { text: "That can’t be undone.", tone: "error" };
  const res = await run(async ({ tx, uid }) => {
    if (kind === "add") await m.deleteTransaction(tx, uid, id);
    else if (kind === "delete") await m.restoreTransaction(tx, uid, id);
    else if (kind === "settle") await m.undoOccurrence(tx, id);
    else await m.skipOccurrence(tx, id, false);
  });
  return res?.error ? { text: res.error, tone: "error" } : { text: { add: "Removed again", delete: "Transaction restored", settle: "Marked as not paid", skip: "Back on your list" }[kind] };
}

export interface Hit { id: string; title: string; date: string; amount: number; type: string }
/** Transactions for the search palette. */
export async function searchTransactionsAction(q: string): Promise<Hit[]> {
  const term = String(q ?? "").trim().slice(0, 60);
  if (term.length < 2) return [];
  const user = await auth.getUser();
  if (!user) return [];
  const digits = /^[\d,]+$/.test(term) ? Number(term.replace(/,/g, "")) : null;
  return withUser(user.id, async (tx) => {
    const { currency } = await getProfile(tx, user.id);
    return tx.query<Hit>(
      `SELECT id, COALESCE(NULLIF(merchant,''), NULLIF(description,''), type) AS title, txn_date AS date, amount_minor AS amount, type FROM transactions
        WHERE merchant ILIKE $1 OR description ILIKE $1 OR notes ILIKE $1 OR ($2::bigint IS NOT NULL AND amount_minor = $2) ORDER BY txn_date DESC, created_at DESC LIMIT 6`,
      [`%${term.replace(/[%_\\]/g, "\\$&")}%`, digits === null || !Number.isSafeInteger(digits * unitOf(currency)) ? null : digits * unitOf(currency)]);
  });
}

// ---------------- bills & income ----------------
export async function saveScheduleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async ({ tx, uid, today, profile }) => {
    const s = schemasFor(profile.currency).scheduleSchema.parse(formToObject(fd, ["isEstimate", "confirmed"]));
    await m.saveSchedule(tx, uid, s, today, str(fd, "id") || undefined);
    return { ok: "Saved to your bills and income" };
  });
}
export async function cancelScheduleAction(fd: FormData) {
  const res = await run(async ({ tx, today }) => { await m.cancelSchedule(tx, str(fd, "id"), today); });
  await report(res, { text: "Stopped" });
}
export async function settleOccurrenceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async ({ tx, uid, today, profile }) => {
    const acc = str(fd, "accountId"), date = str(fd, "date"), amt = str(fd, "amount");
    const parsed = schemasFor(profile.currency).settleSchema.parse({ accountId: acc, date });
    const amount = amt ? positiveMoney(profile.currency).parse(amt) : null;
    await m.settleOccurrence(tx, uid, str(fd, "id"), parsed.accountId, parsed.date, today, amount);
    return { ok: "Payment recorded", undo: { kind: "settle", id: str(fd, "id") } };
  });
}
export async function undoOccurrenceAction(fd: FormData) {
  const res = await run(async ({ tx }) => { await m.undoOccurrence(tx, str(fd, "id")); });
  await report(res, { text: "Marked as not paid" });
}
export async function skipOccurrenceAction(fd: FormData) {
  const res = await run(async ({ tx }) => { await m.skipOccurrence(tx, str(fd, "id"), str(fd, "skip") === "1"); });
  await report(res, str(fd, "skip") === "1" ? { text: "Skipped this time", undo: { kind: "skip", id: str(fd, "id") } } : { text: "Back on your list" });
}

// ---------------- goals & budgets ----------------
export async function saveGoalAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async ({ tx, uid, profile }) => {
    const g = schemasFor(profile.currency).goalSchema.parse(formToObject(fd, ["trackedSeparately"]));
    await m.saveGoal(tx, uid, g, str(fd, "id") || undefined);
    return { ok: "Goal saved" };
  });
}
export async function archiveGoalAction(fd: FormData) {
  const res = await run(async ({ tx }) => { await tx.query("UPDATE savings_goals SET archived=true WHERE id=$1", [str(fd, "id")]); });
  await report(res, { text: "Goal archived" });
}
export async function contributeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async ({ tx, uid, profile }) => {
    const goal = (await tx.query<{ id: string; account_id: string | null; name: string }>("SELECT id, account_id, name FROM savings_goals WHERE id=$1", [str(fd, "id")]))[0];
    if (!goal?.account_id) throw new m.UserError("Link a savings account to this goal before moving money into it.");
    const t = schemasFor(profile.currency).txSchema.parse({
      type: "transfer", status: "posted", amount: str(fd, "amount"), date: str(fd, "date"), accountId: str(fd, "fromAccountId"),
      toAccountId: goal.account_id, description: `Savings: ${goal.name}`, goalId: goal.id,
    });
    await m.createTransaction(tx, uid, t);
    return { ok: "Transfer recorded" };
  });
}
export async function saveBudgetAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async ({ tx, uid, profile }) => { await m.saveBudget(tx, uid, schemasFor(profile.currency).budgetSchema.parse(formToObject(fd))); return { ok: "Budget saved" }; });
}
export async function deleteBudgetAction(fd: FormData) {
  const res = await run(async ({ tx }) => { await tx.query("DELETE FROM category_budgets WHERE id=$1", [str(fd, "id")]); });
  await report(res, { text: "Budget removed" });
}
export async function saveCategoryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async ({ tx, uid }) => {
    const name = str(fd, "name").trim();
    if (!name || name.length > 60) throw new m.UserError("Enter a category name (max 60 characters).");
    await tx.query("INSERT INTO categories(user_id,name) VALUES ($1,$2)", [uid, name]);
    return { ok: "Category added" };
  });
}

// ---------------- profile & onboarding ----------------
export async function saveProfileAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async ({ tx, uid }) => {
    const p = profileSchema.parse(formToObject(fd));
    await tx.query(
      "UPDATE profiles SET display_name=$2, currency=$3, timezone=$4, budget_start_day=$5, updated_at=now() WHERE user_id=$1",
      [uid, p.displayName || null, p.currency, p.timezone, p.budgetStartDay],
    );
    return { ok: "Settings saved" };
  });
}
export async function onboardingStepAction(fd: FormData) {
  const step = Number(str(fd, "step"));
  const done = str(fd, "done") === "1";
  await run(async ({ tx, uid }) => {
    await tx.query("UPDATE profiles SET onboarding_step=$2, onboarding_done=$3 WHERE user_id=$1", [uid, Math.max(0, Math.min(step, 5)), done]);
  });
  if (done) redirect("/");
}

// ---------------- review of captured transactions ----------------
export async function reviewTransactionAction(fd: FormData): Promise<ActionState> {
  return run(async ({ tx, uid }) => {
    const cat = str(fd, "categoryId"), note = str(fd, "note").trim().slice(0, 1000);
    if (cat && !/^[0-9a-f-]{36}$/i.test(cat)) throw new m.UserError("Invalid category.");
    await m.reviewTransaction(tx, uid, str(fd, "id"), cat || null, note || null);
  });
}
export async function saveReviewModeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const mode = str(fd, "mode");
  if (!["instant", "daily", "off"].includes(mode)) return { error: "Invalid choice." };
  return run(async ({ tx, uid }) => { await tx.query("UPDATE profiles SET review_mode=$2 WHERE user_id=$1", [uid, mode]); return { ok: "Preference saved" }; });
}

// ---------------- push notifications ----------------
export async function savePushSubscriptionAction(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, label: string): Promise<{ ok: boolean; error?: string }> {
  const u = await auth.requireUser();
  if (!/^https:\/\//.test(sub?.endpoint ?? "") || sub.endpoint.length > 600 || !sub?.keys?.p256dh || !sub?.keys?.auth || sub.keys.p256dh.length > 200 || sub.keys.auth.length > 100)
    return { ok: false, error: "Invalid subscription." };
  await push.saveSubscription(u.id, sub, label);
  revalidatePath("/settings");
  return { ok: true };
}
export async function removePushSubscriptionAction(endpoint: string): Promise<{ ok: boolean }> {
  const u = await auth.requireUser();
  await push.removeSubscription(u.id, endpoint);
  revalidatePath("/settings");
  return { ok: true };
}
export async function sendTestPushAction(): Promise<{ sent: number }> {
  const u = await auth.requireUser();
  const r = await push.notifyUser(u.id, { title: "Daybreak notifications are on", body: "You’ll get one like this when a payment is detected.", url: "/", tag: "test" });
  return { sent: r.sent };
}

// ---------------- alert capture ----------------
export async function createIngestTokenAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await auth.requireUser();
  const label = str(fd, "label").trim() || "My phone";
  const accountId = str(fd, "accountId");
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) return { error: "Choose the account these alerts belong to." };
  try {
    const token = await ing.createIngestToken(u.id, label, accountId);
    revalidatePath("/settings");
    return { ok: `Your capture token (shown only once — copy it now): ${token}` };
  } catch {
    return { error: "Could not create the token for that account." };
  }
}
export async function revokeIngestTokenAction(fd: FormData) {
  const u = await auth.requireUser();
  await ing.revokeIngestToken(u.id, str(fd, "id"));
  revalidatePath("/settings");
}

// ---------------- CSV import ----------------
const MAX_CSV_BYTES = 2_000_000;
const MAX_ROWS = 5000;

export interface ImportPreview {
  csv: string; filename: string; accountId: string; header: string[]; mapping: Partial<ColumnMapping>; rowsPreview?: string[][];
  analyzed?: import("@/domain/finance/csv").AnalyzedRow[]; result?: { imported: number; skipped: number; errors: number };
}
export type ImportState = (ActionState & { preview?: ImportPreview }) | undefined;

function mappingFrom(fd: FormData, header: string[]): ColumnMapping | string {
  const n = (k: string) => { const v = str(fd, k); return v === "" ? undefined : Number(v); };
  const date = n("mDate"), description = n("mDesc"), amount = n("mAmount"), debit = n("mDebit"), credit = n("mCredit");
  if (date === undefined || description === undefined) return "Choose the date and description columns.";
  if (amount === undefined && (debit === undefined || credit === undefined)) return "Choose either one amount column, or both debit and credit columns.";
  for (const v of [date, description, amount, debit, credit, n("mPid")]) if (v !== undefined && (!Number.isInteger(v) || v < 0 || v >= header.length)) return "Invalid column choice.";
  const base: ColumnMapping = { date, description, invertSign: str(fd, "invertSign") === "on" };
  if (debit !== undefined && credit !== undefined && amount === undefined) { base.debit = debit; base.credit = credit; }
  else base.amount = amount;
  const pid = n("mPid"); if (pid !== undefined) base.providerId = pid;
  return base;
}

export async function importPreviewAction(_: ImportState, fd: FormData): Promise<ImportState> {
  const accountId = str(fd, "accountId");
  let csv = str(fd, "csv"), filename = str(fd, "filename");
  const file = fd.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_CSV_BYTES) return { error: "File is too large (max 2 MB)." };
    csv = await file.text(); filename = file.name;
  }
  if (!csv) return { error: "Choose a CSV file." };
  if (!accountId) return { error: "Choose the account these transactions belong to." };
  const rows = parseCsv(csv);
  if (rows.length < 2) return { error: "The file has no data rows." };
  if (rows.length > MAX_ROWS + 1) return { error: `Too many rows (max ${MAX_ROWS}).` };
  const header = rows[0]!;
  let mapping: Partial<ColumnMapping> = detectMapping(header);
  if (fd.get("mDate") !== null) {
    const mm = mappingFrom(fd, header);
    if (typeof mm === "string") return { error: mm, preview: { csv, filename, accountId, header, mapping } };
    mapping = mm;
  }
  const complete = mapping.date !== undefined && mapping.description !== undefined && (mapping.amount !== undefined || (mapping.debit !== undefined && mapping.credit !== undefined));
  if (!complete) return { ok: "Confirm the column mapping to continue.", preview: { csv, filename, accountId, header, mapping, rowsPreview: rows.slice(1, 4) } };
  const res = await run(async ({ tx, profile }) => {
    return { preview: { csv, filename, accountId, header, mapping, rowsPreview: rows.slice(1, 4), analyzed: await m.analyzeImport(tx, accountId, rows, mapping as ColumnMapping, profile.currency) } } as never;
  }, { revalidate: false });
  return res as ImportState;
}

export async function importCommitAction(_: ImportState, fd: FormData): Promise<ImportState> {
  const csv = str(fd, "csv");
  if (!csv || csv.length > MAX_CSV_BYTES) return { error: "Import data missing." };
  const rows = parseCsv(csv);
  const mapping = mappingFrom(fd, rows[0] ?? []);
  if (typeof mapping === "string") return { error: mapping };
  const lines = fd.getAll("include").map(Number).filter((n) => Number.isInteger(n));
  const res = await run(async ({ tx, uid, profile }) => {
    const r = await m.commitImport(tx, uid, str(fd, "accountId"), str(fd, "filename"), rows, mapping, lines, profile.currency);
    return { ok: `Imported ${r.imported} transaction${r.imported === 1 ? "" : "s"}; ${r.skipped} skipped (${r.errors} with errors).`, preview: { csv: "", filename: "", accountId: "", header: [], mapping: {}, result: r } } as never;
  });
  return res as ImportState;
}
