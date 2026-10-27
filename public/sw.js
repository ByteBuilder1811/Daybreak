/* Daybreak service worker.
 * Deliberately minimal: it caches ONLY a static offline page and static build assets.
 * Financial pages and API responses are never cached (privacy: nothing sensitive is stored on-device by the SW). */
const CACHE = "daybreak-shell-v2";
const OFFLINE = "/offline";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(() => caches.match(OFFLINE)));
  }
});

/* Web Push: show the notification even when the app is closed. The payload is end-to-end encrypted to this device. */
self.addEventListener("push", (e) => {
  let d = { title: "Daybreak", body: "", url: "/review", tag: "daybreak" };
  try { d = { ...d, ...e.data.json() }; } catch (_) {}
  e.waitUntil(
    self.registration.showNotification(d.title, {
      body: d.body, tag: d.tag, renotify: true, icon: "/icon-192", badge: "/icon-192", data: { url: d.url }, requireInteraction: false,
    }),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if ("focus" in c) { c.navigate(url).catch(() => {}); return c.focus(); }
      return self.clients.openWindow(url);
    }),
  );
});
