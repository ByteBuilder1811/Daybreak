"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { CalendarClock, ChartColumn, FlaskConical, Inbox, Menu, PiggyBank, Plus, ReceiptText, Search, Settings, Sunrise, Target, Upload, Wallet, X, type LucideIcon } from "lucide-react";
import { Logo } from "./logo";
import { openPalette, Palette } from "./palette";

interface Item { href: string; label: string; short?: string; icon: LucideIcon }
const GROUPS: { title?: string; items: Item[] }[] = [
  { items: [
    { href: "/", label: "Today", icon: Sunrise },
    { href: "/transactions", label: "Transactions", icon: ReceiptText },
    { href: "/review", label: "Review", icon: Inbox },
  ] },
  { title: "Plan", items: [
    { href: "/bills", label: "Bills & income", short: "Bills", icon: CalendarClock },
    { href: "/budgets", label: "Budgets", icon: Target },
    { href: "/goals", label: "Savings", icon: PiggyBank },
  ] },
  { title: "Money", items: [
    { href: "/accounts", label: "Accounts", icon: Wallet },
    { href: "/insights", label: "Insights", icon: ChartColumn },
    { href: "/import", label: "Import", icon: Upload },
  ] },
  { title: "More", items: [
    { href: "/settings", label: "Settings", icon: Settings },
    { href: "/lab", label: "Reliability lab", icon: FlaskConical },
  ] },
];
const TABS = ["/", "/transactions", "/bills"];

const Count = ({ n }: { n: number }) => (n > 0 ? <span className="tabular ml-auto rounded-md bg-accent px-1.5 text-xs font-semibold leading-5 text-on-accent" aria-label={`${n} to review`}>{n}</span> : null);

export function Nav({ pendingReview = 0 }: { pendingReview?: number }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  const [keys, setKeys] = useState("⌘K");
  useEffect(() => { if (!/mac|iphone|ipad/i.test(navigator.platform)) setKeys("Ctrl K"); }, []);
  const sheet = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => { setMore(false); }, [path]);
  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setMore(false); opener.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    sheet.current?.querySelector<HTMLElement>("a")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [more]);

  const active = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
  const all = GROUPS.flatMap((g) => g.items);
  const tab = (h: string) => all.find((i) => i.href === h)!;
  const rest = all.filter((i) => !TABS.includes(i.href));
  const tabClass = (on: boolean) => `flex min-h-14 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 text-xs font-medium ${on ? "text-accent-ink" : "text-muted"}`;
  const Tab = ({ item }: { item: Item }) => (
    <Link href={item.href} aria-current={active(item.href) ? "page" : undefined} className={tabClass(active(item.href))}>
      <item.icon size={22} strokeWidth={active(item.href) ? 2 : 1.75} aria-hidden /> {item.short ?? item.label}
    </Link>
  );

  return (
    <>
      <Palette pages={all} />
      <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col overflow-y-auto border-r border-line bg-sunken px-3 py-5 md:flex">
        <Link href="/" className="mb-6 rounded-lg px-2.5 text-ink" aria-label="Daybreak, go to today"><Logo /></Link>
        <button type="button" onClick={openPalette} className="mb-4 flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-surface px-2.5 text-[0.9375rem] text-muted transition-colors duration-150 hover:border-line-strong hover:text-ink"><Search size={18} strokeWidth={1.75} aria-hidden />Search<kbd className="ml-auto rounded-md bg-raised px-1.5 font-sans text-xs leading-5">{keys}</kbd></button>
        {GROUPS.map((g, i) => (
          <div key={g.title ?? i} className={g.title === "More" ? "mt-auto pt-6" : i ? "mt-5" : ""}>
            {g.title && g.title !== "More" && <p className="mb-1.5 px-2.5 text-sm text-muted">{g.title}</p>}
            <ul className="space-y-0.5">
              {g.items.map(({ href, label, icon: Icon }) => (
                <li key={href}>
                  <Link href={href} aria-current={active(href) ? "page" : undefined}
                    className={`flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-[0.9375rem] transition-colors duration-150 ${active(href) ? "bg-raised font-semibold text-ink" : "text-ink-2 hover:bg-raised/60 hover:text-ink"}`}>
                    <Icon size={18} strokeWidth={1.75} aria-hidden className={active(href) ? "text-accent-ink" : "text-muted"} /> {label}{href === "/review" && <Count n={pendingReview} />}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      {more && <button aria-label="Close menu" tabIndex={-1} className="fixed inset-0 z-20 bg-black/55 md:hidden" onClick={() => setMore(false)} />}
      {more && (
        <div ref={sheet} id="more-sheet" role="dialog" aria-label="More" className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 rounded-t-[1.25rem] border-t border-line bg-surface p-4 shadow-float md:hidden">
          <div className="mb-2 flex items-center justify-between pl-2"><p className="text-lg font-semibold">More</p>
            <button type="button" onClick={() => { setMore(false); openPalette(); }} className="btn-quiet ml-auto"><Search size={18} strokeWidth={1.75} aria-hidden />Search</button>
            <button aria-label="Close" onClick={() => setMore(false)} className="grid size-10 place-items-center rounded-xl text-muted"><X size={20} strokeWidth={1.75} /></button></div>
          <ul className="grid grid-cols-2 gap-1">
            {rest.map(({ href, label, icon: Icon }) => (
              <li key={href}><Link href={href} aria-current={active(href) ? "page" : undefined}
                className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-[0.9375rem] font-medium active:bg-raised ${active(href) ? "bg-raised" : ""}`}>
                <Icon size={20} strokeWidth={1.75} aria-hidden className={active(href) ? "text-accent-ink" : "text-muted"} /> {label}{href === "/review" && <Count n={pendingReview} />}</Link></li>
            ))}
          </ul>
        </div>
      )}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-sunken pb-[env(safe-area-inset-bottom)] md:hidden">
        <Tab item={tab("/")} />
        <Tab item={tab("/transactions")} />
        <Link href="/transactions/new?type=expense" aria-label="Add a transaction" className="grid flex-1 place-items-center">
          <span className="grid h-10 w-14 place-items-center rounded-2xl bg-accent text-on-accent transition-transform duration-150 active:scale-95"><Plus size={24} strokeWidth={2.25} aria-hidden /></span>
        </Link>
        <Tab item={tab("/bills")} />
        <button ref={opener} type="button" aria-expanded={more} aria-controls="more-sheet" onClick={() => setMore((v) => !v)} className={tabClass(more || rest.some((i) => active(i.href)))}>
          <span className="relative"><Menu size={22} strokeWidth={1.75} aria-hidden />{pendingReview > 0 && <span className="absolute -right-1 -top-0.5 size-2.5 rounded-full border-2 border-sunken bg-accent" aria-hidden />}</span> More
        </button>
      </nav>
    </>
  );
}
