import Link from "next/link";
import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { PageHeader, Empty } from "@/components/ui";
import { TransactionForm } from "@/features/transactions/TransactionForm";

export const metadata = { title: "Add transaction" };

export default async function NewTx({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const sp = await searchParams;
  const { accounts, cats, today } = await withPage(async (c) => ({
    accounts: await c.tx.query<{ id: string; name: string }>("SELECT id,name FROM accounts WHERE NOT archived ORDER BY created_at"),
    cats: await getCategories(c), today: c.today,
  }));
  if (!accounts.length) return <><PageHeader title="Add transaction" /><Empty title="Create an account first"><Link className="text-lime underline" href="/accounts">Add an account</Link></Empty></>;
  const type = ["expense", "income", "refund", "transfer"].includes(sp.type ?? "") ? sp.type! : "expense";
  return (
    <div className="max-w-2xl">
      <PageHeader title="Add transaction" />
      <div className="card">
        <TransactionForm accounts={accounts} categories={cats} refundable={[]}
          initial={{ type, status: "posted", amount: "", date: today, accountId: accounts[0]!.id, toAccountId: "", categoryId: "", description: "", merchant: "", notes: "", originalTransactionId: "" }} />
      </div>
    </div>
  );
}
