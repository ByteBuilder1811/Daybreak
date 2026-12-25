import { DateInput } from "@/components/date-input";
import { Checkbox, Field } from "@/components/form";
import { MoneyInput } from "@/components/currency";

export function GoalFields({ accounts, d }: { accounts: { id: string; name: string }[]; d: { name: string; target: string; planned: string; deadline: string; accountId: string; tracked: boolean } }) {
  return (
    <div className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Goal name" name="name"><input name="name" required maxLength={80} defaultValue={d.name} placeholder="Emergency fund" className="input" /></Field>
        <Field label="Target amount" name="target"><MoneyInput name="target" required defaultValue={d.target} /></Field>
        <Field label="Set aside each period" name="planned" hint="Held back from your allowance until you move it."><MoneyInput name="planned" required defaultValue={d.planned || "0"} /></Field>
        <Field label="Deadline" name="deadline" hint="Optional"><DateInput name="deadline" defaultValue={d.deadline} /></Field>
      </div>
      {accounts.length > 0 && <>
        <Field label="Account holding the money" name="accountId" hint="Needed to record money you actually move."><select name="accountId" defaultValue={d.accountId} className="input"><option value="">None, just hold it back</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        <Checkbox name="trackedSeparately" defaultChecked={d.tracked} label="I never spend from that account" hint="Its balance is then left out of your spendable money." />
      </>}
    </div>
  );
}
