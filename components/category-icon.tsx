import { ArrowDownLeft, ArrowLeftRight, Bike, Briefcase, Bus, Clapperboard, GraduationCap, HeartPulse, Home, Landmark, PawPrint, Plane, ReceiptText, RotateCcw, ShoppingBag, ShoppingBasket, Tag, UtensilsCrossed, Zap, type LucideIcon } from "lucide-react";

const RULES: [RegExp, LucideIcon][] = [
  [/grocer|kirana|vegetable|milk/i, ShoppingBasket], [/dining|food|restaurant|eat|swiggy|zomato/i, UtensilsCrossed],
  [/fuel|petrol|bike/i, Bike], [/transport|travel to|cab|metro|commut/i, Bus], [/trip|travel|flight|holiday/i, Plane],
  [/rent|hous|home/i, Home], [/utilit|electric|water|gas|phone|internet|broadband/i, Zap], [/shop|cloth/i, ShoppingBag],
  [/health|medic|gym|fitness/i, HeartPulse], [/entertain|movie|stream|music|netflix|spotify|hotstar|prime/i, Clapperboard], [/salary|income|payroll/i, Briefcase],
  [/school|educat|course|book/i, GraduationCap], [/pet/i, PawPrint], [/bank|loan|emi|tax|insur/i, Landmark],
];

/** Category picture for rows, in ink on a neutral box. The category's own colour is one small dot on the corner. */
export function CategoryIcon({ name, color, type, size = 40 }: { name?: string | null; color?: string | null; type?: string; size?: number }) {
  const Icon = type === "transfer" ? ArrowLeftRight : type === "refund" ? RotateCcw : (name && RULES.find(([r]) => r.test(name))?.[1]) || (type === "income" ? ArrowDownLeft : name ? Tag : ReceiptText);
  return (
    <span aria-hidden className="relative grid shrink-0 place-items-center rounded-lg bg-raised text-ink-2" style={{ width: size, height: size }}>
      <Icon size={18} strokeWidth={1.75} />
      {color && type !== "transfer" && <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface" style={{ background: color }} />}
    </span>
  );
}
