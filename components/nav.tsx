"use client";
import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { usePathname } from "next/navigation";
import { CalendarClock, ChartColumn, FlaskConical, Inbox, LayoutGrid, PiggyBank, Plus, ReceiptText, Search, Settings, Sunrise, Target, Upload, Wallet, X, type LucideIcon } from "lucide-react";
import { Logo, Mark } from "./logo";
import { openPalette, Palette } from "./palette";

interface Item { href: string; label: string; short?: string; icon: LucideIcon; text?: string }
const ALL: Item[] = [
  { href: "/", label: "Today", icon: Sunrise },
  { href: "/transactions", label: "Transactions", icon: ReceiptText },
  { href: "/bills", label: "Bills & income", short: "Bills", icon: CalendarClock },
  { href: "/budgets", label: "Budgets", icon: Target, text: "Limits by category" },
  { href: "/insights", label: "Insights", icon: ChartColumn, text: "Where money goes" },
  { href: "/goals", label: "Savings", icon: PiggyBank, text: "What you’re saving for" },
  { href: "/accounts", label: "Accounts", icon: Wallet, text: "Balances" },
  { href: "/review", label: "Review", icon: Inbox, text: "Payments to label" },
  { href: "/import", label: "Import", icon: Upload, text: "Bank statements" },
  { href: "/settings", label: "Settings", icon: Settings, text: "Look, alerts, data" },
  { href: "/lab", label: "Reliability lab", icon: FlaskConical, text: "Payment simulator" },
];
const BAR = ["/", "/transactions", "/bills", "/budgets", "/insights"];
const DOCK = ["/", "/transactions", "/bills"];
const find = (h: string) => ALL.find((i) => i.href === h)!;

const Count = ({ n }: { n: number }) => (n > 0 ? <span className="tabular rounded-full bg-pop px-2 text-xs font-bold leading-5 text-[#16140f]" aria-label={`${n} to review`}>{n}</span> : null);

