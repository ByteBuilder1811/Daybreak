"use client";
import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import { formatMoney } from "@/domain/finance/money";
import { dayNumber } from "@/domain/finance/dates";
import { shortWeekday } from "@/lib/format";

export interface CalDay { date: string; spent: number; due: { name: string; amount: number; income: boolean }[] }
const WEEK = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * The budget period as a calendar. Each past day is a bubble: the bigger it is, the more was spent; red means over the
 * daily allowance. Today is solid. Days ahead carry a dot for a bill or income. Pick a day to read it.
 */
export function MonthCalendar({ days, today, allowance, nextAllowance, currency, linked }: { days: CalDay[]; today: string; allowance: number; nextAllowance: number | null; currency: string; linked?: boolean }) {
  const now = Math.max(0, days.findIndex((d) => d.date === today));
  const [at, setAt] = useState(now);
  const grid = useRef<HTMLDivElement>(null);
  const m = (v: number) => formatMoney(v, currency, { compact: true });
  const peak = Math.max(1, ...days.map((d) => d.spent));
  const top = allowance > 0 ? Math.min(Math.max(peak, allowance), allowance * 2) : peak;
  // area, not width, follows the money, so a day with twice the spending looks twice as big
  const size = (v: number) => 34 + Math.sqrt(Math.min(1, v / top)) * 66;

  const describe = (d: CalDay) => {
    const due = d.due.map((x) => `${x.name} ${x.income ? "+" : ""}${m(x.amount)}`).join(", ");
    if (d.date > today) return due || (nextAllowance ? `${m(nextAllowance)} to spend` : "Nothing due");
    return `${d.spent ? `${m(d.spent)} spent` : "Nothing spent"}${due ? `. Due: ${due}` : ""}`;
  };
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    const to = e.key === "Home" ? 0 : e.key === "End" ? days.length - 1 : step ? Math.min(days.length - 1, Math.max(0, at + step)) : null;
    if (to === null) return;
    e.preventDefault();
    setAt(to);
    grid.current?.querySelectorAll<HTMLElement>("button")[to]?.focus();
  };
  const sel = days[at]!;
  const lead = (dayNumber(days[0]!.date) + 3) % 7;

  return (
    <div data-testid="month" className="flex flex-1 flex-col">
      <div aria-hidden className="mb-1 grid grid-cols-7 text-center text-xs font-medium text-muted">{WEEK.map((w, i) => <span key={i}>{w}</span>)}</div>
      <div ref={grid} role="group" aria-label="Days in this budget period" onKeyDown={onKey} className="mb-4 grid grid-cols-7 gap-y-0.5">
        {days.map((d, i) => {
          const isNow = i === now, future = d.date > today, over = allowance > 0 && d.spent > allowance;
          return (
            <button key={d.date} type="button" tabIndex={i === at ? 0 : -1} aria-pressed={i === at} aria-label={`${shortWeekday(d.date)}: ${describe(d)}`} onClick={() => setAt(i)}
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              className={`relative mx-auto grid aspect-square w-full max-w-13 lg:max-w-17 cursor-pointer place-items-center rounded-full transition-colors duration-150 ${i === at && !isNow ? "bg-raised" : "hover:bg-raised"}`}>
              {isNow ? <span aria-hidden className="absolute inset-[6%] rounded-full bg-ink" /> : d.spent > 0 && <span aria-hidden className={`bubble absolute rounded-full ${over ? "bg-negative/35" : "bg-pop"}`} style={{ width: `${size(d.spent)}%`, height: `${size(d.spent)}%`, animationDelay: `${i * 12}ms` }} />}
              <span aria-hidden className={`tabular relative text-[0.9375rem] ${isNow ? "font-bold text-canvas" : d.spent > 0 ? over ? "font-bold text-ink" : "font-bold text-[#16140f]" : future ? "font-medium text-ink-2" : "text-muted"}`}>{Number(d.date.slice(8))}</span>
              {d.due.length > 0 && <span aria-hidden className="absolute bottom-[8%] flex gap-0.5">{d.due.some((x) => !x.income) && <span className={`size-1.5 rounded-full ${isNow ? "bg-pop" : "bg-negative"}`} />}{d.due.some((x) => x.income) && <span className="size-1.5 rounded-full bg-positive" />}</span>}
            </button>
          );
        })}
      </div>
      <div aria-live="polite" className="mt-auto flex min-h-12 items-center justify-between gap-3 rounded-2xl bg-raised px-4 py-2.5 text-[0.9375rem]">
        <span key={sel.date} className="swap-in min-w-0"><strong className="font-bold">{i18nDay(sel.date, today)}</strong><span className="ml-2 text-ink-2">{describe(sel)}</span></span>
        {linked && sel.date <= today && sel.spent > 0 && <Link href={`/transactions?from=${sel.date}&to=${sel.date}`} className="link shrink-0 font-semibold">See</Link>}
      </div>
    </div>
  );
}
const i18nDay = (d: string, today: string) => (d === today ? "Today" : shortWeekday(d));
