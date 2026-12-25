"use client";
import { useState } from "react";

export interface Cat { id: string; name: string; color: string }

/** Pick a category by picture. Pass categories with the most used first; the rest sit behind "All categories". */
export function CategoryPicker({ cats, value, onChange, legend, name, shown = 6 }: { cats: Cat[]; value: string; onChange: (id: string) => void; legend: string; name?: string; shown?: number }) {
  const [all, setAll] = useState(cats.length <= shown + 1);
  const first = cats.slice(0, shown);
  // the chosen one is always visible, even if it isn't among the usual ones
  const list = all ? cats : first.some((c) => c.id === value) || !value ? first : [...first, ...cats.filter((c) => c.id === value)];
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      {name && <input type="hidden" name={name} value={value} />}
      <div className="flex flex-wrap gap-2">
        {list.map((c) => (
          <button key={c.id} type="button" aria-pressed={value === c.id} onClick={() => onChange(value === c.id ? "" : c.id)}
            className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-[0.625rem] border px-3 text-[0.9375rem] font-medium transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] ${value === c.id ? "border-accent bg-accent text-on-accent" : "border-line-strong bg-surface text-ink-2 hover:border-muted hover:text-ink"}`}>
            <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: c.color }} /><span className="truncate">{c.name}</span>
          </button>
        ))}
        {!all && <button type="button" onClick={() => setAll(true)} className="min-h-11 cursor-pointer rounded-[0.625rem] px-3 text-[0.9375rem] font-medium text-accent-ink hover:bg-raised">All categories</button>}
      </div>
    </fieldset>
  );
}
