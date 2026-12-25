"use client";
import { useState, type ReactNode } from "react";
import { Search, SlidersHorizontal } from "lucide-react";

/** Search is always there; the other filters open on demand and stay open while any is in use. */
export function FilterPanel({ query, children, activeCount }: { query: string; children: ReactNode; activeCount: number }) {
  const [open, setOpen] = useState(activeCount > 0);
  return (
    <form className="mb-6" role="search" aria-label="Filter transactions">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={18} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input name="q" type="search" defaultValue={query} placeholder="Search payee or note" aria-label="Search" className="input !pl-10" />
        </div>
        <button type="button" aria-expanded={open} aria-controls="tx-filters" onClick={() => setOpen((v) => !v)} className="btn-ghost shrink-0">
          <SlidersHorizontal size={18} strokeWidth={1.75} aria-hidden /> Filters{activeCount > 0 && <span className="tabular rounded-md bg-accent px-1.5 text-xs leading-5 text-on-accent">{activeCount}</span>}
        </button>
      </div>
      <div id="tx-filters" className={`${open ? "grid" : "hidden"} mt-3 gap-3 rounded-2xl bg-sunken p-4 sm:grid-cols-2 lg:grid-cols-4`}>{children}</div>
    </form>
  );
}
