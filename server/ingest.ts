import "server-only";
import crypto from "node:crypto";
import { withAdmin, withUser } from "./db";
import { getProfile, todayFor } from "./data";
import { parseAlert, suggestCategory } from "@/domain/finance/sms";
import { toLocalDate } from "@/domain/finance/dates";
import { sha256, audit } from "./mutations";
import { buildCapturePayload, notifyUser } from "./push";

const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export async function createIngestToken(userId: string, label: string, accountId: string | null): Promise<string> {
  const token = "dbk_" + crypto.randomBytes(24).toString("base64url");
  // ownership is checked under RLS: the privileged connection cannot see tenant tables unless it is a superuser
  if (accountId) {
    const own = await withUser(userId, (tx) => tx.query("SELECT 1 FROM accounts WHERE id=$1", [accountId]));
    if (!own.length) throw new Error("account");
  }
  await withAdmin((tx) =>
    tx.query("INSERT INTO ingest_tokens(user_id,label,token_hash,account_id) VALUES ($1,$2,$3,$4)", [userId, label.slice(0, 60), hashToken(token), accountId]));
  return token;
}

export const listIngestTokens = (userId: string) =>
  withAdmin((tx) => tx.query<{ id: string; label: string; account_id: string | null; last_used_at: string | null; revoked_at: string | null }>(
    "SELECT id,label,account_id,last_used_at,revoked_at FROM ingest_tokens WHERE user_id=$1 ORDER BY created_at DESC", [userId]));

export const revokeIngestToken = (userId: string, id: string) =>
  withAdmin((tx) => tx.query("UPDATE ingest_tokens SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL", [id, userId]));

export type IngestOutcome =
  | { status: "created"; type: "expense" | "income"; amount: number }
  | { status: "duplicate" }
  | { status: "ignored"; reason: string }
  | { status: "unauthorized" }
  | { status: "no_account" };

export async function ingestAlert(token: string, text: string, receivedAt?: string): Promise<IngestOutcome> {
  if (!/^dbk_[A-Za-z0-9_-]{20,64}$/.test(token)) return { status: "unauthorized" };
  const row = (await withAdmin((tx) =>
    tx.query<{ id: string; user_id: string; account_id: string | null }>(
      "UPDATE ingest_tokens SET last_used_at=now() WHERE token_hash=$1 AND revoked_at IS NULL RETURNING id,user_id,account_id", [hashToken(token)]),
  ))[0];
  if (!row) return { status: "unauthorized" };
  if (!row.account_id) return { status: "no_account" };

  const parsed = parseAlert(text);
  if (!parsed.ok) return { status: "ignored", reason: parsed.reason };
  const a = parsed.alert;

  return withUser(row.user_id, async (tx) => {
    const profile = await getProfile(tx, row.user_id);
    const when = receivedAt && !Number.isNaN(Date.parse(receivedAt)) ? new Date(receivedAt) : new Date();
    const date = receivedAt ? toLocalDate(when, profile.timezone) : todayFor(profile);
    // Provider reference is the strongest dedupe key; otherwise a hash of the normalised text + day
    const externalId = a.reference ? `alert:${a.reference}` : `alert:${sha256(`${a.description.toLowerCase()}|${date}`).slice(0, 32)}`;
    const catName = suggestCategory(a.merchant, a.description);
    const cat = catName ? (await tx.query<{ id: string }>("SELECT id FROM categories WHERE name=$1", [catName]))[0]?.id ?? null : null;
    const res = await tx.query(
      `INSERT INTO transactions(user_id,account_id,type,status,amount_minor,txn_date,description,merchant,category_id,source,external_id,needs_review)
       VALUES ($1,$2,$3,'posted',$4,$5,$6,$7,$8,'integration',$9,true) ON CONFLICT DO NOTHING RETURNING id`,
      [row.user_id, row.account_id, a.type, a.amount, date, a.description.slice(0, 300), a.merchant?.slice(0, 120) ?? null, cat, externalId],
    );
    if (!res.length) return { status: "duplicate" } as const;
    await audit(tx, row.user_id, "ingest.create", { type: a.type }); // no message content in logs
    return { status: "created", type: a.type, amount: a.amount, txId: (res[0] as { id: string }).id, currency: profile.currency, merchant: a.merchant } as const;
  }).then(async (r) => {
    if (r.status !== "created") return r;
    // phone notification: works even when the app is closed (Web Push); best-effort and never blocks the capture
    await notifyUser(row.user_id, buildCapturePayload({ type: r.type, amount: r.amount, merchant: r.merchant }, r.currency, r.txId));
    return { status: "created" as const, type: r.type, amount: r.amount };
  });
}
