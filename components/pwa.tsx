"use client";
import { useEffect, useState } from "react";
import { Mark } from "./logo";

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

export function PwaRegister() {
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {});
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
    let seen = false;
    try { seen = localStorage.getItem("pwa-dismissed") === "1"; } catch {}
    setDismissed(Boolean(standalone) || seen);
    setIos(/iphone|ipad/i.test(navigator.userAgent) && !standalone);
    const h = (e: Event) => { e.preventDefault(); setEvt(e as InstallEvent); };
    window.addEventListener("beforeinstallprompt", h);
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);
  if (dismissed || (!evt && !ios)) return null;
  const close = () => { setDismissed(true); try { localStorage.setItem("pwa-dismissed", "1"); } catch {} };
  return (
    <div role="region" aria-label="Install app" className="fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 flex items-start gap-3 rounded-2xl border border-line bg-surface p-4 shadow-float md:bottom-4 md:left-auto md:right-4 md:max-w-sm">
      <Mark size={40} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Keep Daybreak on your home screen</p>
        <p className="mt-0.5 text-sm text-ink-2">{evt ? "Opens like an app, one tap away." : "Tap Share, then Add to Home Screen."}</p>
        <div className="mt-3 flex gap-2">
          {evt && <button className="btn-primary" onClick={async () => { await evt.prompt(); close(); }}>Install</button>}
          <button className="btn-quiet" onClick={close}>Not now</button>
        </div>
      </div>
    </div>
  );
}
