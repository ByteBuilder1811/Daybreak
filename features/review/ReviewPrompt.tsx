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
    <dialog ref={dlg} onClose={() => setOpen(false)} aria-labelledby="review-title" className="sheet" data-testid="review-popup">
      {open && (
        <div className="p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 id="review-title" className="text-lg font-semibold">{remaining > 1 ? `${remaining} to label` : "1 to label"}</h2>
            <button type="button" onClick={dismiss} className="btn-quiet -mr-2" data-testid="review-later">Later</button>
          </div>
          {item && <ReviewCard key={item.id} item={item} cats={cats} currency={currency} onDone={() => { setDone((d) => new Set(d).add(item.id)); if (todo.length <= 1 && total <= items.length) dismiss(); }} />}
          {total > items.length && <p className="mt-4 text-sm text-muted">The rest are waiting in <Link href="/review" onClick={dismiss} className="link">Review</Link></p>}
        </div>
      )}
    </dialog>
  );
}