export function Nav({ pendingReview = 0 }: { pendingReview?: number }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => { setMore(false); pop.current?.hidePopover?.(); }, [path]);
  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setMore(false); opener.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    menu.current?.querySelector<HTMLElement>("a")?.focus();
    document.documentElement.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.documentElement.style.overflow = ""; };
  }, [more]);

  const on = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
  const lit = (h: string) => on(h) && !more; // while the menu is open, only Menu is lit
  // one pill slides between the bar's links; before it is measured the link paints its own
  const bar = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => { const a = bar.current?.querySelector<HTMLElement>("[aria-current]"); setPill(a?.offsetWidth ? { x: a.offsetLeft, w: a.offsetWidth } : null); };
    measure();
    const ro = new ResizeObserver(measure);
    if (bar.current) ro.observe(bar.current);
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [path]);
  const rest = ALL.filter((i) => !DOCK.includes(i.href));
  const behind = ALL.filter((i) => !BAR.includes(i.href));

  const Dock = ({ item }: { item: Item }) => (
    <Link href={item.href} aria-current={on(item.href) ? "page" : undefined} aria-label={item.label} className={`flex min-w-14 flex-1 flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-semibold tracking-[-0.01em] ${lit(item.href) ? "text-white" : "text-white/65"}`}>
      <span className={`grid h-8 w-12 place-items-center rounded-full transition-colors duration-200 ${lit(item.href) ? "bg-pop text-[#16140f]" : ""}`}><item.icon size={20} strokeWidth={lit(item.href) ? 2.25 : 1.9} aria-hidden /></span>{item.short ?? item.label}
    </Link>
  );

  return (
    <>
      <Palette pages={ALL} />

      {/* wide screens: one floating bar */}
      <header className="sticky top-0 z-30 hidden px-6 pt-4 md:block">
        <div className="mx-auto flex max-w-[74rem] items-center gap-2 rounded-full bg-surface p-2 shadow-[0_6px_28px_rgb(20_19_15/0.08)]">
          <Link href="/" aria-label="Daybreak, go to today" className="mr-2 rounded-full pl-1.5 pr-2"><span className="max-lg:hidden"><Logo /></span><span className="lg:hidden"><Mark size={34} /></span></Link>
          <nav ref={bar} aria-label="Main" className="relative flex min-w-0 flex-1 items-center gap-0.5">
            {pill && <span aria-hidden className="absolute left-0 top-0 h-full rounded-full bg-accent transition-[transform,width] duration-300 ease-out" style={{ width: pill.w, transform: `translateX(${pill.x}px)` }} />}
            {BAR.map((h) => { const i = find(h); return (
              <Link key={h} href={h} aria-current={on(h) ? "page" : undefined} className={`relative flex min-h-10 items-center rounded-full px-3.5 text-[0.9375rem] font-semibold transition-colors duration-150 lg:px-4 ${on(h) ? `text-on-accent ${pill ? "" : "bg-accent"}` : "text-ink-2 hover:text-ink"}`}>{i.short ?? i.label}</Link>
            ); })}
          </nav>
          <button type="button" onClick={openPalette} aria-label="Search" title="Search (⌘K)" className="grid size-10 cursor-pointer place-items-center rounded-full text-ink-2 hover:bg-raised hover:text-ink"><Search size={19} strokeWidth={2} aria-hidden /></button>
          <Link href="/transactions/new?type=expense" className="flex min-h-10 items-center gap-1.5 rounded-full bg-pop px-4 text-[0.9375rem] font-bold text-[#16140f] transition-transform duration-150 active:scale-[0.97]"><Plus size={18} strokeWidth={2.5} aria-hidden />Add expense</Link>
          <button type="button" popoverTarget={id} aria-label="Menu" className="relative grid size-10 cursor-pointer place-items-center rounded-full bg-raised hover:bg-line-strong"><LayoutGrid size={18} strokeWidth={2} aria-hidden />{pendingReview > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-surface bg-negative" />}</button>
        </div>
        <div ref={pop} id={id} popover="auto" className="popover menu-pop w-80 p-2">
          <ul>{behind.map((i) => (
            <li key={i.href}><Link href={i.href} aria-current={on(i.href) ? "page" : undefined} className={`flex items-center gap-3 rounded-2xl p-2.5 hover:bg-raised ${on(i.href) ? "bg-raised" : ""}`}>
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-raised"><i.icon size={18} strokeWidth={2} aria-hidden /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold leading-tight">{i.label}</span><span className="text-sm text-muted">{i.text}</span></span>{i.href === "/review" && <Count n={pendingReview} />}</Link></li>))}</ul>
        </div>
      </header>

      {/* phones: full-screen menu */}
      {more && (
        <div ref={menu} id="more-menu" role="dialog" aria-modal="true" aria-label="More" className="menu-full fixed inset-0 z-40 flex flex-col overflow-y-auto bg-pop px-5 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] text-[#16140f] md:hidden">
          <div className="flex items-center justify-between">
            <p className="wide text-lg font-bold">Daybreak</p>
            <button aria-label="Close" onClick={() => { setMore(false); opener.current?.focus(); }} className="grid size-11 place-items-center rounded-full bg-black/10"><X size={22} strokeWidth={2.25} aria-hidden /></button>
          </div>
          <ul className="mt-auto pt-6">{rest.map((i, n) => (
            <li key={i.href} style={{ "--i": n } as CSSProperties}><Link href={i.href} aria-current={on(i.href) ? "page" : undefined} className="wide flex min-h-12 items-center gap-3 text-[1.875rem] font-bold leading-none">{i.label}{on(i.href) && <span aria-hidden className="size-2.5 rounded-full bg-[#16140f]" />}{i.href === "/review" && pendingReview > 0 && <span className="tabular rounded-full bg-[#16140f] px-2.5 text-sm leading-6 tracking-normal text-white">{pendingReview}</span>}</Link></li>))}</ul>
          <button type="button" onClick={() => { setMore(false); openPalette(); }} className="mt-6 flex min-h-13 items-center gap-3 rounded-full bg-black/10 px-5 text-left font-semibold"><Search size={19} strokeWidth={2.25} aria-hidden />Search anything</button>
        </div>
      )}
      {/* phones: floating dock */}
      <nav aria-label="Main" className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 mx-auto flex h-17 max-w-md items-stretch rounded-full bg-dock px-2 shadow-[0_12px_32px_rgb(0_0_0/0.28)] md:hidden">
        <Dock item={find("/")} />
        <Dock item={find("/transactions")} />
        <Link href="/transactions/new?type=expense" aria-label="Add a transaction" className="grid min-w-14 flex-1 place-items-center"><span className="grid size-13 place-items-center rounded-full bg-pop text-[#16140f] transition-transform duration-150 active:scale-90"><Plus size={27} strokeWidth={2.5} aria-hidden /></span></Link>
        <Dock item={find("/bills")} />
        <button ref={opener} type="button" aria-label="More" aria-expanded={more} aria-controls="more-menu" onClick={() => setMore((v) => !v)} className={`flex min-w-14 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-semibold ${more || rest.some((i) => on(i.href)) ? "text-white" : "text-white/65"}`}>
          <span className={`relative grid h-8 w-12 place-items-center rounded-full ${more || rest.some((i) => on(i.href)) ? "bg-pop text-[#16140f]" : ""}`}>{more ? <X size={20} strokeWidth={2.25} aria-hidden /> : <LayoutGrid size={19} strokeWidth={2} aria-hidden />}{pendingReview > 0 && !more && <span aria-hidden className="absolute right-1.5 top-0.5 size-2.5 rounded-full border-2 border-dock bg-negative" />}</span>Menu
        </button>
      </nav>
    </>
  );
}
