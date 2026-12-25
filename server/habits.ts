import "server-only";
import type { Tx } from "./db";
import { suggestCategory } from "@/domain/finance/sms";

export interface Habit { payee: string; categoryId: string | null; times: number }

/** Who this person usually pays, most frequent first, with the category they last used for each. */
export async function getHabits(tx: Tx, limit = 40): Promise<Habit[]> {
  return tx.query<Habit>(
    `SELECT payee, (array_agg(category_id ORDER BY txn_date DESC, created_at DESC) FILTER (WHERE category_id IS NOT NULL))[1] AS "categoryId", count(*)::int AS times
       FROM (SELECT merchant AS payee, category_id, txn_date, created_at FROM transactions WHERE type='expense' AND status <> 'reversed' AND merchant IS NOT NULL ORDER BY txn_date DESC LIMIT 500) t
      GROUP BY payee ORDER BY count(*) DESC, max(txn_date) DESC LIMIT $1`, [limit]);
}

/** Categories with the most used first. */
export async function categoriesByUse(tx: Tx) {
  return tx.query<{ id: string; name: string; color: string }>(
    `SELECT c.id, c.name, c.color FROM categories c LEFT JOIN transactions t ON t.category_id=c.id AND t.type='expense' GROUP BY c.id ORDER BY count(t.id) DESC, c.name`);
}

/** What category a new payment to this payee most likely is: their own history first, then well-known names. */
export async function guessCategory(tx: Tx, payee: string): Promise<string | null> {
  if (!payee) return null;
  const own = (await tx.query<{ category_id: string }>("SELECT category_id FROM transactions WHERE lower(merchant)=lower($1) AND category_id IS NOT NULL ORDER BY txn_date DESC, created_at DESC LIMIT 1", [payee]))[0];
  if (own) return own.category_id;
  const name = suggestCategory(payee, "");
  return name ? (await tx.query<{ id: string }>("SELECT id FROM categories WHERE name=$1", [name]))[0]?.id ?? null : null;
}

/** The account last spent from, else the oldest spendable one. */
export async function usualAccount(tx: Tx): Promise<string | null> {
  return (await tx.query<{ id: string }>(
    `SELECT a.id FROM accounts a LEFT JOIN transactions t ON t.account_id=a.id AND t.type='expense' WHERE NOT a.archived AND a.include_in_spendable
      GROUP BY a.id ORDER BY max(t.created_at) DESC NULLS LAST, a.created_at LIMIT 1`))[0]?.id ?? null;
}
