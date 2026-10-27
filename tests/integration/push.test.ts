import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.PGLITE_DIR = "memory";
process.env.VAPID_PUBLIC_KEY = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";
process.env.VAPID_PRIVATE_KEY = "UUxI4O8-FbRouAevSmBQ6o18hgE4nSG3qwvJTfKc-ls";
delete process.env.DATABASE_URL;

let db: typeof import("@/server/db"), push: typeof import("@/server/push"), ing: typeof import("@/server/ingest"), m: typeof import("@/server/mutations");
let U = "", V = "", token = "";

beforeAll(async () => {
  db = await import("@/server/db"); push = await import("@/server/push"); ing = await import("@/server/ingest"); m = await import("@/server/mutations");
  const mk = async (e: string) => (await db.withAdmin((tx) => tx.query<{ id: string }>("INSERT INTO users(email,password_hash) VALUES ($1,'x') RETURNING id", [e])))[0]!.id;
  U = await mk("pu@example.com"); V = await mk("pv@example.com");
  for (const id of [U, V]) await db.withUser(id, (tx) => tx.query("INSERT INTO profiles(user_id) VALUES ($1)", [id]));
  const acc = await db.withUser(U, (tx) => m.saveAccount(tx, U, { name: "Main", kind: "bank", openingBalance: 1000, openingAsOf: "2026-10-01", includeInSpendable: true }));
  token = await ing.createIngestToken(U, "phone", acc);
});
afterAll(() => db.closeDb());

const sub = (n: number) => ({ endpoint: `https://push.example.com/send/${n}`, keys: { p256dh: "p".repeat(20), auth: "a".repeat(10) } });

describe("web push", () => {
  it("stores subscriptions per user, idempotently, isolated by RLS", async () => {
    await push.saveSubscription(U, sub(1), "Android");
    await push.saveSubscription(U, sub(1), "Android");
    await push.saveSubscription(U, sub(2), "iPhone");
    expect(await push.countSubscriptions(U)).toBe(2);
    expect(await push.countSubscriptions(V)).toBe(0);
    await push.removeSubscription(V, sub(1).endpoint); // V cannot remove U's device
    expect(await push.countSubscriptions(U)).toBe(2);
  });
  it("sends one encrypted payload per device and prunes expired subscriptions", async () => {
    const send = vi.fn(async (s: { endpoint: string }) => { if (s.endpoint.endsWith("/2")) throw Object.assign(new Error("gone"), { statusCode: 410 }); return {} as never; });
    const r = await push.notifyUser(U, { title: "t", body: "b", url: "/review", tag: "x" }, send as never);
    expect(r).toEqual({ sent: 1, removed: 1 });
    expect(send).toHaveBeenCalledTimes(2);
    const opts = (send.mock.calls[0] as unknown as [unknown, string, { vapidDetails: { publicKey: string }; urgency: string }])[2];
    expect(opts.vapidDetails.publicKey).toBe(process.env.VAPID_PUBLIC_KEY);
    expect(opts.urgency).toBe("high");
    expect(await push.countSubscriptions(U)).toBe(1);
  });
  it("a push failure never breaks the capture", async () => {
    const send = vi.fn(async () => { throw new Error("network down"); });
    await expect(push.notifyUser(U, { title: "t", body: "b", url: "/", tag: "y" }, send as never)).resolves.toMatchObject({ sent: 0 });
    const r = await ing.ingestAlert(token, "Rs 90.00 debited from A/c XX1 at CHAI UPI Ref 720000000001");
    expect(r).toMatchObject({ status: "created", amount: 9000 });
  });
});
