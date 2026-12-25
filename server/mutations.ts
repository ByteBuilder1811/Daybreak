import "server-only";
import { createHash } from "node:crypto";
import type { z } from "zod";
import type { Tx as DbTx } from "./db";
import type { accountSchema, budgetSchema, goalSchema, scheduleSchema, txSchema } from "@/lib/schemas";
import { analyzeRows, type AnalyzedRow, type ColumnMapping, type ExistingTxIndex } from "@/domain/finance/csv";
import { generateOccurrences, type Freq } from "@/domain/finance/dates";

export class UserError extends Error {}

type TxInput = z.infer<typeof txSchema>;

function txParams(uid: string, t: TxInput) {
  const isTransfer = t.type === "transfer";
  return [
    uid, t.accountId, isTransfer ? t.toAccountId : null, t.type, t.status, t.amount, t.date, t.description, t.merchant,
    isTransfer ? null : t.categoryId, t.notes, t.type === "refund" ? t.originalTransactionId : null, isTransfer ? t.goalId : null,
  ];
}

export async function createTransaction(tx: DbTx, uid: string, t: TxInput): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `INSERT INTO transactions(user_id,account_id,transfer_account_id,type,status,amount_minor,txn_date,description,merchant,category_id,notes,refund_of_id,goal_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    txParams(uid, t),
  );
  await audit(tx, uid, "transaction.create", { id: rows[0]!.id });
  return rows[0]!.id;
}

export async function updateTransaction(tx: DbTx, uid: string, id: string, t: TxInput) {
  const fields = txParams(uid, t).slice(1);
  const rows = await tx.query(
    `UPDATE transactions SET account_id=$2, transfer_account_id=$3, type=$4, status=$5, amount_minor=$6, txn_date=$7,
       description=$8, merchant=$9, category_id=$10, notes=$11, refund_of_id=$12, goal_id=$13, updated_at=now()
     WHERE id=$1 RETURNING id`,
    [id, ...fields],
  );
  if (!rows.length) throw new UserError("Transaction not found.");
  await audit(tx, uid, "transaction.update", { id });
}

export async function deleteTransaction(tx: DbTx, uid: string, id: string) {
  await tx.query("DELETE FROM deleted_transactions WHERE deleted_at < now() - interval '1 day'");
  const kept = await tx.query(
    `INSERT INTO deleted_transactions(id, user_id, payload, occurrence_id)
     SELECT t.id, t.user_id, to_jsonb(t), (SELECT o.id FROM schedule_occurrences o WHERE o.txn_id = t.id) FROM transactions t WHERE t.id=$1 RETURNING id`, [id]);
  if (!kept.length) throw new UserError("Transaction not found.");
  // Releasing the occurrence first stops a deleted payment from leaving a bill silently "paid"
  await tx.query("UPDATE schedule_occurrences SET status='unpaid', txn_id=NULL WHERE txn_id=$1", [id]);
  await tx.query("DELETE FROM transactions WHERE id=$1", [id]);
  await audit(tx, uid, "transaction.delete", { id });
}

/** Put a just-deleted transaction back exactly as it was, including the bill it paid. */
export async function restoreTransaction(tx: DbTx, uid: string, id: string) {
  const t = (await tx.query<{ occurrence_id: string | null }>("SELECT occurrence_id FROM deleted_transactions WHERE id=$1", [id]))[0];
  if (!t) throw new UserError("It’s too late to undo that.");
  await tx.query("INSERT INTO transactions SELECT (jsonb_populate_record(NULL::transactions, payload)).* FROM deleted_transactions WHERE id=$1", [id]);
  // only re-pay the bill if nobody paid it again in the meantime
  if (t.occurrence_id) await tx.query("UPDATE schedule_occurrences SET status='paid', txn_id=$2 WHERE id=$1 AND status='unpaid' AND txn_id IS NULL", [t.occurrence_id, id]);
  await tx.query("DELETE FROM deleted_transactions WHERE id=$1", [id]);
  await audit(tx, uid, "transaction.restore", { id });
}

export async function audit(tx: DbTx, uid: string, action: string, detail: Record<string, unknown> = {}) {
  await tx.query("INSERT INTO audit_events(user_id, action, detail) VALUES ($1,$2,$3)", [uid, action, JSON.stringify(detail)]);
}

export async function saveAccount(tx: DbTx, uid: string, a: z.infer<typeof accountSchema>, id?: string, currency = "INR") {
  if (id) {
    const r = await tx.query(
      `UPDATE accounts SET name=$2, kind=$3, opening_balance_minor=$4, opening_as_of=$5, include_in_spendable=$6, updated_at=now() WHERE id=$1 RETURNING id`,
      [id, a.name, a.kind, a.openingBalance, a.openingAsOf, a.includeInSpendable],
    );
    if (!r.length) throw new UserError("Account not found.");
    return id;
  }
  const r = await tx.query<{ id: string }>(
    `INSERT INTO accounts(user_id,name,kind,currency,opening_balance_minor,opening_as_of,include_in_spendable) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [uid, a.name, a.kind, currency, a.openingBalance, a.openingAsOf, a.includeInSpendable],
  );
  return r[0]!.id;
}

