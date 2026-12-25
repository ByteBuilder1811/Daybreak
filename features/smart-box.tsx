"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { quickAddAction } from "@/server/actions";
import { canAfford } from "@/domain/finance/afford";
import { formatMoney, toInputString, unitOf } from "@/domain/finance/money";
import { parseQuick } from "@/domain/finance/quick";
import { toast } from "@/components/toast";

/**
 * One box, two jobs. "250 swiggy" records it. A bare amount answers "can I afford this today?" with the same
 * numbers the page above uses.
 */
export function SmartBox({ safeToSpend, todayRemaining, remainingDays, tomorrow, currency, usual }: { safeToSpend: number; todayRemaining: number; remainingDays: number; tomorrow: number | null; currency: string; usual: string[] }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const m = (v: number) => formatMoney(v, currency, { compact: true });
  const q = parseQuick(text, currency);
  const a = q && q.type === "expense" ? canAfford({ safeToSpend, todayRemaining, remainingDays, tomorrow, amount: q.amount, unit: unitOf(currency) }) : null;

  const add = () => {
    if (!q) { setErr("Start with an amount, like 250 swiggy"); return; }
    // a bare price was a question, not a purchase: never record it, open the form with it filled in instead
    if (!q.payee) { router.push(`/transactions/new?type=${q.type}&amount=${toInputString(q.amount, currency)}`); return; }
    // clear straight away so the next one can be typed while this one saves
    const sent = text;
    setErr(""); setText(""); setBusy((n) => n + 1);
    quickAddAction(sent).then((r) => {
      if (r?.error) { setErr(r.error); setText((now) => now || sent); return; }
      router.refresh();
      if (r?.ok) toast({ text: r.ok, undo: r.undo });
    }).catch(() => { setErr("That didn’t save. Check your connection and try again."); setText((now) => now || sent); }).finally(() => setBusy((n) => n - 1));
    input.current?.focus();
  };

  const tone = !a ? "" : a.verdict === "no" ? "text-negative" : a.verdict === "stretch" ? "text-caution" : "text-positive";
  const answer = !a ? null
    : a.verdict === "today" ? <><strong>Yes.</strong> You’d still have {m(a.leftToday)} for today.</>
    : a.verdict === "stretch" ? <><strong>You can, but it’s a stretch.</strong> The other days drop from {m(a.before)} to {m(a.perDay)}.</>
    : a.verdict === "last-day" ? <><strong>Yes.</strong> That leaves {m(a.left)} for the period.</>
    : <><strong>Not this period.</strong> You’d be {m(a.short)} short for your bills and savings.</>;

  return (
    <section aria-label="Quick add" data-testid="smart-box">
      <form onSubmit={(e) => { e.preventDefault(); add(); }} className="relative">
        <label htmlFor="smart" className="sr-only">Add a payment, or check if you can afford something</label>
        <input id="smart" ref={input} value={text} onChange={(e) => { setText(e.target.value); setErr(""); }} autoComplete="off" autoCapitalize="none" enterKeyHint="done" maxLength={120} aria-describedby="smart-answer"
          placeholder="Try 250 swiggy, or just 3000" className="input !min-h-13 !pr-20 !text-lg" />
        <button type="submit" disabled={!q} aria-label={!q ? "Add" : q.payee ? `Add ${m(q.amount)} ${q.payee}` : `Fill in the details for ${m(q.amount)}`} className="absolute inset-y-0 right-1.5 my-auto h-10 min-w-15 cursor-pointer rounded-md bg-accent px-3.5 font-semibold text-on-accent transition-[opacity,background-color,color] duration-150 disabled:cursor-default disabled:bg-raised disabled:text-muted">{busy > 0 && !q ? <LoaderCircle size={18} className="mx-auto animate-spin" aria-label="Saving" /> : "Add"}</button>
      </form>
      <div id="smart-answer" aria-live="polite" className="pt-2.5 text-[0.9375rem]">
        {err ? <p className="text-negative">{err}</p>
          : q ? (
            <p data-testid="smart-answer" className="swap-in">{a ? <span className={tone}>{answer}</span> : <span className="text-positive">Money in: {m(q.amount)}{q.payee && ` from ${q.payee}`}</span>}{q.payee && a && <span className="text-ink-2"> Press enter to add {q.payee}{q.daysAgo ? " for yesterday" : ""}.</span>}</p>
          ) : usual.length > 0 ? (
            <div className="swap-in flex gap-2 overflow-x-auto [scrollbar-width:none]">{usual.map((u) => <button key={u} type="button" onClick={() => { setText(` ${u.toLowerCase()}`); requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(0, 0); }); }} className="chip shrink-0">{u}</button>)}</div>
          ) : <p className="text-muted">Name a price and we’ll tell you if today can take it.</p>}
      </div>
    </section>
  );
}
