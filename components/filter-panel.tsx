"use client";
import { useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";

/** Phones: search stays visible, other filters sit behind a toggle. md+: everything is always visible. */
export function FilterPanel({ search, children, activeCount }: { search: ReactNode; children: ReactNode; activeCount: number }) {
  const [open, setOpen] = useState(activeCount > 0);
  return (
    <form className="card mb-4 space-y-3 !p-3 sm:!p-5" role="search" aria-label="Filter transactions">
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">{search}</div>
        <button type="button" aria-expanded={open} aria-controls="tx-filters" onClick={() => setOpen((v) => !v)} className="btn-ghost shrink-0 md:hidden">
          <SlidersHorizontal size={16} aria-hidden /> Filters{activeCount > 0 && <span className="rounded-full bg-lime px-1.5 text-xs text-ink-950">{activeCount}</span>}
        </button>
      </div>
      <div id="tx-filters" className={`${open ? "grid" : "hidden"} gap-3 sm:grid-cols-3 md:grid lg:grid-cols-4`}>{children}</div>
    </form>
  );
}
