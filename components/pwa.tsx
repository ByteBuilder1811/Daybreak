"use client";
import { useEffect, useState } from "react";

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
    <div role="region" aria-label="Install app" className="fixed inset-x-3 bottom-20 z-30 rounded-2xl border border-forest-700 bg-forest-900 p-4 text-sm shadow-xl md:bottom-4 md:left-auto md:max-w-sm">
      <p className="font-medium">Install Daybreak</p>
      <p className="mt-1 text-muted">{evt ? "Add it to your home screen for one-tap access." : "Tap Share, then “Add to Home Screen”."}</p>
      <div className="mt-3 flex gap-2">
        {evt && <button className="btn-primary" onClick={async () => { await evt.prompt(); close(); }}>Install</button>}
        <button className="btn-ghost" onClick={close}>Not now</button>
      </div>
    </div>
  );
}
