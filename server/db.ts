import "server-only";
import fs from "node:fs";
import path from "node:path";

/**
 * Database access. Two drivers behind one interface:
 *  - `pg` when DATABASE_URL is set (any Postgres incl. Supabase),
 *  - embedded PGlite (real Postgres in WASM) in ./.data otherwise.
 * User-owned data is only reachable through `withUser`, which drops to the
 * non-privileged `app_user` role and sets `app.user_id`, so RLS applies.
 */
export interface Tx {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

interface Driver {
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

async function createPgDriver(url: string): Promise<Driver> {
  const { Pool, types } = await import("pg");
  // bigint -> JS number (safe: amounts are paise, far below 2^53) ; DATE -> 'YYYY-MM-DD' string
  types.setTypeParser(20, (v: string) => Number(v));
  types.setTypeParser(1082, (v: string) => v);
  const pool = new Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX) || 10 });
  return {
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const res = await fn({ query: async (s, p) => (await client.query(s, p as unknown[])).rows });
        await client.query("COMMIT");
        return res;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function createPgliteDriver(dir: string): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  const location = dir === "memory" ? undefined : path.resolve(dir);
  if (location) fs.mkdirSync(path.dirname(location), { recursive: true });
  const db = new PGlite({
    ...(location ? { dataDir: location } : {}),
    parsers: { 20: (v: string) => Number(v), 1082: (v: string) => v },
  });
  await db.waitReady;
  return {
    transaction: (fn) =>
      db.transaction((t) => fn({ query: async (s, p) => (await t.query(s, p as unknown[])).rows as never })),
    close: () => db.close(),
  };
}

type G = typeof globalThis & { __financeDb?: Promise<Driver> };
const g = globalThis as G;

async function init(): Promise<Driver> {
  const url = process.env.DATABASE_URL;
  const driver = url ? await createPgDriver(url) : await createPgliteDriver(process.env.PGLITE_DIR ?? ".data/pglite");
  await migrate(driver);
  return driver;
}

export function driver(): Promise<Driver> {
  g.__financeDb ??= init();
  return g.__financeDb;
}

export async function closeDb() {
  if (g.__financeDb) await (await g.__financeDb).close();
  g.__financeDb = undefined;
}

async function migrate(d: Driver) {
  await d.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(727274)");
    await tx.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const done = new Set((await tx.query<{ version: string }>("SELECT version FROM schema_migrations")).map((r) => r.version));
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8");
      // simple statement splitter is unsafe for functions; run as a multi-statement script
      await runScript(tx, sql);
      await tx.query("INSERT INTO schema_migrations(version) VALUES ($1)", [f]);
    }
  });
}

async function runScript(tx: Tx, sql: string) {
  // Migrations separate statements with a line containing only `--;;`
  for (const stmt of sql.split(/^--;;\s*$/m)) {
    if (stmt.trim()) await tx.query(stmt);
  }
}

/** Privileged access (auth tables, account deletion). Never expose to user-controlled SQL. */
export async function withAdmin<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await driver()).transaction(fn);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Run `fn` as `userId` under RLS in a single DB transaction. */
export async function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID_RE.test(userId)) throw new Error("invalid user id");
  return (await driver()).transaction(async (tx) => {
    await tx.query("SET LOCAL ROLE app_user");
    await tx.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    return fn(tx);
  });
}
