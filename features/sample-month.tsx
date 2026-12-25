import { Ledger, type LedgerEntry } from "@/components/ledger";

const row = (key: string, date: string, name: string, note: string, amount: number, left: number): LedgerEntry => ({ key, date, name, note, amount: amount * 100, sign: -1, left: left * 100 });
const ENTRIES = [
  row("1", "2026-06-18", "Chai Point", "Dining", 120, 16_640), row("2", "2026-06-18", "Namma Metro", "Transport", 60, 16_760), row("3", "2026-06-18", "BigBasket", "Groceries", 440, 16_820),
  row("4", "2026-06-17", "Swiggy", "Dining", 380, 17_260), row("5", "2026-06-17", "Apollo Pharmacy", "Health", 450, 17_640),
];
const DUE = [
  { key: "e", date: "2026-06-21", name: "Electricity", amount: 180_000, income: false, overdue: false, status: "Held back" },
  { key: "r", date: "2026-06-28", name: "Rent", amount: 1_400_000, income: false, overdue: false, status: "Held back" },
];

/** The real passbook page with made-up entries, for the signed-out screens. Labelled as an example. */
export function SampleMonth() {
  return (
    <figure>
      <div className="overflow-hidden panel">
        <div className="px-6 pb-5 pt-6"><p className="text-ink-2">Safe to spend today</p><p className="mt-1 text-6xl font-semibold leading-none tracking-[-0.03em]">₹680</p></div>
        <div className="border-t border-line"><Ledger entries={ENTRIES} due={DUE} today="2026-06-18" currency="INR" leftLabel="Left" caption="Example entries" /></div>
      </div>
      <figcaption className="mt-3 text-sm text-muted">Example with sample numbers</figcaption>
    </figure>
  );
}
