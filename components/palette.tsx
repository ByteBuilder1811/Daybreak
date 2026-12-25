"use client";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Plus, ReceiptText, Search, type LucideIcon } from "lucide-react";
import { quickAddAction, searchTransactionsAction, type Hit } from "@/server/actions";
import { formatMoney } from "@/domain/finance/money";
import { parseQuick } from "@/domain/finance/quick";
import { day } from "@/lib/format";
import { payee } from "@/lib/payee";
import { useCurrency } from "./currency";
import { toast } from "./toast";

export interface Page { href: string; label: string; icon: LucideIcon; words?: string }
interface Row { key: string; group: string; label: string; hint?: string; icon: LucideIcon; run: () => void }
export const openPalette = () => window.dispatchEvent(new Event("daybreak:search"));

/** Search and act from anywhere: Cmd/Ctrl+K. Finds pages and transactions, and adds "250 swiggy" directly. */
export function Palette({ pages }: { pages: Page[] }) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [found, setFound] = useState<{ q: string; hits: Hit[] }>({ q: "", hits: [] });
  const router = useRouter();
  const currency = useCurrency();
  const id = useId();
  const slow = useDeferredValue(q.trim());

  useEffect(() => {
    const show = () => { setQ(""); setAt(0); setOpen(true); if (!dlg.current?.open) dlg.current?.showModal(); };
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); if (dlg.current?.open) dlg.current.close(); else show(); } };
    window.addEventListener("daybreak:search", show);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("daybreak:search", show); window.removeEventListener("keydown", onKey); };
  }, []);
  useEffect(() => {
    if (!open || slow.length < 2) return;
    let live = true;
    const t = setTimeout(async () => { const hits = await searchTransactionsAction(slow); if (live) setFound({ q: slow, hits }); }, 160);
    return () => { live = false; clearTimeout(t); };
  }, [slow, open]);

  const rows = useMemo<Row[]>(() => {
    const close = () => dlg.current?.close();
    const go = (href: string) => () => { close(); router.push(href); };
    const term = q.trim().toLowerCase();
    const quick = parseQuick(q, currency);
    const out: Row[] = [];
    if (quick?.payee) out.push({ key: "quick", group: "Add", icon: Plus, label: `${formatMoney(quick.amount, currency, { compact: true })} ${quick.type === "income" ? "from" : "to"} ${quick.payee}`, hint: quick.daysAgo ? "Yesterday" : "Today", run: async () => { close(); const r = await quickAddAction(q); router.refresh(); toast(r?.error ? { text: r.error, tone: "error" } : { text: r?.ok ?? "Added", undo: r?.undo }); } });
    const doing: Page[] = [{ href: "/transactions/new?type=expense", label: "Add expense", icon: Plus, words: "new spend" }, { href: "/transactions/new?type=income", label: "Add income", icon: Plus, words: "new money" }];
    for (const [group, list] of [["Do", doing], ["Go to", pages]] as const)
      for (const p of list) if (!term || `${p.label} ${p.words ?? ""}`.toLowerCase().includes(term)) out.push({ key: p.href, group, icon: p.icon, label: p.label, run: go(p.href) });
    // last, and only for exactly what is typed now: results arriving late must never change what Enter does
    if (term.length >= 2 && found.q === q.trim()) for (const h of found.hits) out.push({ key: h.id, group: "Transactions", icon: ReceiptText, label: payee(h.title) ?? h.title, hint: `${formatMoney(h.type === "expense" ? -h.amount : h.amount, currency, { compact: true, sign: h.type !== "transfer" })}, ${day(h.date)}`, run: go(`/transactions/${h.id}`) });
    return out;
  }, [q, found, pages, router, currency]);
  const sel = Math.min(at, rows.length - 1);

  return (
    <dialog ref={dlg} onClose={() => setOpen(false)} onClick={(e) => { if (e.target === dlg.current) dlg.current?.close(); }} aria-label="Search" className="sheet palette">
      {open && (
        <div className="flex max-h-[inherit] flex-col">
          <div className="relative border-b border-line">
            <Search size={18} strokeWidth={1.75} className="absolute left-5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} placeholder="Search, or type 250 swiggy" role="combobox" aria-expanded aria-controls={`${id}l`} aria-activedescendant={rows[sel] ? `${id}-${sel}` : undefined} aria-label="Search or add"
              className="min-h-16 w-full bg-transparent pl-13 pr-5 text-lg text-ink outline-none placeholder:text-muted"
              onKeyDown={(e) => {
                const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
                if (step && rows.length) { e.preventDefault(); const n = (sel + step + rows.length) % rows.length; setAt(n); document.getElementById(`${id}-${n}`)?.scrollIntoView({ block: "nearest" }); }
                else if (e.key === "Enter") { e.preventDefault(); rows[sel]?.run(); }
              }} />
          </div>
          <ul id={`${id}l`} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
            {rows.map((r, i) => (
              <li key={r.key} role="presentation">
                {(i === 0 || rows[i - 1]!.group !== r.group) && <p className="px-3 pb-1 pt-3 text-sm text-muted">{r.group}</p>}
                <div id={`${id}-${i}`} role="option" aria-selected={i === sel} onPointerMove={() => setAt(i)} onClick={r.run} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-[0.625rem] px-3 ${i === sel ? "bg-raised" : ""}`}>
                  <r.icon size={18} strokeWidth={1.75} className={`shrink-0 ${i === sel ? "text-accent-ink" : "text-muted"}`} aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-medium">{r.label}</span>
                  {r.hint && <span className="tabular shrink-0 text-sm text-muted">{r.hint}</span>}
                  {i === sel && <CornerDownLeft size={18} className="shrink-0 text-muted max-md:hidden" aria-hidden />}
                </div>
              </li>
            ))}
            {rows.length === 0 && <li className="px-3 py-8 text-center text-ink-2">Nothing matches “{q.trim()}”</li>}
          </ul>
        </div>
      )}
    </dialog>
  );
}
