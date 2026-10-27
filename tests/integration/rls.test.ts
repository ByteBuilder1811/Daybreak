import { beforeAll, afterAll, describe, expect, it } from "vitest";

process.env.PGLITE_DIR = "memory";
delete process.env.DATABASE_URL;

let db: typeof import("@/server/db");
let A = "";
let B = "";

beforeAll(async () => {
  db = await import("@/server/db");
  const mk = async (email: string) =>
    (await db.withAdmin((tx) => tx.query<{ id: string }>("INSERT INTO users(email,password_hash) VALUES ($1,'x') RETURNING id", [email])))[0]!.id;
  A = await mk("a@example.com");
  B = await mk("b@example.com");
});
afterAll(async () => db.closeDb());

describe("row-level security", () => {
  it("applies migrations and creates tables", async () => {
    const rows = await db.withAdmin((tx) => tx.query("SELECT 1 FROM schema_migrations"));
    expect(rows.length).toBeGreaterThan(0);
  });

  it("user B cannot read, update, or delete user A's rows", async () => {
    const acc = await db.withUser(A, (tx) =>
      tx.query<{ id: string }>("INSERT INTO accounts(user_id,name) VALUES ($1,'A bank') RETURNING id", [A]),
    );
    const id = acc[0]!.id;
    await db.withUser(A, (tx) =>
      tx.query(
        "INSERT INTO transactions(user_id,account_id,type,amount_minor,txn_date) VALUES ($1,$2,'expense',500,'2026-01-01')",
        [A, id],
      ),
    );
    expect(await db.withUser(B, (tx) => tx.query("SELECT * FROM accounts"))).toHaveLength(0);
    expect(await db.withUser(B, (tx) => tx.query("SELECT * FROM transactions"))).toHaveLength(0);
    expect(await db.withUser(B, (tx) => tx.query("UPDATE transactions SET amount_minor=1 RETURNING id"))).toHaveLength(0);
    expect(await db.withUser(B, (tx) => tx.query("DELETE FROM accounts RETURNING id"))).toHaveLength(0);
    expect(await db.withUser(A, (tx) => tx.query("SELECT * FROM transactions"))).toHaveLength(1);
  });

  it("user B cannot insert a row owned by A or reference A's account", async () => {
    const aAcc = (await db.withUser(A, (tx) => tx.query<{ id: string }>("SELECT id FROM accounts")))[0]!.id;
    await expect(
      db.withUser(B, (tx) => tx.query("INSERT INTO accounts(user_id,name) VALUES ($1,'x')", [A])),
    ).rejects.toThrow();
    await expect(
      db.withUser(B, (tx) =>
        tx.query("INSERT INTO transactions(user_id,account_id,type,amount_minor,txn_date) VALUES ($1,$2,'expense',1,'2026-01-01')", [B, aAcc]),
      ),
    ).rejects.toThrow();
  });

  it("app_user cannot read credentials or sessions", async () => {
    await expect(db.withUser(A, (tx) => tx.query("SELECT * FROM users"))).rejects.toThrow();
    await expect(db.withUser(A, (tx) => tx.query("SELECT * FROM sessions"))).rejects.toThrow();
  });

  it("constraints: non-positive amounts and bad transfers are rejected", async () => {
    const id = (await db.withUser(A, (tx) => tx.query<{ id: string }>("SELECT id FROM accounts")))[0]!.id;
    await expect(
      db.withUser(A, (tx) =>
        tx.query("INSERT INTO transactions(user_id,account_id,type,amount_minor,txn_date) VALUES ($1,$2,'expense',0,'2026-01-01')", [A, id]),
      ),
    ).rejects.toThrow();
    await expect(
      db.withUser(A, (tx) =>
        tx.query("INSERT INTO transactions(user_id,account_id,type,amount_minor,txn_date) VALUES ($1,$2,'transfer',5,'2026-01-01')", [A, id]),
      ),
    ).rejects.toThrow();
  });

  it("duplicate provider ids cannot be inserted twice", async () => {
    const id = (await db.withUser(A, (tx) => tx.query<{ id: string }>("SELECT id FROM accounts")))[0]!.id;
    const ins = () =>
      db.withUser(A, (tx) =>
        tx.query("INSERT INTO transactions(user_id,account_id,type,amount_minor,txn_date,external_id) VALUES ($1,$2,'expense',5,'2026-01-01','ext1')", [A, id]),
      );
    await ins();
    await expect(ins()).rejects.toThrow();
  });
});
