# Daybreak — know what you can safely spend today

A mobile-first personal finance app (installable PWA). It answers one question — *how much can I safely spend today?* — from your real balance, upcoming bills, income and savings goals, and it can record payments automatically from your bank's SMS alerts. India-first (INR, `Asia/Kolkata`), with currency and timezone configurable.

<p align="center"><img src="docs/screenshots/dashboard-desktop.png" width="860" alt="Today screen on desktop, light theme" /></p>
<p align="center">
  <img src="docs/screenshots/dashboard.png" width="250" alt="Today screen on a phone: safe to spend, and the month strip" />
  <img src="docs/screenshots/transactions.png" width="250" alt="Transactions grouped by day" />
  <img src="docs/screenshots/bills.png" width="250" alt="Bills due this period" />
</p>
<p align="center">
  <img src="docs/screenshots/review-popup.png" width="250" alt="Asking what a captured payment was for" />
  <img src="docs/screenshots/insights.png" width="250" alt="Spending insights" />
  <img src="docs/screenshots/reliability-lab.png" width="250" alt="Payment reliability lab results" />
</p>

## Features
- **Safe-to-spend today** — one prominent number with a transparent "how we got there" breakdown: available funds + confirmed income − unpaid bills − savings still to set aside, divided across the remaining days. Shortfalls are shown explicitly, and a missing balance is "setup needed", never ₹0.
- **Correct money handling** — integer-paise arithmetic; pending, posted, refunded and transferred money is never double-counted; bills are only "paid" when a payment is recorded; uncertain income is never treated as guaranteed.
- **One smart box** — type `250 swiggy` to record it (category and account are worked out from your habits), or just `3000` to see whether today can take it. No AI involved.
- **Search and add anywhere** — ⌘K / Ctrl+K finds pages and transactions and accepts the same one-line entry.
- **Undo** — adding, deleting, paying and skipping can all be taken back from the confirmation.
- **Month strip** — every day of the budget period in one view: what you spent, today, and the bills and income still to come. Drag, tap or use the arrow keys to read a day.
- **Dark and light themes** — dark by default, light for daylight, or match the phone.
- **Bills, income and savings goals** — recurring schedules (month-end safe), overdue tracking, planned versus actually-moved savings.
- **Budgets and insights** — category and overall budgets with warnings, spending by category, weekly trends, income versus spending.
- **CSV import** — column mapping, row-level errors, duplicate detection that keeps legitimate identical rows, and a preview before anything is saved.
- **Auto-capture from bank SMS** — forward bank alerts to a private, token-secured endpoint; completed debits and credits become transactions (OTPs, failures and reminders are ignored), de-duplicated by bank reference and categorised by rules.
- **Review inbox + notifications** — each captured payment asks "what was this for?" via an in-app popup (right away or once a day) and a Web Push notification that works when the app is closed.
- **Payment reliability lab** — a simulated payment API and webhook backend that survives duplicate, out-of-order, concurrent and failing events: idempotency keys, signed webhooks, row locking, retries with dead-letter queue, append-only ledger and reconciliation, verified against real PostgreSQL. See [docs/PAYMENT_LAB.md](docs/PAYMENT_LAB.md).
- **Installable PWA** — add to your home screen on iOS or Android; only a static offline page is cached, never financial data.
- **Private by design** — per-user PostgreSQL row-level security, hashed sessions and tokens, CSP and security headers, data export and account deletion.

## Stack
Next.js (App Router) · React · TypeScript (strict) · Tailwind CSS 4 · PostgreSQL (`pg`, or embedded PGlite for local/dev) · Zod · Recharts · Vitest · Playwright.

> **Deviation from the preferred stack:** authentication is implemented in-app (scrypt password hashes, hashed session tokens in the DB, httpOnly cookies) instead of Supabase Auth, because no Supabase project/credentials were available to build and verify against. Row-level security is real Postgres RLS and works unchanged on Supabase Postgres. See "Moving to Supabase Auth".

## Run locally
```bash
npm install
npm run dev            # http://localhost:3000 — data persists in ./.data/pglite
```
No env vars are needed locally. To use a real Postgres, copy `.env.example` to `.env.local` and set `DATABASE_URL`.

## Environment variables
| Var | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string. Unset → embedded PGlite in `PGLITE_DIR` (dev/demo only, single process). |
| `PGLITE_DIR` | Embedded DB directory (default `.data/pglite`; `memory` for tests). |
| `COOKIE_SECURE` | `true` in production behind HTTPS. |
| `LAB_WEBHOOK_SECRET` | Signs simulated payment webhooks. Required in production with `DATABASE_URL`; generated into `.data/` otherwise. |
| `LAB_WORKER` | `off` disables the in-process payment-lab worker. |
| `PG_POOL_MAX` | Postgres pool size (default 10). |

