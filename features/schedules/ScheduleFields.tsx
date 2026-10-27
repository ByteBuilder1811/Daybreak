import { Checkbox, Field } from "@/components/form";

interface Opt { id: string; name: string }
export interface ScheduleDefaults { name: string; amount: string; frequency: string; anchor: string; end: string; categoryId: string; accountId: string; estimate: boolean; confirmed: boolean }

export function ScheduleFields({ kind, d, categories, accounts }: { kind: "bill" | "income"; d: ScheduleDefaults; categories: Opt[]; accounts: Opt[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="kind" value={kind} />
      <Field label="Name" name="name"><input id="name" name="name" required maxLength={80} defaultValue={d.name} placeholder={kind === "bill" ? "e.g. Rent, Electricity" : "e.g. Salary"} className="input" /></Field>
      <Field label="Amount" name="amount" hint="Leave blank if unknown — it will be shown as an assumption (counted as zero)."><input id="amount" name="amount" inputMode="decimal" defaultValue={d.amount} placeholder="0.00" className="input" /></Field>
      <Field label="Repeats" name="frequency"><select id="frequency" name="frequency" defaultValue={d.frequency} className="input">
        <option value="monthly">Monthly</option><option value="weekly">Weekly</option><option value="biweekly">Every 2 weeks</option><option value="yearly">Yearly</option><option value="once">One time</option></select></Field>
      <Field label={kind === "bill" ? "First / next due date" : "First / next pay date"} name="anchorDate"><input id="anchorDate" name="anchorDate" type="date" required defaultValue={d.anchor} className="input" /></Field>
      <Field label="Ends on (optional)" name="endDate"><input id="endDate" name="endDate" type="date" defaultValue={d.end} className="input" /></Field>
      <Field label="Category" name="categoryId"><select id="categoryId" name="categoryId" defaultValue={d.categoryId} className="input"><option value="">None</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label={kind === "bill" ? "Paid from" : "Paid into"} name="accountId"><select id="accountId" name="accountId" defaultValue={d.accountId} className="input"><option value="">Choose when recording</option>{accounts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <div className="space-y-3 self-end">
        <Checkbox name="isEstimate" defaultChecked={d.estimate} label="Amount varies (estimate)" hint="You’ll enter the actual amount when you record it." />
        {kind === "income" ? <Checkbox name="confirmed" defaultChecked={d.confirmed} label="Confirmed income" hint="Untick if uncertain — it’s never counted as guaranteed money." /> : <input type="hidden" name="confirmed" value="true" />}
      </div>
    </div>
  );
}
