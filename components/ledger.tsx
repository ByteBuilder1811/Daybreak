import Link from "next/link";
import { Fragment } from "react";
import { formatMoney } from "@/domain/finance/money";

export interface LedgerEntry { key: string; date: string; name: string; note?: string; href?: string; amount: number | null; sign: -1 | 0 | 1; left: number | null; leftNote?: string; off?: boolean }
export interface LedgerDue { key: string; date: string; name: string; amount: number | null; income: boolean; overdue: boolean; status: string }

const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { ...o, timeZone: "UTC" });

/**
 * The month as a passbook page: date, who, amount, and what was left to spend after that entry.
 * Newest first. `left` comes from the finance engine, entry by entry; it is never estimated here.
 */
export function Ledger({ entries, due = [], today, currency, leftLabel, caption }: { entries: LedgerEntry[]; due?: LedgerDue[]; today: string; currency: string; leftLabel: string; caption: string }) {
  const m = (v: number) => formatMoney(v, currency, { compact: true });
  const signed = (v: number | null, s: -1 | 0 | 1) => (v === null ? "No amount" : formatMoney(s === 0 ? v : v * s, currency, { compact: true, sign: s !== 0 }));
  const dateCell = (d: string, show: boolean, late?: boolean) => (
    <td className={`w-px whitespace-nowrap py-3 pl-4 pr-3 align-top sm:pl-6 sm:pr-5 ${show && d === today ? "today-mark" : ""}`}>
      {show ? <><span className={`tabular font-semibold ${late ? "text-negative" : ""}`}>{f(d, { day: "numeric" })}</span> <span className={`text-sm ${late ? "text-negative" : "text-muted"}`}>{d === today ? "Today" : f(d, { month: "short" })}</span></> : <span className="sr-only">{f(d, { day: "numeric", month: "short" })}</span>}
    </td>
  );
  return (
    <table className="ledger w-full border-collapse text-[0.9375rem]" data-testid="ledger">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="text-left text-sm text-muted">
          <th scope="col" className="py-2.5 pl-4 pr-3 font-medium sm:pl-6">Date</th>
          <th scope="col" className="px-3 py-2.5 font-medium sm:px-4">Paid to</th>
          <th scope="col" className="px-3 py-2.5 text-right font-medium sm:px-4">Amount</th>
          <th scope="col" className="py-2.5 pl-3 pr-4 text-right font-medium sm:pl-4 sm:pr-6">{leftLabel}</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e, i) => (
          <tr key={e.key} className="entry" style={{ animationDelay: `${Math.min(i, 6) * 40}ms` }}>
            {dateCell(e.date, i === 0 || entries[i - 1]!.date !== e.date)}
            <td className="max-w-0 px-0 align-top" width="100%">
              {(() => { const body = <Fragment><span className={`block truncate font-medium ${e.off ? "text-muted line-through" : ""}`}>{e.name}</span>{e.note && <span className="block truncate text-sm text-muted">{e.note}</span>}</Fragment>;
                return e.href ? <Link href={e.href} className="block px-3 py-3 hover:bg-raised sm:px-4">{body}</Link> : <span className="block px-3 py-3 sm:px-4">{body}</span>; })()}
            </td>
            <td className={`tabular whitespace-nowrap px-3 py-3 text-right align-top sm:px-4 ${e.off ? "text-muted line-through" : e.sign > 0 ? "text-positive" : ""}`}>{signed(e.amount, e.sign)}</td>
            <td className="tabular whitespace-nowrap py-3 pl-3 pr-4 text-right align-top font-semibold sm:pl-4 sm:pr-6">{e.left !== null ? m(e.left) : e.leftNote && <span className="text-sm font-normal text-muted" title="Dated before the starting balance you entered, so it’s already included">{e.leftNote}</span>}</td>
          </tr>
        ))}
      </tbody>
      {due.length > 0 && (
        <tbody>
          <tr><th scope="rowgroup" colSpan={4} className="bg-raised px-4 py-2 text-left text-sm font-medium text-ink-2 sm:px-6">Still to come</th></tr>
          {due.map((o) => (
            <tr key={o.key}>
              {dateCell(o.date, true, o.overdue)}
              <td className="max-w-0 px-3 py-3 align-top sm:px-4" width="100%"><span className="block truncate font-medium">{o.name}</span>{o.overdue && <span className="text-sm text-negative">Overdue</span>}</td>
              <td className={`tabular whitespace-nowrap px-3 py-3 text-right align-top sm:px-4 ${o.amount === null ? "text-caution" : o.income ? "text-positive" : ""}`}>{signed(o.amount, o.income ? 1 : -1)}</td>
              <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right align-top text-sm text-muted sm:pl-4 sm:pr-6">{o.status}</td>
            </tr>
          ))}
        </tbody>
      )}
    </table>
  );
}
