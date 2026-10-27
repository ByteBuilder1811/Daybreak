import type { ReactNode } from "react";
import { formatMoney } from "@/domain/finance/money";

export function Money({ minor, currency = "INR", sign, className = "", tone, compact }: { minor: number | null; currency?: string; sign?: boolean; className?: string; tone?: boolean; compact?: boolean }) {
  if (minor === null) return <span className={`tabular text-muted ${className}`}>—</span>;
  const color = tone ? (minor < 0 ? "text-danger" : minor > 0 ? "text-mint" : "") : "";
  return <span className={`tabular ${color} ${className}`}>{formatMoney(minor, currency, { sign, compact })}</span>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Progress({ value, tone = "lime", label }: { value: number; tone?: "lime" | "warn" | "danger"; label: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  const color = tone === "danger" ? "bg-danger" : tone === "warn" ? "bg-warn" : "bg-lime";
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-full bg-ink-900">
      <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "ok" | "warn" | "danger" }) {
  const c = { muted: "border-line text-muted", ok: "border-mint/40 text-mint", warn: "border-warn/40 text-warn", danger: "border-danger/40 text-danger" }[tone];
  return <span className={`badge ${c}`}>{children}</span>;
}

export function CategoryDot({ color }: { color?: string | null }) {
  return <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: color ?? "#94a3b8" }} />;
}
