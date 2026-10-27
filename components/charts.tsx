import { formatMoney } from "@/domain/finance/money";

/** Circular gauge: fraction of today's allowance still available. Pure SVG, server-rendered. */
export function AllowanceRing({ fraction, label, tone = "lime" }: { fraction: number; label: string; tone?: "lime" | "warn" | "danger" }) {
  const r = 42, c = 2 * Math.PI * r;
  const f = Math.min(1, Math.max(0, fraction));
  const color = tone === "danger" ? "#f87171" : tone === "warn" ? "#fbbf24" : "#c4f25a";
  return (
    <div role="img" aria-label={label} className="relative size-20 shrink-0 sm:size-28">
      <svg viewBox="0 0 100 100" className="size-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="9" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - f)} className="ring-arc" style={{ ["--ring-len" as string]: c }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="tabular text-base font-semibold leading-none sm:text-xl">{Math.round(f * 100)}%</span>
        <span className="mt-0.5 text-[9px] uppercase tracking-wider text-muted sm:text-[10px]">left</span>
      </div>
    </div>
  );
}

/** Last N days of net spending as bars, with a dashed line at the daily allowance. */
export function WeekBars({ days, allowance, currency }: { days: { label: string; value: number; today: boolean }[]; allowance: number | null; currency: string }) {
  const max = Math.max(1, ...days.map((d) => d.value), allowance ?? 0);
  return (
    <div role="img" aria-label={`Spending over the last ${days.length} days: ${days.map((d) => `${d.label} ${formatMoney(d.value, currency)}`).join(", ")}`}>
      <div className="relative flex h-32 items-end gap-2">
        {allowance !== null && allowance > 0 && (
          <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-lime/50" style={{ bottom: `${(allowance / max) * 100}%` }}>
            <span className="absolute -top-5 right-0 rounded bg-ink-800 px-1 text-[10px] text-lime">daily allowance</span>
          </div>
        )}
        {days.map((d) => {
          const over = allowance !== null && allowance > 0 && d.value > allowance;
          return (
            <div key={d.label} className="flex h-full flex-1 flex-col justify-end">
              <div title={formatMoney(d.value, currency)} className={`min-h-[3px] w-full rounded-t-md transition-all ${over ? "bg-warn" : d.today ? "bg-lime" : "bg-forest-700"}`} style={{ height: `${Math.max(2, (d.value / max) * 100)}%` }} />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-2">{days.map((d) => <span key={d.label} className={`flex-1 text-center text-[10px] ${d.today ? "text-lime" : "text-muted"}`}>{d.label}</span>)}</div>
    </div>
  );
}

/** One stacked bar showing each category's share of period spending. */
export function ShareBar({ parts }: { parts: { name: string; color: string; amount: number }[] }) {
  const total = parts.reduce((s, p) => s + p.amount, 0) || 1;
  return (
    <div role="img" aria-label={parts.map((p) => `${p.name} ${Math.round((p.amount / total) * 100)}%`).join(", ")} className="flex h-3 w-full overflow-hidden rounded-full bg-ink-900">
      {parts.map((p) => <div key={p.name} title={p.name} style={{ width: `${(p.amount / total) * 100}%`, background: p.color }} />)}
    </div>
  );
}
