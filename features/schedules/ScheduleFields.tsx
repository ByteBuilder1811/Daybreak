import { DateInput } from "@/components/date-input";
import { Checkbox, Field } from "@/components/form";
import { MoneyInput } from "@/components/currency";

interface Opt { id: string; name: string }
export interface ScheduleDefaults { name: string; amount: string; frequency: string; anchor: string; end: string; categoryId: string; accountId: string; estimate: boolean; confirmed: boolean }

export const FREQUENCY: Record<string, string> = { monthly: "Every month", weekly: "Every week", biweekly: "Every 2 weeks", yearly: "Every year", once: "One time" };

export function ScheduleFields({ kind, d, categories, accounts }: { kind: "bill" | "income"; d: ScheduleDefaults; categories: Opt[]; accounts: Opt[] }) {
  const bill = kind === "bill";
  return (
    <div className="space-y-5">
      <input type="hidden" name="kind" value={kind} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Name" name="name"><input name="name" required maxLength={80} defaultValue={d.name} placeholder={bill ? "Rent" : "Salary"} className="input" /></Field>
        <Field label="Amount" name="amount" hint={bill ? "Blank is fine if you don’t know it yet." : "What lands in your account."}><MoneyInput name="amount" defaultValue={d.amount} /></Field>
        <Field label={bill ? "Next due date" : "Next pay date"} name="anchorDate"><DateInput name="anchorDate" required defaultValue={d.anchor} /></Field>
        <Field label="Repeats" name="frequency"><select name="frequency" defaultValue={d.frequency} className="input">{Object.entries(FREQUENCY).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      </div>
      <Checkbox name="isEstimate" defaultChecked={d.estimate} label="The amount changes" hint="You’ll enter the exact amount when you record it." />
      {bill ? <input type="hidden" name="confirmed" value="true" /> : <Checkbox name="confirmed" defaultChecked={d.confirmed} label="This income is certain" hint="Untick if it might not arrive. We never count uncertain money." />}
      <details className="group" open={Boolean(d.end || d.categoryId || d.accountId)}>
        <summary className="link inline-block cursor-pointer text-[0.9375rem]">Category, account and end date</summary>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <Field label="Category" name="categoryId"><select name="categoryId" defaultValue={d.categoryId} className="input"><option value="">None</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label={bill ? "Paid from" : "Paid into"} name="accountId"><select name="accountId" defaultValue={d.accountId} className="input"><option value="">Choose when recording</option>{accounts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Ends on" name="endDate"><DateInput name="endDate" defaultValue={d.end} /></Field>
        </div>
      </details>
    </div>
  );
}
