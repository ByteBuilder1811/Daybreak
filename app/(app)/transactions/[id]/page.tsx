import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Trash2 } from "lucide-react";
import { withPage } from "@/server/page";
import { categoriesByUse } from "@/server/habits";
import { PageHeader } from "@/components/ui";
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
      t, cats: await categoriesByUse(c.tx),
      accounts: await c.tx.query<{ id: string; name: string }>("SELECT id,name FROM accounts ORDER BY created_at"),
      refundable: (await c.tx.query<{ id: string; txn_date: string; label: string; amount_minor: number }>("SELECT id, txn_date, COALESCE(NULLIF(merchant,''), description) AS label, amount_minor FROM transactions WHERE type='expense' ORDER BY txn_date DESC LIMIT 50"))
        .map((r) => ({ id: r.id, name: `${r.txn_date} · ${r.label} · ${formatMoney(r.amount_minor, c.profile.currency)}` })),
      cur: c.profile.currency,
    };
  });
  if (!data) notFound();
  const { t } = data;
  const amt = toInputString(Number(t.amount_minor), data.cur);
  const source = t.source === "csv" ? "From an imported statement" : t.source === "integration" ? "Captured from a bank alert" : "Added by you";
  return (
    <div className="mx-auto max-w-[40rem]">
      <Link href="/transactions" className="btn-quiet -ml-3 mb-2"><ArrowLeft size={18} aria-hidden />Transactions</Link>
      <PageHeader title="Edit transaction" subtitle={source}
        actions={<ConfirmButton action={deleteTransactionAction} fields={{ id }} label={<><Trash2 size={18} strokeWidth={1.75} aria-hidden />Delete</>} title="Delete this transaction?" message="Your balance, budgets and charts update straight away. If it paid a bill, that bill becomes unpaid again. You can undo it straight after." />} />
      <TransactionForm accounts={data.accounts} categories={data.cats} refundable={data.refundable.filter((r) => r.id !== id)}
        initial={{ id, type: String(t.type), status: String(t.status), amount: amt, date: String(t.txn_date), accountId: String(t.account_id), toAccountId: String(t.transfer_account_id ?? ""), categoryId: String(t.category_id ?? ""), description: String(t.description ?? ""), merchant: String(t.merchant ?? ""), notes: String(t.notes ?? ""), originalTransactionId: String(t.refund_of_id ?? "") }} />
    </div>
  );
}
