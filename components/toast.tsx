"use client";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import { FLASH_COOKIE, type Flash } from "@/lib/flash";
import { undoAction } from "@/server/actions";

const EVENT = "daybreak:toast";
/** Show a short confirmation, optionally with Undo. */
export const toast = (f: Flash) => window.dispatchEvent(new CustomEvent<Flash>(EVENT, { detail: f }));

/** Show the message a server action left in the flash cookie, once. */
export function announceFlash() {
  const raw = document.cookie.split("; ").find((c) => c.startsWith(`${FLASH_COOKIE}=`))?.slice(FLASH_COOKIE.length + 1);
  if (!raw) return;
  document.cookie = `${FLASH_COOKIE}=; path=/; max-age=0`;
  try { toast(JSON.parse(decodeURIComponent(raw)) as Flash); } catch { /* not ours */ }
}

export function Toaster() {
  const [item, setItem] = useState<(Flash & { key: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const path = usePathname();
  const router = useRouter();

  const hold = () => clearTimeout(timer.current);
  const start = useCallback((ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(() => setItem(null), ms); }, []);

  useEffect(() => {
    const on = (e: Event) => {
      const f = (e as CustomEvent<Flash>).detail;
      setBusy(false);
      setItem({ ...f, key: Date.now() });
      start(f.undo || f.tone === "error" ? 8000 : 4500);
    };
    window.addEventListener(EVENT, on);
    return () => { window.removeEventListener(EVENT, on); clearTimeout(timer.current); };
  }, [start]);
  useEffect(() => { announceFlash(); }, [path]);

  const undo = async () => {
    if (!item?.undo || busy) return;
    hold(); setBusy(true);
    const r = await undoAction(item.undo.kind, item.undo.id);
    router.refresh();
    toast(r);
  };
  const bad = item?.tone === "error";
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-[60] flex justify-center md:bottom-8">
      {item && (
        <div key={item.key} data-testid="toast" onPointerEnter={hold} onPointerLeave={() => start(3000)} className="toast pointer-events-auto flex min-h-12 max-w-md items-center gap-3 rounded-[0.875rem] bg-ink py-2 pl-4 pr-2 text-canvas shadow-float">
          {bad ? <CircleAlert size={18} strokeWidth={1.75} className="shrink-0" aria-hidden /> : <CircleCheck size={18} strokeWidth={1.75} className="shrink-0" aria-hidden />}
          <span className="min-w-0 py-1 font-medium leading-snug">{item.text}</span>
          {item.undo && <button type="button" onClick={undo} disabled={busy} className="min-h-9 shrink-0 cursor-pointer rounded-[0.625rem] bg-canvas/16 px-3 font-semibold hover:bg-canvas/25 disabled:opacity-60">{busy ? "Undoing" : "Undo"}</button>}
          <button type="button" onClick={() => setItem(null)} aria-label="Dismiss" className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-[0.625rem] opacity-70 hover:bg-canvas/16 hover:opacity-100"><X size={18} aria-hidden /></button>
        </div>
      )}
    </div>
  );
}