export async function saveSchedule(tx: DbTx, uid: string, s: z.infer<typeof scheduleSchema>, today: string, id?: string) {
  if (id) {
    const r = await tx.query(
      `UPDATE schedules SET name=$2, amount_minor=$3, is_estimate=$4, frequency=$5, anchor_date=$6, end_date=$7, category_id=$8, account_id=$9, confirmed=$10, updated_at=now()
       WHERE id=$1 RETURNING id`,
      [id, s.name, s.amount, s.isEstimate, s.frequency, s.anchorDate, s.endDate, s.categoryId, s.accountId, s.confirmed],
    );
    if (!r.length) throw new UserError("Not found.");
    // future untouched occurrences are dropped and re-materialised (idempotently) from the new definition;
    // paid / skipped / linked ones are history and stay as they are
    await tx.query(
      "DELETE FROM schedule_occurrences WHERE schedule_id=$1 AND status='unpaid' AND txn_id IS NULL AND nominal_date >= $2",
      [id, today],
    );
    // untouched past occurrences that the new rule would not have produced are stale (else an edit double-counts a bill)
    const created = (await tx.query<{ created_on: string }>("SELECT created_on FROM schedules WHERE id=$1", [id]))[0]!.created_on;
    const from = s.anchorDate > created ? s.anchorDate : created;
    const keep = from < today ? generateOccurrences({ freq: s.frequency as Freq, anchor: s.anchorDate, until: s.endDate }, from, today) : [];
    await tx.query(
      "DELETE FROM schedule_occurrences WHERE schedule_id=$1 AND status='unpaid' AND txn_id IS NULL AND nominal_date < $2 AND NOT (nominal_date = ANY($3::date[]))",
      [id, today, keep],
    );
    return id;
  }
  const r = await tx.query<{ id: string }>(
    `INSERT INTO schedules(user_id,kind,name,amount_minor,is_estimate,frequency,anchor_date,created_on,end_date,category_id,account_id,confirmed)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [uid, s.kind, s.name, s.amount, s.isEstimate, s.frequency, s.anchorDate, today, s.endDate, s.categoryId, s.accountId, s.confirmed],
  );
  return r[0]!.id;
}

export async function cancelSchedule(tx: DbTx, id: string, today: string) {
  await tx.query("UPDATE schedules SET active=false, updated_at=now() WHERE id=$1", [id]);
  await tx.query("DELETE FROM schedule_occurrences WHERE schedule_id=$1 AND status='unpaid' AND txn_id IS NULL AND nominal_date >= $2", [id, today]);
}

/** Mark an occurrence paid/received by creating its linked transaction, atomically and idempotently. */
export async function settleOccurrence(tx: DbTx, uid: string, occId: string, accountId: string, date: string, today: string, amountOverride?: number | null) {
  const rows = await tx.query<{ id: string; status: string; amount_minor: number | null; kind: "bill" | "income"; name: string; category_id: string | null; txn_status: string | null }>(
    `SELECT o.id, o.status, o.amount_minor, s.kind, s.name, s.category_id, t.status AS txn_status
       FROM schedule_occurrences o JOIN schedules s ON s.id=o.schedule_id LEFT JOIN transactions t ON t.id=o.txn_id
      WHERE o.id=$1 FOR UPDATE OF o`,
    [occId],
  );
  const o = rows[0];
  if (!o) throw new UserError("Not found.");
  if (o.status === "skipped") throw new UserError("This occurrence was skipped. Unskip it first.");
  // a "paid" occurrence whose payment was reversed is effectively unpaid and may be settled again
  const reopenable = o.status === "paid" && o.txn_status === "reversed";
  if (o.status !== "unpaid" && !reopenable) return; // already settled: no duplicate financial activity
  if (date > today) throw new UserError("Record payments that have already happened. For a future payment, add a dated transaction instead.");
  const amount = amountOverride ?? o.amount_minor;
  if (!amount || amount <= 0) throw new UserError("Enter the actual amount to record this payment.");
  const t = await tx.query<{ id: string }>(
    `INSERT INTO transactions(user_id,account_id,type,status,amount_minor,txn_date,description,category_id)
     VALUES ($1,$2,$3,'posted',$4,$5,$6,$7) RETURNING id`,
    [uid, accountId, o.kind === "bill" ? "expense" : "income", amount, date, o.name, o.category_id],
  );
  await tx.query("UPDATE schedule_occurrences SET status='paid', txn_id=$2, amount_minor=$3 WHERE id=$1", [occId, t[0]!.id, amount]);
  await audit(tx, uid, `occurrence.settle`, { occId });
}

export async function undoOccurrence(tx: DbTx, occId: string) {
  const r = await tx.query<{ txn_id: string | null }>("SELECT txn_id FROM schedule_occurrences WHERE id=$1", [occId]);
  if (!r.length) throw new UserError("Not found.");
  await tx.query("UPDATE schedule_occurrences SET status='unpaid', txn_id=NULL WHERE id=$1", [occId]);
  if (r[0]!.txn_id) await tx.query("DELETE FROM transactions WHERE id=$1", [r[0]!.txn_id]);
}

export async function skipOccurrence(tx: DbTx, occId: string, skip: boolean) {
  await tx.query("UPDATE schedule_occurrences SET status=$2 WHERE id=$1 AND txn_id IS NULL", [occId, skip ? "skipped" : "unpaid"]);
}

/** Deleting an account removes its transactions; dependents are released first so nothing is left silently "paid". */
export async function deleteAccountRow(tx: DbTx, id: string) {
  const own = await tx.query("SELECT 1 FROM accounts WHERE id=$1", [id]);
  if (!own.length) throw new UserError("Account not found.");
  const linked = await tx.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM transactions WHERE transfer_account_id=$1 AND account_id<>$1", [id]);
  await tx.query(
    `UPDATE schedule_occurrences SET status='unpaid', txn_id=NULL
      WHERE txn_id IN (SELECT id FROM transactions WHERE account_id=$1 OR transfer_account_id=$1)`, [id]);
  await tx.query("UPDATE savings_goals SET tracked_separately=false, account_id=NULL WHERE account_id=$1", [id]);
  await tx.query("UPDATE schedules SET account_id=NULL WHERE account_id=$1", [id]);
  await tx.query("DELETE FROM accounts WHERE id=$1", [id]);
  return { transfersRemoved: linked[0]?.n ?? 0 };
}

/** Resolve a captured transaction: say what it was for (category + optional note). */
export async function reviewTransaction(tx: DbTx, uid: string, id: string, categoryId: string | null, note: string | null) {
  const rows = await tx.query(
    `UPDATE transactions SET category_id = COALESCE($2, category_id), notes = COALESCE($3, notes), needs_review=false, updated_at=now()
     WHERE id=$1 AND needs_review RETURNING id`, [id, categoryId, note]);
  if (!rows.length) throw new UserError("Nothing to review here — it may already be done.");
  await audit(tx, uid, "transaction.review", { id });
}

export async function saveGoal(tx: DbTx, uid: string, g: z.infer<typeof goalSchema>, id?: string) {
  if (id) {
    const r = await tx.query(
      `UPDATE savings_goals SET name=$2,target_minor=$3,deadline=$4,planned_per_period_minor=$5,account_id=$6,tracked_separately=$7,updated_at=now() WHERE id=$1 RETURNING id`,
      [id, g.name, g.target, g.deadline, g.planned, g.accountId, g.trackedSeparately],
    );
    if (!r.length) throw new UserError("Goal not found.");
    return id;
  }
  const r = await tx.query<{ id: string }>(
    `INSERT INTO savings_goals(user_id,name,target_minor,deadline,planned_per_period_minor,account_id,tracked_separately) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [uid, g.name, g.target, g.deadline, g.planned, g.accountId, g.trackedSeparately],
  );
  return r[0]!.id;
}

