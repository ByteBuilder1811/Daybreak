"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reviewTransactionAction } from "@/server/actions";
import { formatMoney } from "@/domain/finance/money";

export interface ReviewItem { id: string; type: string; amount_minor: number; txn_date: string; merchant: string | null; description: string; category_id: string | null }
export interface Cat { id: string; name: string; color: string }

export function ReviewCard({ item, cats, currency, onDone, compact }: { item: ReviewItem; cats: Cat[]; currency: string; onDone?: () => void; compact?: boolean }) {
  const [cat, setCat] = useState<string>(item.category_id ?? "");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const income = item.type === "income";
  const submit = (withChanges: boolean) => {
    const fd = new FormData();
    fd.set("id", item.id);
    if (withChanges) { fd.set("categoryId", cat); fd.set("note", note); }
    start(async () => {
      const res = await reviewTransactionAction(fd);
      if (res?.error) { setErr(res.error); return; }
      router.refresh();
      onDone?.();
    });
  };
  return (
    <div className={compact ? "space-y-4" : "card space-y-4"} data-testid="review-card">
      <div>
        <p className="text-xs uppercase tracking-wide text-muted">{income ? "Money received" : "Payment"} · {item.txn_date}</p>
        <p className="mt-1 text-xl font-semibold tabular"><span className={income ? "text-mint" : ""}>{income ? "+" : "−"}{formatMoney(item.amount_minor, currency)}</span> <span className="text-base font-normal text-muted">{income ? "from" : "to"} {item.merchant || "unknown"}</span></p>
        <p className="mt-1 line-clamp-2 text-xs text-muted">{item.description}</p>
      </div>
      <fieldset>
        <legend className="label">What was this for?</legend>
        <div className="flex flex-wrap gap-2">
          {cats.map((c) => (
            <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(cat === c.id ? "" : c.id)}
              className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm transition ${cat === c.id ? "border-lime bg-lime/15 text-lime" : "border-line text-cream hover:bg-forest-900"}`}>
              <span aria-hidden className="size-2 rounded-full" style={{ background: c.color }} />{c.name}
            </button>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor={`note-${item.id}`}>Note (optional)</label>
        <input id={`note-${item.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. birthday gift for Rahul" className="input" />
      </div>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => submit(true)} className="btn-primary" data-testid="review-save">{pending ? "Saving…" : cat ? "Save" : "Save without category"}</button>
        {item.category_id && <button type="button" disabled={pending} onClick={() => submit(false)} className="btn-ghost">Looks right</button>}
      </div>
    </div>
  );
}
