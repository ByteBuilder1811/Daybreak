# Payment Reliability Lab

A simulated payment backend inside Daybreak (`/lab`). **Synthetic data only:** no money, bank or payment provider. Lab tables are separate from the personal-finance tables.

## The problem
Payment notifications are delivered **at least once** and **in no particular order**. The goal is an *effectively-once* effect on money: however often and in whatever order events arrive, each payment is counted once.

## Flow
1. `POST /api/lab/payments` with an `Idempotency-Key` creates a payment. Same key and body returns the original response; same key, different body returns 422.
2. The provider (simulated) calls `POST /api/lab/webhooks`, signed with HMAC-SHA256 over `timestamp.body` (5-minute window).
3. The event is **stored first** (unique per provider event id) and acknowledged with 202.
4. A worker claims it with `FOR UPDATE SKIP LOCKED`, locks the payment row (`FOR NO KEY UPDATE`), applies the state machine and writes ledger, status and log **in one transaction**.
5. A failure rolls everything back and retries with exponential backoff; after 5 tries the event is dead-lettered and can be requeued.
6. Reconciliation compares our records with the provider's and repairs missing events through the same pipeline.

## Rules (`domain/payments/machine.ts`)
| Situation | Result |
|---|---|
| Duplicate delivery | Stored once, delivery counted |
| `pending` / `failed` after success | Ignored as stale |
| Success from an older attempt | Captured (money moved) |
| Success from a second attempt | Ignored and flagged as a possible double charge |
| Refund before success | Waits (up to 24 h) without using retry budget; woken when the capture commits |
| Refund above the captured amount | Dead-lettered |
| Same refund id again | Ignored; with a different amount, rejected |
| Retry while the provider reports a charge | Refused (409) |

## What the database guarantees on its own
Unique `(user, provider_event_id)`; at most one capture row per payment; one row per refund id; `0 ≤ refunded ≤ amount`; the app role cannot update or delete ledger or log rows (only removing a whole payment, as "Reset lab" does, cascades); row-level security per user.

## Testing
```bash
npm test                  # state machine (including exhaustive sequences), scenarios, API, signatures, reconciliation
npm run test:concurrency  # real PostgreSQL, parallel connections, non-superuser role
npm run test:e2e          # dashboard and HTTP guards
```
The concurrency suite matters because the embedded development database runs one transaction at a time. As a check that the tests can fail, removing the payment row lock makes four of them fail (ten ₹300 refunds "succeed" against ₹1,000, three concurrent retries all win, and refunds are lost under load).

## Limits
- The worker runs inside the web process; there is no external queue or broker.
- "Crash" tests throw inside the transaction; they do not kill the process. A hard kill rolls back safely but does not count as a try, so an event that kills the process would be retried indefinitely.
- The provider is a table in the same database, and reconciliation is on demand, not scheduled.
- Single currency; no settlement, fees or chargebacks.
