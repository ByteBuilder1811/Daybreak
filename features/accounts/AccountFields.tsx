import { DateInput } from "@/components/date-input";
import { Checkbox, Field } from "@/components/form";
import { MoneyInput } from "@/components/currency";

const KINDS = [["bank", "Bank account"], ["wallet", "Wallet or UPI Lite"], ["cash", "Cash"], ["savings", "Savings"], ["credit", "Credit card"]] as const;

export function AccountFields({ defaults, today }: { defaults: { name: string; kind: string; balance: string; asOf: string; spendable: boolean }; today: string }) {
  return (
    <div className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Account name" name="name"><input name="name" required maxLength={80} defaultValue={defaults.name} placeholder="HDFC Savings" className="input" /></Field>
        <Field label="Type" name="kind"><select name="kind" defaultValue={defaults.kind} className="input">{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Balance" name="openingBalance" hint="Not sure yet? Leave it blank and add it later."><MoneyInput name="openingBalance" defaultValue={defaults.balance} /></Field>
        <Field label="Balance as of" name="openingAsOf" hint="Only transactions from this date change it."><DateInput name="openingAsOf" max={today} defaultValue={defaults.asOf} /></Field>
      </div>
      <Checkbox name="includeInSpendable" defaultChecked={defaults.spendable} label="I spend from this account" hint="Untick for savings you don’t want in your daily allowance." />
    </div>
  );
}
