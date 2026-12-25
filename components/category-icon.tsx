import { ArrowDownLeft, ArrowLeftRight, Bike, Briefcase, Bus, Clapperboard, GraduationCap, HeartPulse, Home, Landmark, PawPrint, Plane, ReceiptText, RotateCcw, ShoppingBag, ShoppingBasket, Tag, UtensilsCrossed, Zap, type LucideIcon } from "lucide-react";

const RULES: [RegExp, LucideIcon][] = [
  [/grocer|kirana|vegetable|milk/i, ShoppingBasket], [/dining|food|restaurant|eat|swiggy|zomato/i, UtensilsCrossed],
  [/fuel|petrol|bike/i, Bike], [/transport|travel to|cab|metro|commut/i, Bus], [/trip|travel|flight|holiday/i, Plane],
  [/rent|hous|home/i, Home], [/utilit|electric|water|gas|phone|internet|broadband/i, Zap], [/shop|cloth/i, ShoppingBag],
  [/health|medic|gym|fitness/i, HeartPulse], [/entertain|movie|stream|music|netflix|spotify|hotstar|prime/i, Clapperboard], [/salary|income|payroll/i, Briefcase],
  [/school|educat|course|book/i, GraduationCap], [/pet/i, PawPrint], [/bank|loan|emi|tax|insur/i, Landmark],
];

/** Category picture for rows. The colour is the category's own colour, the same one used in charts. */
export function CategoryIcon({ name, color, type, size = 40 }: { name?: string | null; color?: string | null; type?: string; size?: number }) {
  const Icon = type === "transfer" ? ArrowLeftRight : type === "refund" ? RotateCcw : (name && RULES.find(([r]) => r.test(name))?.[1]) || (type === "income" ? ArrowDownLeft : name ? Tag : ReceiptText);
  const c = type === "transfer" || !color ? "var(--muted)" : color;
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-full" style={{ width: size, height: size, background: `color-mix(in oklab, ${c} 16%, transparent)`, color: `color-mix(in oklab, ${c} 62%, var(--ink))` }}>
      <Icon size={Math.round(size * 0.46)} strokeWidth={1.75} />
    </span>
  );
}
