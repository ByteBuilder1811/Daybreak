import { Checkbox, Field } from "@/components/form";

export function AccountFields({ defaults, today }: { defaults: { name: string; kind: string; balance: string; asOf: string; spendable: boolean }; today: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Account name" name="name"><input id="name" name="name" required maxLength={80} defaultValue={defaults.name} placeholder="e.g. HDFC Savings" className="input" /></Field>
      <Field label="Type" name="kind"><select id="kind" name="kind" defaultValue={defaults.kind} className="input">
        {["bank", "cash", "wallet", "savings", "credit"].map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>
      <Field label="Balance" name="openingBalance" hint="What the account held at the start of the date below. Leave blank if you don’t know yet — we’ll ask again instead of assuming zero.">
        <input id="openingBalance" name="openingBalance" inputMode="decimal" defaultValue={defaults.balance} placeholder="0.00" className="input" /></Field>
      <Field label="Balance as of" name="openingAsOf" hint="Only transactions on or after this date change the balance."><input id="openingAsOf" name="openingAsOf" type="date" max={today} defaultValue={defaults.asOf} className="input" /></Field>
      <div className="sm:col-span-2"><Checkbox name="includeInSpendable" defaultChecked={defaults.spendable} label="Counts toward money I can spend" hint="Untick for savings or investment accounts you don’t want included in your daily allowance." /></div>
    </div>
  );
}
