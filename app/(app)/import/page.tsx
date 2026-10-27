import Link from "next/link";
import { withPage } from "@/server/page";
import { PageHeader } from "@/components/ui";
import { ImportWizard } from "@/features/ImportWizard";

export const metadata = { title: "Import CSV" };

export default async function ImportPage() {
  const { accounts, currency } = await withPage(async (c) => ({ accounts: await c.tx.query<{ id: string; name: string }>("SELECT id,name FROM accounts WHERE NOT archived ORDER BY created_at"), currency: c.profile.currency }));
  return (
    <div>
      <PageHeader title="Import a bank statement" subtitle="Upload a CSV, check the preview, then import. Nothing is saved until you confirm." />
      {accounts.length === 0 ? <p className="card text-sm">Add an account first in <Link className="text-lime underline" href="/accounts">Accounts</Link>.</p> : <ImportWizard accounts={accounts} currency={currency} />}
    </div>
  );
}
