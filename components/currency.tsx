"use client";
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { currencySymbol, exponentOf } from "@/domain/finance/money";

const Ctx = createContext("INR");
export const CurrencyProvider = ({ currency, children }: { currency: string; children: ReactNode }) => <Ctx.Provider value={currency}>{children}</Ctx.Provider>;

/** Amount field with the currency in front. `big` is for the one amount a screen is about. */
export function MoneyInput({ big, className = "", ...props }: ComponentProps<"input"> & { big?: boolean }) {
  const cur = useContext(Ctx);
  return (
    <span className="relative block">
      <span aria-hidden className={`pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-muted ${big ? "text-3xl" : "text-[0.9375rem]"}`}>{currencySymbol(cur)}</span>
      <input inputMode="decimal" autoComplete="off" placeholder={exponentOf(cur) ? "0.00" : "0"} {...props}
        className={`input tabular ${big ? "min-h-16 !pl-11 !text-3xl font-semibold" : "!pl-8"} ${className}`} />
    </span>
  );
}