export async function saveBudget(tx: DbTx, uid: string, b: z.infer<typeof budgetSchema>) {
  const existing = await tx.query<{ id: string }>(
    "SELECT id FROM category_budgets WHERE category_id IS NOT DISTINCT FROM $1", [b.categoryId],
  );
  if (existing[0]) {
    await tx.query("UPDATE category_budgets SET limit_minor=$2, warn_percent=$3 WHERE id=$1", [existing[0].id, b.limit, b.warnPercent]);
  } else {
    await tx.query("INSERT INTO category_budgets(user_id,category_id,limit_minor,warn_percent) VALUES ($1,$2,$3,$4)", [uid, b.categoryId, b.limit, b.warnPercent]);
  }
}

// ---------- CSV import ----------
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function existingIndex(tx: DbTx, accountId: string): Promise<ExistingTxIndex> {
  const rows = await tx.query<{ external_id: string | null; fingerprint: string | null; source: string; txn_date: string; type: string; amount_minor: number }>(
    "SELECT external_id, fingerprint, source, txn_date, type, amount_minor FROM transactions WHERE account_id=$1 AND status <> 'reversed'", [accountId],
  );
  const idx: ExistingTxIndex = { providerIds: new Set(), fingerprints: new Set(), manual: new Set() };
  for (const r of rows) {
    if (r.external_id) idx.providerIds.add(`${accountId}:${r.external_id}`);
    if (r.fingerprint) idx.fingerprints.add(r.fingerprint);
    if (r.source === "manual" && (r.type === "expense" || r.type === "income"))
      idx.manual.add(`${r.txn_date}|${r.type === "expense" ? -r.amount_minor : r.amount_minor}`);
  }
  return idx;
}

