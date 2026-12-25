"use client";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import Link from "next/link";
import { formatMoney } from "@/domain/finance/money";
import { shortWeekday } from "@/lib/format";

export interface StripDay { date: string; spent: number; due: { name: string; amount: number; income: boolean }[] }

/**
 * The budget period, one bar per day. Past bars are what was spent, today is lit, the days ahead show the daily
 * allowance as an outline with markers for bills (amber) and income (mint). Drag, tap or use arrow keys to read a day.
 */
export function MonthStrip({ days, today, allowance, nextAllowance, currency, linked = false }: { days: StripDay[]; today: string; allowance: number; nextAllowance: number | null; currency: string; /** let past days open their transactions */ linked?: boolean }) {
  const todayIdx = Math.max(0, days.findIndex((d) => d.date === today));
  const [idx, setIdx] = useState(todayIdx);
  const box = useRef<HTMLDivElement>(null);
  const m = (v: number) => formatMoney(v, currency, { compact: true });

  // one large payment (rent) must not flatten every other day, so the scale stops at three times the allowance
  const peak = Math.max(0, ...days.map((d) => d.spent));
  const top = Math.max(1, nextAllowance ?? 0, allowance > 0 ? Math.min(Math.max(peak, allowance), allowance * 3) : peak);
  const h = (v: number) => `${Math.max(3, Math.min(1, v / top) * 100)}%`;

  const describe = (d: StripDay) => {
    const due = d.due.map((x) => `${x.name} ${x.income ? "+" : ""}${m(x.amount)}`).join(", ");
    if (d.date > today) return due || (nextAllowance ? `${m(nextAllowance)} to spend` : "Nothing due");
    return `${d.spent ? `${m(d.spent)} spent` : "Nothing spent"}${due ? `, due: ${due}` : ""}`;
  };
  const pick = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    setIdx(Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * days.length))));
  };
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -7, ArrowUp: 7 }[e.key];
    if (e.key === "Home") setIdx(0);
    else if (e.key === "End") setIdx(days.length - 1);
    else if (step) setIdx((i) => Math.min(days.length - 1, Math.max(0, i + step)));
    else return;
    e.preventDefault();
  };
  const sel = days[idx]!;
  const labelled = (i: number) => i === 0 || i === days.length - 1 || i === todayIdx || (i % 7 === 0 && Math.abs(i - todayIdx) > 2 && days.length - 1 - i > 2);

  return (
    <div data-testid="month-strip" onPointerLeave={(e) => { if (e.pointerType === "mouse") setIdx(todayIdx); }}>
      <div className="flex min-h-6 items-baseline justify-between gap-3 text-sm">
        <span className="shrink-0 font-semibold text-hero-ink">{sel.date === today ? "Today" : shortWeekday(sel.date)}</span>
        <span className="tabular min-w-0 truncate text-hero-2">{describe(sel)}{linked && sel.date <= today && sel.spent > 0 && <Link href={`/transactions?from=${sel.date}&to=${sel.date}`} className="ml-2 font-semibold text-hero-accent underline underline-offset-3">See</Link>}</span>
      </div>
      <div ref={box} role="slider" tabIndex={0} aria-label="Days in this budget period" aria-valuemin={1} aria-valuemax={days.length} aria-valuenow={idx + 1} aria-valuetext={`${shortWeekday(sel.date)}: ${describe(sel)}`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }} onPointerMove={(e) => { if (e.buttons || e.pointerType === "mouse") pick(e); }} onKeyDown={onKey}
        className="relative mt-3 flex h-24 cursor-pointer touch-pan-y items-end rounded-lg outline-offset-4 focus-visible:outline-hero-accent sm:h-28">
        {allowance > 0 && <span aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-dashed border-hero-2/45" style={{ bottom: h(allowance) }} />}
        {peak === 0 && todayIdx > 2 && <span className="pointer-events-none absolute inset-y-0 left-0 grid place-items-center px-3 text-center text-sm text-hero-2" style={{ width: `${(todayIdx / days.length) * 100}%` }}>Your days fill in as you spend</span>}
        {days.map((d, i) => {
          const future = d.date > today, now = i === todayIdx;
          const fill = now ? "bg-hero-accent" : future ? "border border-hero-2/45" : d.spent > allowance && allowance > 0 ? "bg-[#f0b65a]" : d.spent ? "bg-hero-2" : "bg-hero-2/40";
          return (
            <span key={d.date} aria-hidden className={`flex h-full flex-1 items-end px-px sm:px-0.5 ${i === idx ? "" : "opacity-80"}`}>
              <span className={`w-full rounded-t-[3px] ${fill} ${i === idx && !now ? "ring-2 ring-hero-ink" : ""}`} style={{ height: future ? h(nextAllowance ?? allowance) : h(d.spent) }} />
            </span>
          );
        })}
      </div>
      <div aria-hidden className="mt-1.5 flex h-1.5">
        {days.map((d) => (
          <span key={d.date} className="flex flex-1 justify-center gap-px">
            {d.due.some((x) => !x.income) && <span className="size-1.5 rounded-full bg-[#f0b65a]" />}
            {d.due.some((x) => x.income) && <span className="size-1.5 rounded-full bg-[#8ae0b4]" />}
          </span>
        ))}
      </div>
      <div aria-hidden className="tabular mt-1 flex text-xs text-hero-2">
        {days.map((d, i) => <span key={d.date} className="flex flex-1 justify-center">{labelled(i) && <span className={`w-0 whitespace-nowrap ${i === todayIdx ? "font-semibold text-hero-accent" : ""}`}><span className="block -translate-x-1/2 text-center" style={{ width: "2ch" }}>{Number(d.date.slice(8))}</span></span>}</span>)}
      </div>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-hero-2">
        <span className="inline-flex items-center gap-1.5"><span className="w-3 border-t border-dashed border-hero-2" />Daily allowance</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-[#f0b65a]" />Bill due</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-[#8ae0b4]" />Income due</span>
      </p>
    </div>
  );
}
