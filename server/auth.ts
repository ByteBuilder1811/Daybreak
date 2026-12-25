import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withAdmin, withUser } from "./db";

const COOKIE = "fs_session";
const SESSION_DAYS = 30;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, keyHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const key = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(key, expected);
}

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

// ---- naive in-memory rate limiter (per-process; use a shared store when scaling out) ----
const attempts = new Map<string, { n: number; reset: number }>();
const WINDOW_MS = 15 * 60_000;
/** True while the key is under its limit (does not count). */
export function rateLimitOk(key: string, max = 8): boolean {
  const cur = attempts.get(key);
  return !cur || cur.reset < Date.now() || cur.n < max;
}
/** Count one attempt (call on failures; sign-ups count every attempt). */
export function rateLimitHit(key: string) {
  const now = Date.now();
  if (attempts.size > 5000) for (const [k, v] of attempts) if (v.reset < now) attempts.delete(k);
  const cur = attempts.get(key);
  if (!cur || cur.reset < now) attempts.set(key, { n: 1, reset: now + WINDOW_MS });
  else cur.n += 1;
}
export const rateLimitReset = (key: string) => void attempts.delete(key);

export class AuthError extends Error {}

export async function signUp(email: string, password: string): Promise<string> {
  const id = await withAdmin(async (tx) => {
    const exists = await tx.query("SELECT 1 FROM users WHERE lower(email)=lower($1)", [email]);
    if (exists.length) throw new AuthError("An account with this email already exists.");
    const rows = await tx.query<{ id: string }>(
      "INSERT INTO users(email, password_hash) VALUES ($1,$2) RETURNING id",
      [email, hashPassword(password)],
    );
    return rows[0]!.id;
  });
  await withUser(id, async (tx) => {
    await tx.query("INSERT INTO profiles(user_id) VALUES ($1)", [id]);
    const defaults: Array<[string, string]> = [
      ["Groceries", "#84cc16"], ["Dining", "#f59e0b"], ["Transport", "#38bdf8"], ["Rent & Housing", "#a78bfa"],
      ["Utilities", "#2dd4bf"], ["Shopping", "#f472b6"], ["Health", "#fb7185"], ["Entertainment", "#facc15"],
      ["Salary", "#4ade80"], ["Other", "#94a3b8"],
    ];
    for (const [name, color] of defaults)
      await tx.query("INSERT INTO categories(user_id,name,color) VALUES ($1,$2,$3)", [id, name, color]);
  });
  return id;
}

export async function signIn(email: string, password: string): Promise<string> {
  const rows = await withAdmin((tx) =>
    tx.query<{ id: string; password_hash: string }>("SELECT id, password_hash FROM users WHERE lower(email)=lower($1)", [email]),
  );
  const row = rows[0];
  // always do the scrypt work to avoid a user-enumeration timing signal
  const ok = verifyPassword(password, row?.password_hash ?? hashPassword("dummy-password"));
  if (!row || !ok) throw new AuthError("Invalid email or password.");
  return row.id;
}

export const secureCookies = () => (process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : process.env.NODE_ENV === "production");

export async function createSession(userId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await withAdmin((tx) =>
    tx.query("INSERT INTO sessions(user_id, token_hash, expires_at) VALUES ($1,$2,$3)", [userId, sha256(token), expires.toISOString()]),
  );
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/",
    expires,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await withAdmin((tx) => tx.query("DELETE FROM sessions WHERE token_hash=$1", [sha256(token)]));
  jar.delete(COOKIE);
}

export async function destroyAllSessions(userId: string) {
  await withAdmin((tx) => tx.query("DELETE FROM sessions WHERE user_id=$1", [userId]));
  (await cookies()).delete(COOKIE);
}

export interface SessionUser { id: string; email: string }

export async function getUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const rows = await withAdmin((tx) =>
    tx.query<SessionUser>(
      "SELECT u.id, u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at > now()",
      [sha256(token)],
    ),
  );
  return rows[0] ?? null;
}

export async function requireUser(): Promise<SessionUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  return u;
}

export async function deleteAccount(userId: string) {
  await withAdmin((tx) => tx.query("DELETE FROM users WHERE id=$1", [userId]));
  (await cookies()).delete(COOKIE);
}