export async function analyzeImport(tx: DbTx, accountId: string, rows: string[][], mapping: ColumnMapping, currency = "INR"): Promise<AnalyzedRow[]> {
  const acc = await tx.query("SELECT 1 FROM accounts WHERE id=$1", [accountId]);
  if (!acc.length) throw new UserError("Account not found.");
  return analyzeRows(rows, mapping, accountId, await existingIndex(tx, accountId), sha256, currency);
}

/** Re-analyses server-side (never trusts client-supplied rows) then inserts the chosen lines in one DB transaction. */
export async function commitImport(
  tx: DbTx, uid: string, accountId: string, filename: string, rows: string[][], mapping: ColumnMapping, includeDuplicateLines: number[], currency = "INR",
) {
  if (rows.length > 5001) throw new UserError("Too many rows (max 5,000).");
  // serialise concurrent imports into one account so a double submit cannot insert duplicates
  await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [accountId]);
  const analyzed = await analyzeImport(tx, accountId, rows, mapping, currency);
  const allow = new Set(includeDuplicateLines);
  const toImport = analyzed.filter((r) => r.status === "valid" || (r.status === "possible_duplicate" && allow.has(r.line)));
  const batch = await tx.query<{ id: string }>(
    `INSERT INTO import_batches(user_id,account_id,filename,total_rows,imported_rows,skipped_rows,error_rows) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [uid, accountId, filename.slice(0, 200), analyzed.length, 0, 0, analyzed.filter((r) => r.status === "error").length],
  );
  let imported = 0;
  for (const r of toImport) {
    const res = await tx.query(
      `INSERT INTO transactions(user_id,account_id,type,status,amount_minor,txn_date,description,source,import_batch_id,external_id,fingerprint)
       VALUES ($1,$2,$3,'posted',$4,$5,$6,'csv',$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
      [uid, accountId, r.type, r.amount, r.date, (r.description ?? "").slice(0, 300), batch[0]!.id, r.providerTxnId ?? null, r.fingerprint ?? null],
    );
    imported += res.length;
  }
  await tx.query("UPDATE import_batches SET imported_rows=$2, skipped_rows=$3 WHERE id=$1", [batch[0]!.id, imported, analyzed.length - imported]);
  await audit(tx, uid, "import.commit", { batch: batch[0]!.id, imported });
  return { batchId: batch[0]!.id, imported, skipped: analyzed.length - imported, errors: analyzed.filter((r) => r.status === "error").length };
}

export async function exportAll(tx: DbTx) {
  const t = async (q: string) => tx.query(q);
  return {
    exportedAt: new Date().toISOString(),
    profile: await t("SELECT display_name, currency, timezone, budget_start_day FROM profiles"),
    accounts: await t("SELECT * FROM accounts"),
    categories: await t("SELECT * FROM categories"),
    transactions: await t("SELECT * FROM transactions ORDER BY txn_date, created_at"),
    schedules: await t("SELECT * FROM schedules"),
    occurrences: await t("SELECT * FROM schedule_occurrences"),
    goals: await t("SELECT * FROM savings_goals"),
    budgets: await t("SELECT * FROM category_budgets"),
  };
}
