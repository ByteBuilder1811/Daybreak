import Link from "next/link";
import { ArrowLeft, Wallet } from "lucide-react";
import { withPage } from "@/server/page";
import { categoriesByUse, getHabits } from "@/server/habits";
import { PageHeader, Empty } from "@/components/ui";
import { TransactionForm } from "@/features/transactions/TransactionForm";

export const metadata = { title: "Add transaction" };

export default async function NewTx({ searchParams }: { searchParams: Promise<{ type?: string; amount?: string }> }) {
  const sp = await searchParams;
  const { accounts, cats, habits, today } = await withPage(async (c) => ({
    accounts: await c.tx.query<{ id: string; name: string }>("SELECT id,name FROM accounts WHERE NOT archived ORDER BY created_at"),
    cats: await categoriesByUse(c.tx), habits: await getHabits(c.tx), today: c.today,
  }));
  if (!accounts.length) return <><PageHeader title="Add a transaction" /><Empty icon={Wallet} title="Add an account first" action={<Link className="btn-primary" href="/accounts">Add an account</Link>}>Every transaction belongs to an account, so we need one to start.</Empty></>;
  const type = ["expense", "income", "refund", "transfer"].includes(sp.type ?? "") ? sp.type! : "expense";
  return (
    <div className="mx-auto max-w-[40rem]">
      <Link href="/transactions" className="btn-quiet -ml-3 mb-2"><ArrowLeft size={18} aria-hidden />Transactions</Link>
      <PageHeader title="Add a transaction" />
      <TransactionForm accounts={accounts} categories={cats} refundable={[]} habits={habits}
        initial={{ type, status: "posted", amount: /^\d+(\.\d{1,2})?$/.test(sp.amount ?? "") ? sp.amount! : "", date: today, accountId: accounts[0]!.id, toAccountId: "", categoryId: "", description: "", merchant: "", notes: "", originalTransactionId: "" }} />
    </div>
  );
}
