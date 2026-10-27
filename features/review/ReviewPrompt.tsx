"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ReviewCard, type Cat, type ReviewItem } from "./ReviewCard";

/** In-app popup asking what captured transactions were for. instant: whenever the app opens; daily: once, after 8 pm local. */
export function ReviewPrompt({ items, total, cats, currency, mode, timezone }: { items: ReviewItem[]; total: number; cats: Cat[]; currency: string; mode: "instant" | "daily" | "off"; timezone: string }) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (mode === "off" || total === 0) { dlg.current?.close(); return; }
    let show = false;
    try {
      const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
      const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hour12: false }).format(new Date()));
      if (mode === "instant") show = sessionStorage.getItem("review-dismissed") !== "1";
      else show = hour >= 20 && localStorage.getItem("review-day") !== localDay;
    } catch { show = mode === "instant"; }
    if (show && !dlg.current?.open) { dlg.current?.showModal(); setOpen(true); }
  }, [mode, total, timezone]);

  const dismiss = () => {
    try {
      sessionStorage.setItem("review-dismissed", "1");
      localStorage.setItem("review-day", new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date()));
    } catch {}
    dlg.current?.close(); setOpen(false);
  };
  // props refresh after each save (the saved item disappears from `items`), so always show the first not-yet-handled one
  const todo = items.filter((i) => !done.has(i.id));
  const item = todo[0];
  const remaining = Math.max(0, total - items.length) + todo.length;
  return (
    <dialog ref={dlg} onClose={() => setOpen(false)} aria-labelledby="review-title" className="m-auto w-[min(94vw,28rem)] rounded-3xl border border-line bg-ink-800 p-5 text-cream backdrop:bg-black/70" data-testid="review-popup">
      {open && (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div><h2 id="review-title" className="font-display text-2xl">New transaction</h2>
              <p className="text-xs text-muted">{remaining > 1 ? `${remaining} to label` : "1 to label"} · captured from your bank alerts</p></div>
            <button type="button" onClick={dismiss} className="btn-ghost" data-testid="review-later">Later</button>
          </div>
          {item ? (
            <ReviewCard key={item.id} compact item={item} cats={cats} currency={currency} onDone={() => { setDone((d) => new Set(d).add(item.id)); if (todo.length <= 1 && total <= items.length) dismiss(); }} />
          ) : (
            <p className="text-sm text-muted">All caught up.</p>
          )}
          {total > items.length && <p className="text-xs text-muted">More are waiting in <Link href="/review" onClick={dismiss} className="text-lime underline">your review inbox</Link>.</p>}
        </div>
      )}
    </dialog>
  );
}
