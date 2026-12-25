import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { formatMoney } from "@/domain/finance/money";

/** Paise are shown only when there are any: ₹1,249 and ₹90.50. */
export function Money({ minor, currency = "INR", sign, className = "", tone }: { minor: number | null; currency?: string; sign?: boolean; className?: string; tone?: boolean }) {
  if (minor === null) return <span className={`tabular text-muted ${className}`}>Not set</span>;
  const color = tone && minor > 0 ? "text-positive" : "";
  return <span className={`tabular whitespace-nowrap ${color} ${className}`}>{formatMoney(minor, currency, { sign, compact: true })}</span>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.015em]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-[62ch] text-[0.9375rem] text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function SectionTitle({ id, children, action }: { id?: string; children: ReactNode; action?: ReactNode }) {
  return <div className="mb-3 flex items-baseline justify-between gap-3"><h2 id={id} className="text-lg font-semibold leading-snug">{children}</h2>{action && <div className="shrink-0 text-sm">{action}</div>}</div>;
}

export function Progress({ value, tone = "accent", label }: { value: number; tone?: "accent" | "warn" | "danger"; label: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  const color = tone === "danger" ? "bg-negative" : tone === "warn" ? "bg-caution" : "bg-accent";
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-full bg-raised">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Empty({ title, children, icon: Icon, action }: { title: string; children?: ReactNode; icon?: LucideIcon; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-line bg-surface px-6 py-12 text-center">
      {Icon && <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-ink"><Icon size={22} strokeWidth={1.75} aria-hidden /></span>}
      <p className="text-lg font-semibold">{title}</p>
      {children && <div className="mt-1 max-w-[42ch] text-[0.9375rem] text-ink-2">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "ok" | "warn" | "danger" }) {
  const c = { muted: "bg-raised text-ink-2", ok: "bg-positive/14 text-positive", warn: "bg-caution/16 text-caution", danger: "bg-negative/14 text-negative" }[tone];
  return <span className={`badge ${c}`}>{children}</span>;
}

/** Inline message. Used for warnings, shortfalls and notes. */
export function Notice({ tone = "warn", title, children, testid }: { tone?: "warn" | "danger" | "info"; title?: string; children: ReactNode; testid?: string }) {
  const c = { warn: "bg-caution/12 text-caution", danger: "bg-negative/12 text-negative", info: "bg-raised text-ink-2" }[tone];
  return <div role="status" data-testid={testid} className={`rounded-xl px-4 py-3 text-[0.9375rem] ${c}`}>{title && <strong className="font-semibold">{title} </strong>}{children}</div>;
}