## Migrations
`db/migrations/*.sql` are applied automatically at server boot (tracked in `schema_migrations`, guarded by an advisory lock). Statements are separated by a line containing only `--;;`. Add new files as `002_*.sql`; never edit applied ones. Rollback strategy: forward-only migrations; take a database backup/snapshot before deploying a migration and restore it to roll back.
The connecting role must be able to `SET ROLE app_user` (the migration creates this non-login role; RLS applies to it).

## Tests
```bash
npm test               # Vitest: engine, CSV/money, form schemas, RLS + workflow integration (in-memory Postgres)
npm run test:e2e       # Playwright: builds and starts the app on :3100 with an in-memory DB
npm run build          # production build
```

## Architecture
- `domain/finance/` — **pure** engine (no I/O/clock): money (integer paise), dates/recurrence, safe-to-spend, projections, reporting, CSV analysis. Authoritative spec: [`docs/FINANCIAL_SPEC.md`](docs/FINANCIAL_SPEC.md).
- `server/` — `db.ts` (drivers, migrations, `withUser` = RLS-scoped transaction), `auth.ts`, `data.ts` (DB → engine input), `mutations.ts`, `actions.ts` (server actions, zod-validated), `dashboard.ts`.
- `app/` routes, `components/` + `features/` UI.
- Every page and the dashboard use the same engine output; analytics use `summarize()` (transfers/adjustments excluded, refunds reduce category spend, pending income ignored).

### Key invariants
- Money is `bigint` minor units; amounts `> 0`; direction comes from `type`.
- Missing balance is `NULL` → dashboard shows *setup needed*, never ₹0.
- Shortfalls are reported explicitly (never clamped to "healthy").
- Bill/income occurrences are unique per `(schedule, nominal_date)`; settling is idempotent and creates exactly one linked transaction.
- Pending expense counts once; a posted replacement supersedes the pending row.
- Provider IDs are unique per account; CSV rows without IDs use an occurrence-indexed fingerprint so identical legitimate rows are kept and re-imports are flagged.
- Cross-user links are impossible: composite `(id, user_id)` foreign keys + RLS (`FORCE`) on all tenant tables; `app_user` has no access to `users`/`sessions`.

### CSV import policy
Partial: invalid rows are reported per line; valid rows (plus rows the user explicitly approves as possible duplicates) are committed in one DB transaction. Server re-analyses the file on commit.

## Security notes
CSP and standard headers (`next.config.ts`), httpOnly/SameSite=Lax session cookie, login/sign-up rate limiting (in-memory — use a shared store when running multiple instances), CSV-injection-safe export, no transaction data in logs, Next server-action origin checks. Not yet done: email verification, password reset, MFA, durable rate-limit store.

**Backup/recovery:** use your Postgres provider's PITR/snapshots; test restores. **Incident response:** rotate `DATABASE_URL` credentials, `DELETE FROM sessions` to force sign-out, review `audit_events`.

**Regulatory:** this is a budgeting estimate, not financial advice. Before a public launch that holds financial data, obtain legal review (India: DPDP Act 2023 consent/notice/retention/deletion obligations; RBI rules if connecting to bank data). Account Aggregator access requires being (or partnering with) a regulated entity (FIU) and onboarding with an AA — it is **not** assumed available; the Settings page says so and nothing simulates a connection.

## Deployment
Any Node host (`npm run build && npm start`) with a managed Postgres and `DATABASE_URL`, `COOKIE_SECURE=true`. Do not use PGlite in production.

## Moving to Supabase Auth
Replace `server/auth.ts` (`getUser`, `signIn/signUp`, session cookie handling) with Supabase SSR helpers, keep `users.id` equal to `auth.users.id`, and keep `withUser(userId)` — RLS policies key off `app.user_id` which is set per transaction, so they need no change (or switch the policies to `auth.uid()`).

## Optional AI
Not implemented; `profiles.ai_enabled` is reserved. Any future AI must be server-side, consent-gated, never the source of totals, and never receive raw statements.

## Review status and known limitations
An independent review of the engine and security layer found 12 issues; items 1–10 were confirmed in code and fixed with regression tests (schedule-edit double counting, re-settling reversed payments, safe account deletion, future-dated settlement, concurrent import locking, login rate limiting, secure-cookie default + HSTS, CSV size limits, `returnTo` hardening, engine edge cases). Still open:
- **Money input assumes INR precision** in forms (profile currency is display-only for entry); non-2-decimal currencies need per-currency parsing in `lib/schemas.ts`.
- **Bills with no amount count as ₹0** (disclosed as an assumption on the dashboard) and **cancelling a bill drops its overdue unpaid occurrences** from the commitment total.
- Rate limiting is per-process memory; no email verification, password reset or MFA; no durable audit UI.
- Account Aggregator / bank sync and AI explanations are **not implemented** (no credentials/approval); nothing simulates them.
- Only Chromium is covered by E2E; the Supabase Auth path is untested.
