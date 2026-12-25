"use client";
import { useState } from "react";
import { Field, Form, Submit } from "@/components/form";
import { MoneyInput } from "@/components/currency";
import { CategoryPicker, type Cat } from "@/components/category-picker";
import { DateInput } from "@/components/date-input";
import { Segmented } from "@/components/segmented";
import { suggestCategory } from "@/domain/finance/sms";
import { payee } from "@/lib/payee";
import type { Habit } from "@/server/habits";
import { saveTransactionAction } from "@/server/actions";

export interface TxInitial {
  id?: string; type: string; status: string; amount: string; date: string; accountId: string; toAccountId: string; categoryId: string;
  description: string; merchant: string; notes: string; originalTransactionId: string;
}
interface Opt { id: string; name: string }
const TYPES = [{ value: "expense", label: "Expense" }, { value: "income", label: "Income" }, { value: "transfer", label: "Transfer" }, { value: "refund", label: "Refund" }] as const;

export function TransactionForm({ initial, accounts, categories, refundable, habits = [] }: { initial: TxInitial; accounts: Opt[]; categories: Cat[]; refundable: Opt[]; habits?: Habit[] }) {
  const [type, setType] = useState(initial.type as (typeof TYPES)[number]["value"]);
  const [cat, setCat] = useState(initial.categoryId);
  const [who, setWho] = useState(initial.merchant);
  // once someone picks a category themselves we stop guessing
  const [picked, setPicked] = useState(Boolean(initial.categoryId));
  const transfer = type === "transfer";
  const usual = habits.slice(0, 5);

  const setPayee = (v: string) => {
    setWho(v);
    if (picked || type !== "expense") return;
    const own = habits.find((h) => (payee(h.payee) ?? "").toLowerCase() === v.trim().toLowerCase() || h.payee.toLowerCase() === v.trim().toLowerCase());
    const known = suggestCategory(v, "");
    setCat(own?.categoryId ?? categories.find((c) => c.name === known)?.id ?? "");
  };

  return (
    <Form action={saveTransactionAction} className="space-y-7">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <div>
        <Segmented name="type" legend="Type" value={type} onChange={setType} options={TYPES} />
        {type === "refund" && <p className="mt-2 text-sm text-muted">A refund lowers what you spent. It isn’t counted as income.</p>}
        {transfer && <p className="mt-2 text-sm text-muted">Moving money between your own accounts is not income or spending.</p>}
      </div>

      <Field label="Amount" name="amount"><MoneyInput big name="amount" required autoFocus={!initial.id} defaultValue={initial.amount} /></Field>

      {!transfer && (
        <div>
          <Field label={type === "income" ? "From" : type === "refund" ? "Refunded by" : "Paid to"} name="merchant"><input name="merchant" value={who} onChange={(e) => setPayee(e.target.value)} maxLength={120} autoComplete="off" placeholder={type === "income" ? "Acme Pvt Ltd" : "Sharma Kirana"} className="input" /></Field>
          {type === "expense" && !initial.id && usual.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Places you pay often">{usual.map((h) => { const n = payee(h.payee) ?? h.payee; return <button key={h.payee} type="button" aria-pressed={who === n} onClick={() => setPayee(n)} className="chip">{n}</button>; })}</div>
          )}
        </div>
      )}
      {!transfer && type !== "income" && <CategoryPicker name="categoryId" legend="Category" cats={categories} value={cat} onChange={(c) => { setPicked(true); setCat(c); }} />}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Date" name="date"><DateInput name="date" required quick={!initial.id} defaultValue={initial.date} /></Field>
        <Field label={transfer ? "From account" : type === "expense" ? "Paid from" : "Into account"} name="accountId"><select name="accountId" required defaultValue={initial.accountId} className="input">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        {transfer && <Field label="To account" name="toAccountId" hint={accounts.length < 2 ? "Add a second account first." : undefined}><select name="toAccountId" required defaultValue={initial.toAccountId} className="input"><option value="">Choose an account</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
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
