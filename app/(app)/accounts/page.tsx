import { withPage } from "@/server/page";
import { loadFinance } from "@/server/data";
import { toInputString } from "@/domain/finance/money";
import { accountBalance, activeTransactions } from "@/domain/finance/engine";
import { Badge, Money, PageHeader } from "@/components/ui";
import { ConfirmButton, Form, Submit } from "@/components/form";
import { deleteAccountRowAction, saveAccountAction } from "@/server/actions";
import { AccountFields } from "@/features/accounts/AccountFields";

export const metadata = { title: "Accounts" };
export const dynamic = "force-dynamic";

export default async function Accounts() {
  const { l, cur, today } = await withPage(async (c) => ({ l: await loadFinance(c.tx, c.uid, c.profile, c.today), cur: c.profile.currency, today: c.today }));
  const active = activeTransactions(l.input.transactions);
  return (
    <div className="space-y-6">
      <PageHeader title="Accounts" subtitle="Your balance is the starting point of every calculation. It is never assumed to be zero." />
      {l.input.accounts.length === 0 && <p className="card text-sm text-muted">Add the account you spend from (bank, wallet or cash) with its current balance.</p>}
      <ul className="space-y-3">
        {l.input.accounts.map((a) => {
          const bal = accountBalance(a, active, today);
          return (
            <li key={a.id} className="card" data-testid="account-row">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="font-medium">{a.name} <Badge>{a.kind}</Badge> {!a.includeInSpendable && <Badge tone="warn">not spendable</Badge>}</p>
                  <p className="text-xs text-muted">{a.openingBalance === null ? "Starting balance not set" : <>Started with <Money minor={a.openingBalance} currency={cur} /> on {a.openingAsOf}</>}</p></div>
                <div className="text-right"><p className="text-xs uppercase text-muted">Current balance</p><p className="text-xl">{bal === null ? "Unknown" : <Money minor={bal} currency={cur} />}</p></div>
              </div>
              <details className="mt-3"><summary className="cursor-pointer text-sm text-lime">Edit</summary>
                <Form action={saveAccountAction} className="mt-3 space-y-4"><input type="hidden" name="id" value={a.id} />
                  <AccountFields defaults={{ name: a.name, kind: a.kind, balance: a.openingBalance === null ? "" : toInputString(a.openingBalance, cur), asOf: a.openingAsOf ?? "", spendable: a.includeInSpendable }} today={today} />
                  <div className="flex gap-2"><Submit>Save</Submit></div></Form>
                <div className="mt-3"><ConfirmButton action={deleteAccountRowAction} fields={{ id: a.id }} label="Delete account" title={`Delete “${a.name}”?`} message="This also deletes every transaction in this account. This cannot be undone." /></div>
              </details>
            </li>
          );
        })}
      </ul>
      <section className="card" aria-labelledby="addacc">
        <h2 id="addacc" className="mb-3 font-medium">Add account</h2>
        <Form action={saveAccountAction} resetOnSuccess><AccountFields defaults={{ name: "", kind: "bank", balance: "", asOf: today, spendable: true }} today={today} /><Submit>Add account</Submit></Form>
      </section>
    </div>
  );
}
