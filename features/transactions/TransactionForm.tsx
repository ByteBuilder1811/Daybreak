"use client";
import { useState } from "react";
import { Field, Form, Submit } from "@/components/form";
import { MoneyInput } from "@/components/currency";
import { saveTransactionAction } from "@/server/actions";

export interface TxInitial {
  id?: string; type: string; status: string; amount: string; date: string; accountId: string; toAccountId: string; categoryId: string;
  description: string; merchant: string; notes: string; originalTransactionId: string;
}
interface Opt { id: string; name: string }
const TYPES = [["expense", "Expense"], ["income", "Income"], ["transfer", "Transfer"], ["refund", "Refund"]] as const;

export function TransactionForm({ initial, accounts, categories, refundable }: { initial: TxInitial; accounts: Opt[]; categories: Opt[]; refundable: Opt[] }) {
  const [type, setType] = useState(initial.type);
  const transfer = type === "transfer";
  return (
    <Form action={saveTransactionAction} className="space-y-6">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <fieldset>
        <legend className="sr-only">Type</legend>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-raised p-1">
          {TYPES.map(([v, l]) => (
            <label key={v} className="cursor-pointer"><input type="radio" name="type" value={v} checked={type === v} onChange={() => setType(v)} className="peer sr-only" />
              <span className="flex min-h-10 items-center justify-center rounded-lg text-[0.9375rem] font-medium text-ink-2 transition-colors duration-150 hover:text-ink peer-checked:bg-surface peer-checked:font-semibold peer-checked:text-ink peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-accent-ink">{l}</span></label>
          ))}
        </div>
        {type === "refund" && <p className="mt-2 text-sm text-muted">A refund lowers what you spent. It isn’t counted as income.</p>}
        {transfer && <p className="mt-2 text-sm text-muted">Moving money between your own accounts is not income or spending.</p>}
      </fieldset>

      <Field label="Amount" name="amount"><MoneyInput big name="amount" required autoFocus={!initial.id} defaultValue={initial.amount} /></Field>

      <div className="grid gap-5 sm:grid-cols-2">
        {!transfer && <Field label={type === "income" ? "From" : type === "refund" ? "Refunded by" : "Paid to"} name="merchant"><input name="merchant" defaultValue={initial.merchant} maxLength={120} placeholder={type === "income" ? "Acme Pvt Ltd" : "Sharma Kirana"} className="input" /></Field>}
        {!transfer && <Field label="Category" name="categoryId"><select name="categoryId" defaultValue={initial.categoryId} className="input"><option value="">No category</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        <Field label={transfer ? "From account" : type === "expense" ? "Paid from" : "Into account"} name="accountId"><select name="accountId" required defaultValue={initial.accountId} className="input">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        {transfer && <Field label="To account" name="toAccountId" hint={accounts.length < 2 ? "Add a second account first." : undefined}><select name="toAccountId" required defaultValue={initial.toAccountId} className="input"><option value="">Choose an account</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
        <Field label="Date" name="date"><input name="date" type="date" required defaultValue={initial.date} className="input" /></Field>
        {type === "refund" && refundable.length > 0 && <Field label="Refund of" name="originalTransactionId" hint="Optional"><select name="originalTransactionId" defaultValue={initial.originalTransactionId} className="input"><option value="">Not linked</option>{refundable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>}
      </div>

      <details open={Boolean(initial.notes || initial.description || initial.status !== "posted")}>
        <summary className="link inline-block cursor-pointer text-[0.9375rem]">Status and notes</summary>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <Field label="Status" name="status" hint="Pending payments reduce your money right away."><select name="status" defaultValue={initial.status} className="input"><option value="posted">Completed</option><option value="pending">Pending</option><option value="reversed">Cancelled or reversed</option></select></Field>
          <Field label="Description" name="description"><input name="description" defaultValue={initial.description} maxLength={300} className="input" /></Field>
          <div className="sm:col-span-2"><Field label="Notes" name="notes"><textarea name="notes" defaultValue={initial.notes} maxLength={1000} rows={3} className="input py-2.5" /></Field></div>
        </div>
      </details>
      <Submit className="w-full sm:w-auto sm:min-w-44">{initial.id ? "Save changes" : `Add ${type}`}</Submit>
    </Form>
  );
}
