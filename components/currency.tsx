"use client";
import { createContext, useContext, type ComponentProps, type InputEvent, type ReactNode } from "react";
import { currencySymbol, exponentOf } from "@/domain/finance/money";

const Ctx = createContext("INR");
const Today = createContext("");
/** The person's currency and their local date, for every field below. */
export const CurrencyProvider = ({ currency, today, children }: { currency: string; today: string; children: ReactNode }) => <Ctx.Provider value={currency}><Today.Provider value={today}>{children}</Today.Provider></Ctx.Provider>;
export const useToday = () => useContext(Today);
export const useCurrency = () => useContext(Ctx);

/** 1234567.5 -> 12,34,567.5. Anything that isn't a plain amount is returned untouched so the person can see and fix it. */
export function groupAmount(raw: string, currency = "INR"): string {
  const s = raw.replace(/,/g, "");
  const m = /^(\d+)(\.\d*)?$/.exec(s);
  if (!m) return raw;
  const whole = m[1]!.replace(/^0+(?=\d)/, "");
  const g = currency === "INR" ? whole.replace(/(\d)(?=(\d\d)+\d$)/g, "$1,") : whole.replace(/\B(?=(\d{3})+$)/g, ",");
  return g + (m[2] ?? "");
}

/** Amount field with the currency in front and commas added while typing. `big` is for the one amount a screen is about. */
export function MoneyInput({ big, className = "", defaultValue, onInput, ...props }: Omit<ComponentProps<"input">, "defaultValue"> & { big?: boolean; defaultValue?: string }) {
  const cur = useContext(Ctx);
  const type = (e: InputEvent<HTMLInputElement>) => {
    const el = e.currentTarget, next = groupAmount(el.value, cur);
    if (next !== el.value) {
      // keep the caret after the same digit, whatever commas moved around it
      const digits = el.value.slice(0, el.selectionStart ?? el.value.length).replace(/,/g, "").length;
      el.value = next;
      let i = 0;
      for (let n = 0; i < next.length && n < digits; i++) if (next[i] !== ",") n++;
      el.setSelectionRange(i, i);
    }
    onInput?.(e);
  };
  return (
    <span className="relative block">
      <span aria-hidden className={`pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-muted ${big ? "text-3xl" : "text-[0.9375rem]"}`}>{currencySymbol(cur)}</span>
      <input inputMode="decimal" autoComplete="off" placeholder={exponentOf(cur) ? "0.00" : "0"} {...props} onInput={type} defaultValue={defaultValue ? groupAmount(defaultValue, cur) : defaultValue}
        className={`input tabular ${big ? "min-h-16 !pl-11 !text-3xl font-semibold" : "!pl-8"} ${className}`} />
    </span>
  );
}
