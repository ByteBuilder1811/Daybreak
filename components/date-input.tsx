"use client";
import { useId, useRef, useState, type ComponentProps, type KeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useToday } from "./currency";
import { addDays, dayNumber, lastDayOfMonth, parts } from "@/domain/finance/dates";

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const ok = (v: string | undefined) => { try { return Boolean(v && parts(v)); } catch { return false; } };

/**
 * Date field. It stays a real date input, so it can be typed into and phones use their own picker;
 * with a mouse it opens our calendar instead of the browser's. `quick` adds one-tap Today and Yesterday.
 */
export function DateInput({ quick, className = "", ...props }: Omit<ComponentProps<"input">, "type" | "defaultValue"> & { quick?: boolean; defaultValue?: string }) {
  const today = useToday();
  const input = useRef<HTMLInputElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [value, setValue] = useState(props.defaultValue ?? "");
  const [cursor, setCursor] = useState(ok(props.defaultValue) ? props.defaultValue! : today);
  const min = props.min as string | undefined, max = props.max as string | undefined;
  const blocked = (d: string) => Boolean((max && d > max) || (min && d < min));

  const write = (d: string) => {
    const el = input.current!;
    el.value = d;
    el.dispatchEvent(new Event("input", { bubbles: true })); // forms listen for this
    setValue(d);
  };
  const place = () => {
    const now = input.current!.value;
    setCursor(ok(now) ? now : today);
    const r = input.current!.getBoundingClientRect(), p = pop.current!;
    const h = 60 + Math.ceil(((dayNumber(iso(parts(ok(now) ? now : today).y, parts(ok(now) ? now : today).m, 1)) + 3) % 7 + 31) / 7) * 36 + 40, w = 304;
    p.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    p.style.top = `${r.bottom + 6 + h > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
  };
  const focusCursor = (d: string) => requestAnimationFrame(() => pop.current?.querySelector<HTMLElement>(`[data-d="${d}"]`)?.focus());
  const move = (d: string) => { setCursor(d); focusCursor(d); };
  const month = (k: number) => { const { y, m, d } = parts(cursor); const i = y * 12 + m - 1 + k, yy = Math.floor(i / 12), mm = (i % 12) + 1; return iso(yy, mm, Math.min(d, lastDayOfMonth(yy, mm))); };
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step) move(addDays(cursor, step));
    else if (e.key === "PageUp") move(month(-1));
    else if (e.key === "PageDown") move(month(1));
    else return;
    e.preventDefault();
  };
  const { y, m } = parts(cursor);
  const lead = (dayNumber(iso(y, m, 1)) + 3) % 7; // Monday first
  const days = Array.from({ length: lastDayOfMonth(y, m) }, (_, i) => iso(y, m, i + 1));
  const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  const yesterday = addDays(today, -1);

  return (
    <div>
      <span className="date-field relative block">
        <input {...props} ref={input} type="date" onInput={(e) => setValue(e.currentTarget.value)} className={`input ${className}`} />
        <button ref={btn} type="button" popoverTarget={id} aria-label="Open calendar" className="date-button absolute inset-y-0 right-1.5 my-auto size-9 cursor-pointer place-items-center rounded-lg text-muted hover:bg-raised hover:text-ink"><CalendarDays size={18} strokeWidth={1.75} aria-hidden /></button>
      </span>
      {quick && (
        <span className="mt-2 flex gap-2">{([["Today", today], ["Yesterday", yesterday]] as const).map(([l, d]) => <button key={l} type="button" aria-pressed={value === d} onClick={() => write(d)} className="chip">{l}</button>)}</span>
      )}
      <div ref={pop} id={id} popover="auto" className="popover w-[19rem] p-3" onBeforeToggle={(e) => { if (e.newState === "open") place(); }} onToggle={(e) => { if (e.newState === "open") { const now = input.current!.value; focusCursor(ok(now) ? now : today); } }}>
        <div className="mb-2 flex items-center justify-between">
          <button type="button" aria-label="Previous month" onClick={() => setCursor(month(-1))} className="grid size-9 cursor-pointer place-items-center rounded-lg text-ink-2 hover:bg-raised"><ChevronLeft size={18} aria-hidden /></button>
          <p aria-live="polite" className="font-semibold">{title}</p>
          <button type="button" aria-label="Next month" onClick={() => setCursor(month(1))} className="grid size-9 cursor-pointer place-items-center rounded-lg text-ink-2 hover:bg-raised"><ChevronRight size={18} aria-hidden /></button>
        </div>
        <div className="grid grid-cols-7 text-center" onKeyDown={onKey}>
          {WEEK.map((w) => <span key={w} aria-hidden className="pb-1 text-xs text-muted">{w}</span>)}
          {days.map((d, i) => (
            <button key={d} type="button" data-d={d} disabled={blocked(d)} tabIndex={d === cursor ? 0 : -1} aria-pressed={d === value} aria-label={new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              onClick={() => { write(d); pop.current?.hidePopover(); btn.current?.focus(); }}
              className={`tabular mx-auto grid size-9 cursor-pointer place-items-center rounded-lg text-[0.9375rem] disabled:pointer-events-none disabled:opacity-35 ${d === value ? "bg-accent font-semibold text-on-accent" : d === today ? "font-semibold text-accent-ink hover:bg-raised" : "hover:bg-raised"}`}>{Number(d.slice(8))}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
