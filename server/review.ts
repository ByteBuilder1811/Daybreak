import "server-only";
import type { PageCtx } from "./page";

export interface PendingItem {
  id: string; type: string; amount_minor: number; txn_date: string; merchant: string | null; description: string; category_id: string | null;
}

export async function getPending(c: PageCtx, limit = 50): Promise<{ total: number; items: PendingItem[] }> {
  const total = (await c.tx.query<{ n: number }>("SELECT count(*)::int AS n FROM transactions WHERE needs_review AND status <> 'reversed'"))[0]!.n;
  const items = await c.tx.query<PendingItem>(
    "SELECT id,type,amount_minor,txn_date,merchant,description,category_id FROM transactions WHERE needs_review AND status <> 'reversed' ORDER BY txn_date DESC, created_at DESC LIMIT $1", [limit]);
  return { total, items };
}
