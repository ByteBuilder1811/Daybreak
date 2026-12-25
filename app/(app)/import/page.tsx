import Link from "next/link";
import { withPage } from "@/server/page";
import { Wallet } from "lucide-react";
import { Empty, PageHeader } from "@/components/ui";
import { ImportWizard } from "@/features/ImportWizard";

export const metadata = { title: "Import CSV" };

export default async function ImportPage() {
  const { accounts, currency } = await withPage(async (c) => ({ accounts: await c.tx.query<{ id: string; name: string }>("SELECT id,name FROM accounts WHERE NOT archived ORDER BY created_at"), currency: c.profile.currency }));
  return (
    <div className="mx-auto max-w-[52rem]">
      <PageHeader title="Import a statement" subtitle="Check every row before anything is saved" />
      {accounts.length === 0 ? <Empty icon={Wallet} title="Add an account first" action={<Link className="btn-primary" href="/accounts">Add an account</Link>}>We need to know which account the statement is from.</Empty> : <ImportWizard accounts={accounts} currency={currency} />}
    </div>
  );
}
