import { MonthStrip, type StripDay } from "@/components/month-strip";
import { Money } from "@/components/ui";

const SPENT = [1240, 460, 0, 890, 2150, 640, 320, 1180, 0, 760, 1490, 540, 980, 410, 1720, 0, 830, 620];
const DUE: Record<number, StripDay["due"]> = { 21: [{ name: "Electricity", amount: 180_000, income: false }], 25: [{ name: "Netflix", amount: 64_900, income: false }], 28: [{ name: "Rent", amount: 1_400_000, income: false }], 30: [{ name: "Salary", amount: 6_200_000, income: true }] };

/** The real component with made-up numbers, for the signed-out screens. Labelled as an example. */
export function SampleStrip() {
  const days: StripDay[] = Array.from({ length: 30 }, (_, i) => ({ date: `2026-06-${String(i + 1).padStart(2, "0")}`, spent: (SPENT[i] ?? 0) * 100, due: DUE[i + 1] ?? [] }));
  return (
    <figure>
      <p className="text-lg font-medium text-hero-2">Safe to spend today</p>
      <p className="mt-1 text-6xl font-semibold leading-none tracking-[-0.03em] text-hero-accent"><Money minor={68_000} /></p>
      <div className="mt-8"><MonthStrip days={days} today="2026-06-18" allowance={130_000} nextAllowance={128_000} currency="INR" /></div>
      <figcaption className="mt-5 text-sm text-hero-2">Example month with sample numbers</figcaption>
    </figure>
  );
}
