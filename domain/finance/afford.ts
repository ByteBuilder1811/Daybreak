import type { Minor } from "./money";

export interface AffordInput {
  /** money left for the whole period after bills and savings */
  safeToSpend: Minor;
  todayRemaining: Minor;
  remainingDays: number;
  /** what each day after today gets if nothing more is spent today */
  tomorrow: Minor | null;
  amount: Minor;
  /** minor units per whole currency unit */
  unit?: number;
}
export type Afford =
  | { verdict: "today"; leftToday: Minor }
  | { verdict: "stretch"; perDay: Minor; before: Minor }
  | { verdict: "last-day"; left: Minor }
  | { verdict: "no"; short: Minor };

/** Answer "can I buy this today?" with the same numbers the dashboard uses. */
export function canAfford(i: AffordInput): Afford {
  const unit = i.unit ?? 100;
  const left = i.safeToSpend - i.amount;
  if (left < 0) return { verdict: "no", short: -left };
  if (i.amount <= i.todayRemaining) return { verdict: "today", leftToday: i.todayRemaining - i.amount };
  if (i.remainingDays <= 1 || i.tomorrow === null) return { verdict: "last-day", left };
  return { verdict: "stretch", perDay: Math.floor(left / (i.remainingDays - 1) / unit) * unit, before: i.tomorrow };
}
