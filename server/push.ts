import "server-only";
import fs from "node:fs";
import path from "node:path";
import webpush from "web-push";
import { withUser } from "./db";
import { payee } from "@/lib/payee";
import { formatMoney } from "@/domain/finance/money";

interface Vapid { publicKey: string; privateKey: string; subject: string }
let cached: Vapid | null = null;

/** VAPID keys come from env in production; in dev they are generated once and kept in .data/vapid.json (gitignored). */
export function vapid(): Vapid {
  if (cached) return cached;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  const subject = VAPID_SUBJECT || "mailto:admin@localhost.invalid";
  if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) return (cached = { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, subject });
  if (process.env.NODE_ENV === "production" && process.env.PGLITE_DIR !== "memory" && process.env.DATABASE_URL)
    throw new Error("VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY must be set in production");
  const file = path.join(process.cwd(), ".data", "vapid.json");
  try {
    cached = { ...JSON.parse(fs.readFileSync(file, "utf8")), subject } as Vapid;
  } catch {
    const k = webpush.generateVAPIDKeys();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(k), { mode: 0o600 });
    cached = { ...k, subject };
  }
  return cached;
}

export interface PushPayload { title: string; body: string; url: string; tag: string }

export function buildCapturePayload(a: { type: "expense" | "income"; amount: number; merchant: string | null }, currency: string, txId: string): PushPayload {
  const who = a.merchant ? ` ${a.type === "expense" ? "to" : "from"} ${payee(a.merchant)}` : "";
  return {
    title: a.type === "expense" ? `Paid ${formatMoney(a.amount, currency, { compact: true })}${who}` : `Received ${formatMoney(a.amount, currency, { compact: true })}${who}`,
    body: "What was this for? Tap to label it.",
    url: "/review",
    tag: `tx-${txId}`,
  };
}

export async function saveSubscription(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, label: string | null) {
  await withUser(userId, (tx) =>
    tx.query(
      `INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth,label) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (endpoint) DO UPDATE SET p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth, label=EXCLUDED.label, user_id=EXCLUDED.user_id`,
      [userId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, label?.slice(0, 80) ?? null]),
  );
}
export const removeSubscription = (userId: string, endpoint: string) =>
  withUser(userId, (tx) => tx.query("DELETE FROM push_subscriptions WHERE endpoint=$1", [endpoint]));
export const countSubscriptions = (userId: string) =>
  withUser(userId, async (tx) => (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM push_subscriptions"))[0]!.n);

/** Send to every device of the user. Expired subscriptions (404/410) are pruned. Never throws. */
export async function notifyUser(userId: string, payload: PushPayload, send: typeof webpush.sendNotification = webpush.sendNotification): Promise<{ sent: number; removed: number }> {
  let sent = 0, removed = 0;
  try {
    const v = vapid();
    const subs = await withUser(userId, (tx) => tx.query<{ id: string; endpoint: string; p256dh: string; auth: string }>("SELECT id,endpoint,p256dh,auth FROM push_subscriptions"));
    await Promise.all(subs.map(async (s) => {
      try {
        await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), {
          vapidDetails: { subject: v.subject, publicKey: v.publicKey, privateKey: v.privateKey }, TTL: 60 * 60 * 6, urgency: "high", timeout: 5000,
        });
        sent++;
        await withUser(userId, (tx) => tx.query("UPDATE push_subscriptions SET last_success_at=now() WHERE id=$1", [s.id]));
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { removed++; await withUser(userId, (tx) => tx.query("DELETE FROM push_subscriptions WHERE id=$1", [s.id])); }
      }
    }));
  } catch { /* push is best-effort; the capture itself already succeeded */ }
  return { sent, removed };
}
