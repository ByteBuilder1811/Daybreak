"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { BarChart3, CalendarClock, LayoutDashboard, PiggyBank, Receipt, Settings, Target, FlaskConical, Inbox, MoreHorizontal, Upload, Wallet, X } from "lucide-react";

const ITEMS = [
  { href: "/", label: "Today", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", icon: Receipt },
  { href: "/review", label: "Review", icon: Inbox },
  
  { href: "/bills", label: "Bills & income", icon: CalendarClock },
  { href: "/budgets", label: "Budgets", icon: Target },
  { href: "/accounts", label: "Accounts", icon: Wallet },
  { href: "/goals", label: "Savings", icon: PiggyBank },
  { href: "/insights", label: "Insights", icon: BarChart3 },
  { href: "/import", label: "Import", icon: Upload },
  { href: "/lab", label: "Reliability lab", icon: FlaskConical },
  { href: "/settings", label: "Settings", icon: Settings },
];

const PRIMARY = ["/", "/transactions", "/bills", "/budgets"];
const Count = ({ n }: { n: number }) => (n > 0 ? <span className="ml-auto rounded-full bg-lime px-1.5 text-xs font-medium text-ink-950" aria-label={`${n} to review`}>{n}</span> : null);

export function Nav({ pendingReview = 0 }: { pendingReview?: number }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => { setMore(false); }, [path]);
  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMore(false); };
    window.addEventListener("keydown", onKey);
    sheet.current?.querySelector<HTMLElement>("a")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [more]);
  const primary = ITEMS.filter((i) => PRIMARY.includes(i.href));
  const secondary = ITEMS.filter((i) => !PRIMARY.includes(i.href));
  const moreActive = secondary.some((i) => path.startsWith(i.href));
  const active = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
  return (
    <>
      <nav aria-label="Main" className="hidden w-60 shrink-0 border-r border-line p-4 md:block">
        <div className="mb-6 px-3 font-display text-xl text-lime">Daybreak</div>
        <ul className="space-y-1">
          {ITEMS.map(({ href, label, icon: Icon }) => (
            <li key={href}>
              <Link href={href} aria-current={active(href) ? "page" : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${active(href) ? "bg-forest-800 text-lime" : "text-muted hover:bg-forest-900 hover:text-cream"}`}>
                <Icon size={18} aria-hidden /> {label}{href === "/review" && <Count n={pendingReview} />}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {more && <button aria-label="Close menu" className="fixed inset-0 z-20 bg-black/60 md:hidden" onClick={() => setMore(false)} />}
      {more && (
        <div ref={sheet} id="more-sheet" role="dialog" aria-label="More" className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 rounded-t-3xl border border-line bg-ink-800 p-3 shadow-2xl md:hidden">
          <div className="mb-1 flex items-center justify-between px-3 pt-1"><p className="text-xs uppercase tracking-widest text-muted">More</p>
            <button aria-label="Close" onClick={() => setMore(false)} className="rounded-lg p-2 text-muted"><X size={18} /></button></div>
          <ul className="grid grid-cols-2 gap-2">
            {secondary.map(({ href, label, icon: Icon }) => (
              <li key={href}><Link href={href} aria-current={active(href) ? "page" : undefined}
                className={`flex min-h-12 items-center gap-3 rounded-xl border px-3 text-sm ${active(href) ? "border-lime/50 bg-forest-800 text-lime" : "border-line text-cream"}`}>
                <Icon size={18} aria-hidden /> {label}{href === "/review" && <Count n={pendingReview} />}</Link></li>
            ))}
          </ul>
        </div>
      )}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-ink-900/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {primary.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} aria-current={active(href) ? "page" : undefined}
            className={`flex min-h-[3.25rem] flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] ${active(href) ? "text-lime" : "text-muted"}`}>
            <Icon size={20} aria-hidden /> <span className="whitespace-nowrap">{label.split(" ")[0]}</span>
          </Link>
        ))}
        <button type="button" aria-expanded={more} aria-controls="more-sheet" onClick={() => setMore((v) => !v)}
          className={`flex min-h-[3.25rem] flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] ${more || moreActive ? "text-lime" : "text-muted"}`}>
          <span className="relative"><MoreHorizontal size={20} aria-hidden />{pendingReview > 0 && <span className="absolute -right-1.5 -top-1 size-2.5 rounded-full bg-lime" aria-hidden />}</span> <span>More</span>
        </button>
      </nav>
    </>
  );
}
