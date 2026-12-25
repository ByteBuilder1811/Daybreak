import { Banknote, CreditCard, Landmark, Plus, Smartphone, Vault, Wallet } from "lucide-react";
import { withPage } from "@/server/page";
import { loadFinance } from "@/server/data";
import { toInputString } from "@/domain/finance/money";
import { accountBalance, activeTransactions, spendableAccounts } from "@/domain/finance/engine";
import { Badge, Empty, Money, PageHeader } from "@/components/ui";
import { ConfirmButton, Form, Submit } from "@/components/form";
import { Sheet } from "@/components/sheet";
import { deleteAccountRowAction, saveAccountAction } from "@/server/actions";
import { AccountFields } from "@/features/accounts/AccountFields";
import { date } from "@/lib/format";

export const metadata = { title: "Accounts" };
export const dynamic = "force-dynamic";
const ICON = { bank: Landmark, wallet: Smartphone, cash: Banknote, savings: Vault, credit: CreditCard };

export default async function Accounts() {
  const { l, cur, today } = await withPage(async (c) => ({ l: await loadFinance(c.tx, c.uid, c.profile, c.today), cur: c.profile.currency, today: c.today }));
  const active = activeTransactions(l.input.transactions);
  const accounts = l.input.accounts;
  const spendable = new Set(spendableAccounts(accounts, l.input.goals).map((a) => a.id));
  const total = accounts.filter((a) => spendable.has(a.id)).reduce((s, a) => s + (accountBalance(a, active, today) ?? 0), 0);
  const missing = accounts.some((a) => spendable.has(a.id) && a.openingBalance === null);
  const add = (
    <Sheet trigger={<><Plus size={18} aria-hidden />Add account</>} triggerClass="btn-primary" title="Add an account">
      <Form action={saveAccountAction}><AccountFields defaults={{ name: "", kind: "bank", balance: "", asOf: today, spendable: true }} today={today} /><Submit className="w-full">Save account</Submit></Form>
    </Sheet>
  );
  return (
    <div className="mx-auto max-w-[52rem]">
      <PageHeader title="Accounts" actions={add} subtitle={accounts.length > 0 && !missing ? <>You can spend from <strong className="font-semibold text-ink"><Money minor={total} currency={cur} /></strong> across {spendable.size} {spendable.size === 1 ? "account" : "accounts"}</> : undefined} />
      {accounts.length === 0 ? <Empty icon={Wallet} title="No accounts yet">Start with the account you spend from most, and the balance your bank app shows right now.</Empty> : (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">{accounts.map((a) => {
          const bal = accountBalance(a, active, today);
          const Icon = ICON[a.kind];
          const shown = bal === null ? <Badge tone="warn">Add balance</Badge> : <Money minor={bal} currency={cur} className="text-lg font-semibold" />;
          return (
            <li key={a.id} className="flex items-center gap-3 px-4 py-4 max-sm:items-start" data-testid="account-row">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-raised text-ink-2"><Icon size={20} strokeWidth={1.75} aria-hidden /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold max-sm:line-clamp-2 sm:truncate">{a.name}</span>
                <span className="block sm:hidden">{shown}</span>
                <span className="block text-sm text-muted">{a.openingBalance === null ? "Starting balance not set" : <>Started at <Money minor={a.openingBalance} currency={cur} /> on {date(a.openingAsOf!)}</>}</span>
                {!spendable.has(a.id) && <span className="mt-1 inline-block"><Badge>Not for spending</Badge></span>}</span>
              <span className="max-sm:hidden">{shown}</span>
              <Sheet trigger="Edit" triggerClass="btn-quiet -mr-2" triggerLabel={`Edit ${a.name}`} title={`Edit ${a.name}`}>
                <Form action={saveAccountAction}><input type="hidden" name="id" value={a.id} />
                  <AccountFields defaults={{ name: a.name, kind: a.kind, balance: a.openingBalance === null ? "" : toInputString(a.openingBalance, cur), asOf: a.openingAsOf ?? "", spendable: a.includeInSpendable }} today={today} />
                  <Submit className="w-full">Save changes</Submit></Form>
                <div className="mt-4 flex justify-center"><ConfirmButton variant="quiet" action={deleteAccountRowAction} fields={{ id: a.id }} label="Delete account" title={`Delete ${a.name}?`} message="Every transaction in this account is deleted too, including transfers to and from it. This can’t be undone." /></div>
              </Sheet>
            </li>
          );
        })}</ul>
      )}
    </div>
  );
}
