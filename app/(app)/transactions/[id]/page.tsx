import { notFound } from "next/navigation";
import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { PageHeader, Badge } from "@/components/ui";
import { ConfirmButton } from "@/components/form";
import { TransactionForm } from "@/features/transactions/TransactionForm";
import { formatMoney, toInputString } from "@/domain/finance/money";
import { deleteTransactionAction } from "@/server/actions";

export const metadata = { title: "Transaction" };
const UUID = /^[0-9a-f-]{36}$/i;

export default async function TxDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const data = await withPage(async (c) => {
    const t = (await c.tx.query<Record<string, unknown>>("SELECT * FROM transactions WHERE id=$1", [id]))[0];
    if (!t) return null;
    return {
      t, cats: await getCategories(c),
      accounts: await c.tx.query<{ id: string; name: string }>("SELECT id,name FROM accounts ORDER BY created_at"),
      refundable: (await c.tx.query<{ id: string; txn_date: string; label: string; amount_minor: number }>("SELECT id, txn_date, COALESCE(NULLIF(merchant,''), description) AS label, amount_minor FROM transactions WHERE type='expense' ORDER BY txn_date DESC LIMIT 50"))
        .map((r) => ({ id: r.id, name: `${r.txn_date} · ${r.label} · ${formatMoney(r.amount_minor, c.profile.currency)}` })),
      cur: c.profile.currency,
    };
  });
  if (!data) notFound();
  const { t } = data;
  const amt = toInputString(Number(t.amount_minor), data.cur);
  return (
    <div className="max-w-2xl">
      <PageHeader title="Transaction" subtitle={`Source: ${t.source}${t.import_batch_id ? " (CSV import)" : ""}`}
        actions={<><Badge tone={t.status === "posted" ? "ok" : t.status === "pending" ? "warn" : "muted"}>{String(t.status)}</Badge>
          <ConfirmButton action={deleteTransactionAction} fields={{ id }} label="Delete" title="Delete this transaction?" message="This permanently removes it and updates your balance, budgets and charts. A bill or income linked to it becomes unpaid again." /></>} />
      <div className="card">
        <TransactionForm accounts={data.accounts} categories={data.cats} refundable={data.refundable.filter((r) => r.id !== id)}
          initial={{ id, type: String(t.type), status: String(t.status), amount: amt, date: String(t.txn_date), accountId: String(t.account_id), toAccountId: String(t.transfer_account_id ?? ""), categoryId: String(t.category_id ?? ""), description: String(t.description ?? ""), merchant: String(t.merchant ?? ""), notes: String(t.notes ?? ""), originalTransactionId: String(t.refund_of_id ?? "") }} />
      </div>
    </div>
  );
}
