"use client";
import { useEffect, useState, useTransition } from "react";
import { removePushSubscriptionAction, savePushSubscriptionAction, sendTestPushAction } from "@/server/actions";

function b64ToUint8(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

type Status = "checking" | "unsupported" | "ios-install" | "blocked" | "off" | "on";

export function PushToggle({ publicKey }: { publicKey: string }) {
  const [status, setStatus] = useState<Status>("checking");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad/i.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setStatus(ios && !standalone ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setStatus("blocked");
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        setStatus(sub && Notification.permission === "granted" ? "on" : "off");
      } catch { setStatus("off"); }
    })();
  }, []);

  const enable = () => start(async () => {
    setMsg("");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setStatus(perm === "denied" ? "blocked" : "off");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(publicKey) }));
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const res = await savePushSubscriptionAction(json, navigator.userAgent.includes("iPhone") ? "iPhone" : navigator.userAgent.includes("Android") ? "Android" : "Browser");
      if (!res.ok) throw new Error(res.error);
      setStatus("on"); setMsg("Notifications are on for this device.");
    } catch (e) { setMsg(`Could not turn notifications on: ${(e as Error).message}`); }
  });
  const disable = () => start(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await removePushSubscriptionAction(sub.endpoint); await sub.unsubscribe(); }
    setStatus("off"); setMsg("Notifications are off for this device.");
  });
  const test = () => start(async () => {
    const r = await sendTestPushAction();
    setMsg(r.sent > 0 ? "Sent — it should arrive in a moment." : "Nothing was sent; no active device is subscribed.");
  });

  return (
    <div className="space-y-3 text-sm" data-testid="push-toggle" data-status={status}>
      {status === "checking" && <p className="text-muted">Checking this device…</p>}
      {status === "unsupported" && <p className="text-muted">This browser can’t receive push notifications. Try Chrome on Android, or install the app to your iPhone home screen first.</p>}
      {status === "ios-install" && <p className="text-muted">On iPhone, notifications work only for the installed app: tap Share → <strong className="text-ink">Add to Home Screen</strong>, open Daybreak from your home screen, then come back here.</p>}
      {status === "blocked" && <p className="text-caution">Notifications are blocked for this site. Allow them in your browser or phone settings, then reload.</p>}
      {status === "off" && <button type="button" className="btn-primary" disabled={pending} onClick={enable}>Turn on payment notifications</button>}
      {status === "on" && (
        <div className="flex flex-wrap items-center gap-2"><span className="badge border-positive/40 text-positive">On for this device</span>
          <button type="button" className="btn-ghost" disabled={pending} onClick={test}>Send a test</button>
          <button type="button" className="btn-ghost" disabled={pending} onClick={disable}>Turn off</button></div>
      )}
      {msg && <p role="status" className="text-xs text-muted">{msg}</p>}
    </div>
  );
}
