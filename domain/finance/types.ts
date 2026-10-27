import type { LocalDate, Recurrence } from "./dates";
import type { Minor } from "./money";

export type AccountKind = "bank" | "cash" | "wallet" | "savings" | "credit";
export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  openingBalance: Minor | null;
  openingAsOf: LocalDate | null;
  includeInSpendable: boolean;
  archived: boolean;
}

export type TxType = "expense" | "income" | "refund" | "transfer" | "adjustment";
export type TxStatus = "pending" | "posted" | "reversed";
export interface Tx {
  id: string;
  accountId: string;
  toAccountId?: string | null;
  type: TxType;
  /** positive magnitude; for `adjustment` signed (non-zero) */
  amount: Minor;
  date: LocalDate;
  status: TxStatus;
  categoryId?: string | null;
  replacesPendingId?: string | null;
  billOccurrenceKey?: string | null;
  incomeOccurrenceKey?: string | null;
  goalId?: string | null;
  originalTransactionId?: string | null;
}

export interface Occurrence {
  key: string;
  seriesId: string;
  dueDate: LocalDate;
  amount: Minor;
  /** manual override state; effective state is derived with linked transactions */
  state: "unpaid" | "paid" | "skipped";
}
export interface Bill { id: string; createdOn: LocalDate }
export interface IncomeSource { id: string; certainty: "confirmed" | "expected" }

export interface Goal {
  id: string;
  accountId: string | null;
  trackedSeparately: boolean;
  plannedPerPeriod: Minor;
}

export interface FinanceInput {
  today: LocalDate;
  startDay: number;
  accounts: Account[];
  transactions: Tx[];
  goals: Goal[];
  billOccurrences: Occurrence[];
  incomeOccurrences: (Occurrence & { certainty: "confirmed" | "expected" })[];
  /** minor units per whole currency unit used to round the daily allowance (default 100) */
  unit?: number;
  /** bills/income occurrences whose amount is unknown (counted as 0) */
  unknownAmounts?: number;
}

export type { Recurrence };
