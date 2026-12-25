"use client";
import type { ReactNode } from "react";

/** A few options where exactly one is on. Real radio buttons underneath, with one thumb that slides between them. */
export function Segmented<T extends string>({ name, legend, value, onChange, options }: { name: string; legend: string; value: T; onChange: (v: T) => void; options: readonly { value: T; label: string; icon?: ReactNode }[] }) {
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <fieldset>
      <legend className="sr-only">{legend}</legend>
      <div className="relative grid rounded-[0.625rem] bg-raised p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        <span aria-hidden className="absolute inset-y-1 left-1 rounded-md border border-line bg-surface shadow-sm transition-transform duration-250 ease-out" style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${at * 100}%)` }} />
        {options.map((o) => (
          <label key={o.value} className="relative cursor-pointer">
            <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} className="peer sr-only" />
            <span className="flex min-h-10 items-center justify-center gap-2 rounded-lg px-1 text-[0.9375rem] font-medium text-ink-2 transition-colors duration-150 hover:text-ink peer-checked:font-semibold peer-checked:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-accent-ink">{o.icon}{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
