"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reviewTransactionAction } from "@/server/actions";
import { CategoryPicker } from "@/components/category-picker";
import { payee } from "@/lib/payee";
import { shortWeekday } from "@/lib/format";
import { formatMoney } from "@/domain/finance/money";

export interface ReviewItem { id: string; type: string; amount_minor: number; txn_date: string; merchant: string | null; description: string; category_id: string | null }
export interface Cat { id: string; name: string; color: string }

export function ReviewCard({ item, cats, currency, onDone }: { item: ReviewItem; cats: Cat[]; currency: string; onDone?: () => void }) {
  const [cat, setCat] = useState<string>(item.category_id ?? "");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const income = item.type === "income";
  const submit = () => {
    const fd = new FormData();
    fd.set("id", item.id);
    fd.set("categoryId", cat); fd.set("note", note);
    start(async () => {
      const res = await reviewTransactionAction(fd);
      if (res?.error) { setErr(res.error); return; }
      router.refresh();
      onDone?.();
    });
  };
  return (
    <div data-testid="review-card">
      <p className="text-ink-2">{income ? "You received" : "You paid"} <span className="font-medium text-ink [overflow-wrap:anywhere]">{payee(item.merchant) || "someone"}</span></p>
      <p className={`tabular mt-0.5 text-4xl font-semibold leading-tight tracking-[-0.02em] ${income ? "text-positive" : ""}`}>{formatMoney(item.amount_minor, currency, { compact: true })}</p>
      <p className="mt-1 text-sm text-muted">{shortWeekday(item.txn_date)}</p>
      <div className="mt-5"><CategoryPicker legend="What was it for?" cats={cats} value={cat} onChange={setCat} shown={12} /></div>
      <div className="mt-5">
        <label className="label" htmlFor={`note-${item.id}`}>Note (optional)</label>
        <input id={`note-${item.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Birthday gift for Rahul" className="input" />
      </div>
      <details className="mt-4"><summary className="link inline-block cursor-pointer text-sm">See the bank’s message</summary><p className="mt-2 rounded-[0.625rem] bg-raised px-3.5 py-2.5 text-sm text-ink-2 [overflow-wrap:anywhere]">{item.description}</p></details>
      {err && <p role="alert" className="mt-3 text-negative">{err}</p>}
      <button type="button" disabled={pending} onClick={submit} className="btn-primary mt-6 w-full" data-testid="review-save">{pending ? "Saving" : cat ? "Save" : "Save without a category"}</button>
    </div>
  );
}
