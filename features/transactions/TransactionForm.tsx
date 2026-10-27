"use client";
import { useState } from "react";
import { Field, Form, Submit } from "@/components/form";
import { saveTransactionAction } from "@/server/actions";

export interface TxInitial {
  id?: string; type: string; status: string; amount: string; date: string; accountId: string; toAccountId: string; categoryId: string;
  description: string; merchant: string; notes: string; originalTransactionId: string;
}
interface Opt { id: string; name: string }

export function TransactionForm({ initial, accounts, categories, refundable }: { initial: TxInitial; accounts: Opt[]; categories: Opt[]; refundable: Opt[] }) {
  const [type, setType] = useState(initial.type);
  return (
    <Form action={saveTransactionAction} className="space-y-4">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type" name="type">
          <select id="type" name="type" value={type} onChange={(e) => setType(e.target.value)} className="input">
            <option value="expense">Expense</option><option value="income">Income</option>
            <option value="refund">Refund</option><option value="transfer">Transfer between my accounts</option>
          </select>
        </Field>
        <Field label="Amount" name="amount"><input id="amount" name="amount" inputMode="decimal" required defaultValue={initial.amount} placeholder="0.00" className="input" /></Field>
        <Field label="Date" name="date"><input id="date" name="date" type="date" required defaultValue={initial.date} className="input" /></Field>
        <Field label="Status" name="status" hint="Pending expenses reduce your available funds right away; pending income is ignored until posted.">
          <select id="status" name="status" defaultValue={initial.status} className="input">
            <option value="posted">Posted</option><option value="pending">Pending</option><option value="reversed">Reversed / cancelled</option>
          </select>
        </Field>
        <Field label={type === "transfer" ? "From account" : "Account"} name="accountId">
          <select id="accountId" name="accountId" required defaultValue={initial.accountId} className="input">
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
        {type === "transfer" ? (
          <Field label="To account" name="toAccountId" hint="Transfers between your own accounts are not income or spending.">
            <select id="toAccountId" name="toAccountId" required defaultValue={initial.toAccountId} className="input">
              <option value="">Choose…</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Category" name="categoryId">
            <select id="categoryId" name="categoryId" defaultValue={initial.categoryId} className="input">
              <option value="">Uncategorised</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Merchant" name="merchant"><input id="merchant" name="merchant" defaultValue={initial.merchant} maxLength={120} className="input" /></Field>
        <Field label="Description" name="description"><input id="description" name="description" defaultValue={initial.description} maxLength={300} className="input" /></Field>
      </div>
      {type === "refund" && (
        <Field label="Refund of (optional)" name="originalTransactionId" hint="Links the refund to the original purchase so it reduces that category’s spending. Refunds are never counted as income.">
          <select id="originalTransactionId" name="originalTransactionId" defaultValue={initial.originalTransactionId} className="input">
            <option value="">Not linked</option>{refundable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
      )}
      <Field label="Notes" name="notes"><textarea id="notes" name="notes" defaultValue={initial.notes} maxLength={1000} rows={2} className="input py-2" /></Field>
      <Submit>{initial.id ? "Save changes" : "Add transaction"}</Submit>
    </Form>
  );
}
