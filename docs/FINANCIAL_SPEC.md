# Financial Engine Spec (authoritative)

Scope: pure TypeScript engine (no I/O, no `Date.now()` inside; `today`/`now` are inputs). Where this doc says MUST, tests enforce it.
Defaults: currency INR, timezone `Asia/Kolkata`, locale en-IN.

## 0. Primitives

- **Money** = integer paise (`number`, safe-integer checked; throw on non-integer). ₹1 = 100. Never use floats for money; parse decimal strings by string splitting.
- **LocalDate** = string `YYYY-MM-DD`, a calendar date in the user's timezone. All business dates (transaction date, due date, period bounds, as-of date) are LocalDate.
- **Timestamp** = ISO-8601 UTC string (`createdAt`, `updatedAt`, `importedAt`). Never used in balance math.
- `today = toLocalDate(now, tz)` (IST = UTC+05:30, no DST). Date math on LocalDates uses a pure civil-day algorithm (days-from-epoch), never `new Date('YYYY-MM-DD')` in local tz.
- `daysInclusive(a, b) = dayNumber(b) - dayNumber(a) + 1`.
- `clampDay(y, m, d) = min(d, lastDayOfMonth(y, m))`; leap year: divisible by 4 and (not by 100 or by 400).
- Floor division on money: `floorDiv(a, b) = Math.floor(a / b)` only for `a >= 0` (negative results never divided, see §3).

## 1. Data model semantics

### Accounts
`{ id, name, kind: 'bank'|'cash'|'wallet'|'card'|'savings', openingBalance: Money|null, openingAsOf: LocalDate|null, includeInSpendable: boolean, archived: boolean }`
- `openingBalance` = balance at the **start** of `openingAsOf` (before any transaction dated that day). Transactions dated `>= openingAsOf` adjust it; earlier ones are history only (shown, used in reports, never in balance).
- Card accounts: opening balance is negative when money is owed. Same rules.
- **Spendable set** `SP` = accounts with `includeInSpendable && !archived` AND not the `accountId` of any goal with `trackedSeparately = true`.

### Transactions
`{ id, accountId, type, amount: Money, date: LocalDate, status, categoryId?, toAccountId?, replacesPendingId?, billOccurrenceKey?, incomeOccurrenceKey?, goalId?, originalTransactionId?, providerTxnId?, importFingerprint?, source: 'manual'|'import' }`

| type | amount | effect `delta(tx, acct)` |
|---|---|---|
| expense | > 0 | `-amount` on `accountId` |
| income | > 0 | `+amount` on `accountId` |
| refund | > 0 | `+amount` on `accountId`; reduces spending in its category; never income |
| transfer | > 0 | `-amount` on `accountId` (from), `+amount` on `toAccountId` (required, ≠ accountId) |
| adjustment | ≠ 0, signed | `+amount` on `accountId`; not spending, not income |

- One transfer = one row (no linked pairs). Money to/from an untracked external account is `expense`/`income` (category "Transfers"), not `transfer`.
- Refund category: `categoryId` if set, else category of `originalTransactionId`.
- Status: `pending | posted | reversed`. `reversed` (covers cancelled) is ignored everywhere except history.
- **Superseded**: tx P is superseded iff some non-reversed tx Q has `Q.replacesPendingId = P.id`. Superseded txs are ignored everywhere (regardless of P's own status). Preferred flow is updating the pending row in place to `posted`; `replacesPendingId` covers imports that create a new posted row.
- **Active tx** = `status != 'reversed'` and not superseded.

### Bills
`{ id, name, amount: Money>0, accountId?, categoryId, recurrence, status: 'active'|'paid'|'cancelled', createdOn: LocalDate, cancelledOn?: LocalDate }`
- Occurrences generated per §5 with `dueDate`, key `bill:<billId>:<nominalDate>`. Never generated with nominal date `< createdOn`, nor `>= cancelledOn` for cancelled bills. `status='paid'` only applies to one-time bills (set automatically when its occurrence is paid).
- Occurrence record `{ key, billId, dueDate, amountOverride?, state: 'unpaid'|'paid'|'skipped' }`; amount = `amountOverride ?? bill.amount`.
- **Effective state**: `paid` if an active tx has `billOccurrenceKey = key` (any status pending/posted, any date) or state was set `paid` manually; else `skipped` if set; else `unpaid`. If the linked tx becomes reversed and state wasn't manually set, it reverts to `unpaid`. No partial payments: linking marks fully paid.

### Income sources
`{ id, name, amount: Money>0, recurrence, certainty: 'confirmed'|'expected', accountId }`; occurrence key `income:<sourceId>:<nominalDate>`.
- **Received** iff an active tx with `status='posted'`, `date <= today`, `incomeOccurrenceKey = key` exists.
- `expected` income is never in safe-to-spend; only in `projectedEndWithExpected`.

### Savings goals
`{ id, name, accountId, trackedSeparately: boolean, plannedPerPeriod: Money>=0, targetAmount?, targetDate? }`
- **Planned** contribution = `plannedPerPeriod` (per budget period). **Actual** contribution = an active `transfer` with `goalId = goal.id`, into `goal.accountId`.
- `trackedSeparately=true` ⇒ goal account ∉ SP, so the transfer reduces spendable funds. `false` ⇒ money stays spendable (earmark only).
- `effectiveContributed(goal, period)` = Σ amount of active transfers with `goalId=goal.id`, `date ∈ [periodStart, periodEnd]` (including future-dated), whose `accountId ∈ SP` and `toAccountId ∉ SP` (i.e., money really left spendable funds). For untracked goals this is always 0.
- `reserve(goal) = max(0, plannedPerPeriod - effectiveContributed)`.

### Budget period
Config `{ startDay: 1..31, timezone }` (default `startDay=1`). Period containing `today`:
```
s = clampDay(today.y, today.m, startDay)
if today.d >= s: start = (today.y, today.m, s)
else:            start = (prevMonth.y, prevMonth.m, clampDay(prevMonth, startDay))
nextStart = (start.month + 1, clampDay(that month, startDay))
end = nextStart - 1 day            // end is inclusive
```
Period is always derived from `today`; the engine never accepts a caller-supplied period for safe-to-spend.

## 2. Balances

```
accountBalance(a, today) = a.openingBalance
   + Σ delta(tx,a) for active tx, status='posted',  date ∈ [a.openingAsOf, today]
   + Σ delta(tx,a) for active tx, status='pending', date >= a.openingAsOf, delta < 0   // all pending outflows, any date
availableNow = Σ accountBalance(a) for a ∈ SP
```
- Pending inflows are never counted (until posted). Pending outflows count once: a pending row is either pending (counted here) or posted (counted as posted) or superseded (ignored).
- Transfers between two SP accounts cancel naturally (−x on one, +x on the other). Per-account `openingAsOf` is respected per side.
- Posted transactions with `date > today` are excluded from `availableNow` (they enter §3/§4 as future flows).
- Category spending for a period = Σ expense − Σ refund (active, posted or pending, date in period) per category. Transfers/adjustments/income excluded.

## 3. Safe-to-spend

Inputs: accounts, transactions, bills+occurrences, income sources+occurrences, goals, period config, `today`.

**needs_setup** (return `{status:'needs_setup', reasons[]}` with all money fields `null`, never 0) if: SP is empty, or any account in SP has `openingBalance` or `openingAsOf` null, or `openingAsOf > today`.

```
P = [periodStart, periodEnd] containing today
remainingDays   = max(1, daysInclusive(today, periodEnd))       // last day = 1; never 0
confirmedIncome = Σ amount of occurrences of confirmed sources, not received, with
                  (dueDate ∈ [today, periodEnd]) OR (a non-reversed linked tx exists, not yet received, dueDate <= periodEnd)
unpaidBills     = Σ amount of bill occurrences with effective state 'unpaid' and dueDate <= periodEnd
                  (includes overdue ones from earlier dates, back to bill.createdOn)
futureOutflows  = Σ |SP-net effect| of active POSTED tx with date ∈ (today, periodEnd] whose net effect on SP < 0
futureInflows   = Σ SP-net effect of active POSTED tx with date ∈ (today, periodEnd], net effect on SP > 0,
                  excluding tx that have incomeOccurrenceKey (counted via confirmedIncome instead)
savingsReserve  = Σ reserve(goal) over all goals
S = availableNow + confirmedIncome + futureInflows - unpaidBills - futureOutflows - savingsReserve
```
"SP-net effect" of a tx = Σ delta(tx,a) for a ∈ SP (transfer within SP = 0 → ignored). Bill-linked future-dated tx are in `futureOutflows` while their occurrence is `paid` → counted once. Pending tx are never in future flows (already in `availableNow`).

**Today's spending & start-of-day allowance** (no double counting):
```
netSpentToday = Σ amount of active expense (posted or pending) with date = today, accountId ∈ SP,
                  billOccurrenceKey empty
              - Σ amount of active refund (posted) with date = today, accountId ∈ SP
S_start = S + netSpentToday                  // S as it was before today's discretionary spending
if S < 0:  status='shortfall', shortfall = -S, dailyAllowance = 0, todayRemaining = 0, remainder = 0
else:      status='ok', shortfall = 0
           dailyAllowance = floorDiv(S_start, remainingDays * 100) * 100   // whole rupees
           remainder      = S_start - dailyAllowance * remainingDays
           todayRemaining = max(0, dailyAllowance - netSpentToday)
allowanceFromTomorrow = remainingDays > 1 && S >= 0 ? floorDiv(S, (remainingDays-1)*100)*100 : null
```
Note `S >= 0` implies `S_start >= 0` unless netSpentToday < 0 (refund-heavy day), which only raises S_start. Shortfall is never clamped silently: output always carries `S`, `shortfall`, and every component above.

Output: `{ status, periodStart, periodEnd, remainingDays, availableNow, confirmedIncome, futureInflows, unpaidBills, futureOutflows, savingsReserve, safeToSpend: S, shortfall, dailyAllowance, remainder, netSpentToday, todayRemaining, allowanceFromTomorrow, expectedIncome }` where `expectedIncome` = Σ unreceived `expected`-certainty occurrences with dueDate ∈ [today, periodEnd] (informational).

## 4. Projection

```
reserveTracked = Σ reserve(goal) for goals with trackedSeparately = true
projectedEnd             = availableNow + confirmedIncome + futureInflows - unpaidBills - futureOutflows - reserveTracked
projectedEndWithExpected = projectedEnd + expectedIncome
```
Meaning: spendable balance at end of `periodEnd` if no further discretionary spending occurs. Untracked reserves stay in the balance, so `projectedEnd - S = Σ reserve of untracked goals`. needs_setup ⇒ null.

## 5. Recurrence

`recurrence = { freq: 'once'|'weekly'|'biweekly'|'monthly'|'yearly', anchor: LocalDate, until?: LocalDate (inclusive) }`
Occurrence k (k = 0,1,2,…), always computed from the anchor (never from the previous occurrence — no drift):
- once: k=0 only → anchor.
- weekly: anchor + 7k days. biweekly: anchor + 14k days.
- monthly: `(anchor.y, anchor.m + k)` normalized, day = `clampDay(y, m, anchor.d)` (31st → Feb 28/29, Apr 30, then back to 31).
- yearly: `(anchor.y + k, anchor.m)`, day = `clampDay(...)` (Feb 29 → Feb 28 in non-leap years).
- `generate(rec, from, to)` returns ascending occurrences with `from <= date <= to` and `date <= until`. Deterministic, pure.
- Idempotency key: `<kind>:<seriesId>:<nominalDate>` (kind ∈ `bill|income`), nominalDate = the clamped generated date. Upserting by key MUST be a no-op if it exists. If a user moves an occurrence's due date, store `dueDate` separately; the key keeps the nominal date. Changing a series' recurrence regenerates only occurrences with nominal date >= today that are `unpaid` and have no linked tx.

## 6. Date / timezone rules

- Store business dates as LocalDate strings; timestamps as UTC. Never derive a LocalDate from a UTC timestamp without the user tz.
- `today` at 2026-10-21T19:00:00Z in Asia/Kolkata = 2026-10-22 (00:30 IST).
- Period start day N is clamped per month (§1). All ranges in this spec are inclusive both ends unless written `(a, b]`.

## 7. CSV import

- **Dates** (bank exports, Indian): accept `DD/MM/YYYY`, `DD-MM-YYYY`, `DD.MM.YYYY`, `DD/MM/YY` (→ 20YY), `DD-MMM-YYYY` / `DD MMM YYYY` (Jan..Dec, case-insensitive), `YYYY-MM-DD`. Day-first ALWAYS; never MM/DD. Invalid calendar date (31/02/2026) → row error `INVALID_DATE`.
- **Amounts**: strip `₹`, `INR`, `Rs.`/`Rs`, spaces, commas (Indian grouping `1,00,000.50` OK). `(x)` = negative. Trailing `Dr` = debit, `Cr` = credit. Max 2 decimals else `INVALID_AMOUNT`. Convert by string: `"1234.5"` → 123450.
- **Sign**: mapping chooses either (a) Debit/Credit columns: exactly one non-empty non-zero → debit = outflow (`expense`), credit = inflow (`income`); both or neither → `AMBIGUOUS_AMOUNT`; or (b) single signed Amount column: negative = outflow; mapping flag `invertSign` (for card statements where positive = spend). Zero amount → `ZERO_AMOUNT`. Imported rows are `status='posted'`, `source='import'`; user may retype income→refund after.
- **Dedupe**:
  1. If row has provider id: `pid:<accountId>:<providerTxnId>`. Match with an existing tx (same account, same providerTxnId) ⇒ `duplicate` (auto-skipped, not importable). Same pid twice in the file ⇒ second is `duplicate`.
  2. Else fingerprint base `b = <accountId>|<date>|<signedAmount>|<normDesc>`, `normDesc` = NFKC, lowercase, non-`[a-z0-9]` → space, collapse spaces, trim. `n` = 1-based occurrence index of `b` within the file (in file order). `importFingerprint = sha256(b + '|' + n)` (hex). Identical rows in one file are therefore all kept.
  3. A row is `possible_duplicate` if an existing active tx on the same account has the same `importFingerprint`, OR is `source='manual'` with same date and signed amount. Default action for possible duplicates = skip; user may choose import.
- **Policy: partial.** Parse validates every row; result lists per-row `{line, status: 'valid'|'error'|'duplicate'|'possible_duplicate', errorCode?}` (`line` = 1-based physical line, header = line 1). Valid rows (plus user-approved possible duplicates) are committed together in one DB transaction (all of the selected rows or none on DB failure). Error rows never block valid rows.

## 8. Test cases (hand-computed)

Base fixture unless stated: tz Asia/Kolkata, today = 2026-10-22, startDay = 1 ⇒ period 2026-10-01..2026-10-31, remainingDays = 31−22+1 = 10. Account A (bank, spendable) opening 1,000,000 (₹10,000) as of 2026-10-01. Nothing else. Amounts in paise.

1. **Base**: availableNow 1,000,000; S 1,000,000; daily = floor(1,000,000/1,000)×100 = 100,000; remainder 0; status ok.
2. **Posted expense** 200,000 on 10-10: available 1,000,000−200,000 = 800,000; S 800,000; daily 80,000.
3. **Pending expense** 50,000 on 10-21: available 950,000; S 950,000.
4. **Pending then posted (new row)**: P pending 50,000 (10-21); Q posted 50,000 (10-22) `replacesPendingId=P`, P still `pending`. P superseded ⇒ available 1,000,000−50,000 = 950,000 (NOT 900,000). Q is dated today with no bill link ⇒ netSpentToday 50,000, S_start 1,000,000, daily 100,000, todayRemaining 50,000.
5. **Pending updated in place to posted** (same row, 10-21): available 950,000.
6. **Reversed expense** 50,000: available 1,000,000.
7. **Pending income** 30,000: excluded ⇒ available 1,000,000.
8. **Transfer within SP**: B spendable opening 0 as of 10-01; transfer A→B 300,000 on 10-05. A = 700,000, B = 300,000, available 1,000,000; S 1,000,000.
9. **Goal tracked separately (actual)**: goal G account Gacc (∉ SP), planned 500,000; transfer A→Gacc 300,000 on 10-05 with goalId. available 700,000; effectiveContributed 300,000; reserve 500,000−300,000 = 200,000; S = 700,000−200,000 = 500,000; daily 50,000; projectedEnd = 700,000−200,000 = 500,000.
10. **Goal not tracked separately**: same but Gacc spendable. available 1,000,000; effectiveContributed 0; reserve 500,000; S 500,000; projectedEnd 1,000,000 (untracked reserve stays); projectedEnd − S = 500,000.
11. **Goal over-contributed**: as 9 but transfer 600,000. available 400,000; reserve max(0, 500,000−600,000) = 0; S 400,000.
12. **Refund**: expense Food 40,000 on 10-03, refund Food 15,000 on 10-15. available 1,000,000−40,000+15,000 = 975,000; Food spending 25,000; period income 0.
13. **Unpaid bill** 150,000 due 10-28: S 1,000,000−150,000 = 850,000; daily 85,000.
14. **Paid bill**: same bill, linked posted expense 150,000 on 10-20. available 850,000; occurrence paid ⇒ unpaidBills 0; S 850,000 (same as 13 — counted once).
15. **Bill paid by pending tx**: linked pending 150,000 on 10-21. available 850,000; occurrence paid; S 850,000.
16. **Overdue unpaid bill** 100,000 due 10-15 (createdOn 10-01): S 900,000. Same occurrence `skipped`: S 1,000,000. Bill due 11-02: not counted, S 1,000,000.
17. **Confirmed vs expected income** 400,000 on 10-30: confirmed ⇒ S 1,400,000, daily 140,000. Expected ⇒ S 1,000,000, expectedIncome 400,000, projectedEndWithExpected 1,400,000.
18. **Income received today**: confirmed occurrence 10-22 400,000, linked posted income on 10-22. available 1,400,000; confirmedIncome 0; S 1,400,000; netSpentToday 0.
19. **Future-dated expense** posted 70,000 on 10-25: available 1,000,000; futureOutflows 70,000; S 930,000; daily 93,000; projectedEnd 930,000. Dated 11-03 instead: ignored, S 1,000,000.
20. **Spent today**: expense 30,000 on 10-22. available 970,000; S 970,000; S_start 1,000,000; daily 100,000; todayRemaining 70,000.
21. **Overspent today**: expense 130,000 today. S 870,000; S_start 1,000,000; daily 100,000; todayRemaining max(0, 100,000−130,000) = 0; allowanceFromTomorrow = floor(870,000/900)×100 = 966×100 = 96,600.
22. **Rounding**: opening 1,234,567. S 1,234,567; daily = floor(1,234,567/1,000)×100 = 1,234×100 = 123,400; remainder 1,234,567 − 1,234,000 = 567.
23. **Shortfall from bill**: opening 100,000; unpaid bill 250,000 due 10-28. S = 100,000−250,000 = −150,000 ⇒ status shortfall, shortfall 150,000, daily 0, todayRemaining 0.
24. **Negative balance**: opening 100,000; posted expense 150,000 on 10-05. available −50,000; S −50,000; shortfall 50,000.
25. **Last day**: today 2026-10-31. remainingDays 1; daily 1,000,000; allowanceFromTomorrow null.
26. **Zero remaining days guard**: helper `remainingDays(today=2026-10-31, periodEnd=2026-10-30)` = max(1, 0) = 1. Public API with today 10-31 derives period 10-01..10-31 itself.
27. **Start day 31**: today 2026-02-28 ⇒ clamp(31, Feb 2026)=28, 28≥28 ⇒ period 2026-02-28..2026-03-30 (next start Mar 31 − 1); remainingDays 1+30 = 31. Today 2026-02-27 ⇒ period 2026-01-31..2026-02-27. Today 2026-04-15 ⇒ clamp 30, 15<30 ⇒ period 2026-03-31..2026-04-29; remainingDays 29−15+1 = 15.
28. **Leap Feb, start day 30**: today 2028-02-29 ⇒ clamp 29 ⇒ period 2028-02-29..2028-03-29; remainingDays 1+29 = 30. Today 2028-02-28 ⇒ 28<29 ⇒ period 2028-01-30..2028-02-28; remainingDays 1. Today 2027-02-28 ⇒ clamp 28 ⇒ period 2027-02-28..2027-03-29.
29. **Recurrence**: monthly anchor 2026-01-31 ⇒ 01-31, 02-28, 03-31, 04-30, 05-31. Yearly anchor 2024-02-29 ⇒ 2025-02-28, 2026-02-28, 2027-02-28, 2028-02-29. Biweekly anchor 2026-10-01 ⇒ 10-01, 10-15, 10-29, 11-12. Key `bill:b1:2026-02-28`; generating twice yields the same keys.
30. **Opening as-of**: A opening 1,000,000 as of 10-10; expense 50,000 on 10-05 (ignored), expense 20,000 on 10-10 (counted) ⇒ available 980,000.
31. **needs_setup**: A.openingBalance null ⇒ status needs_setup, safeToSpend null (not 0). Same if A.openingAsOf = 2026-10-25.
32. **Timezone**: now = 2026-10-21T19:00:00Z ⇒ today 2026-10-22; now = 2026-10-21T18:29:59Z ⇒ today 2026-10-21.
33. **CSV debit/credit**: line 2 `05/10/2026,AMAZON PAY,"1,234.50",` ⇒ date 2026-10-05, expense 123,450. Line 3 with both debit 100 and credit 100 ⇒ error AMBIGUOUS_AMOUNT; line 2 still importable. `13/31/2026` ⇒ INVALID_DATE.
34. **CSV identical rows**: two rows `10/10/2026, CHAI, -20.00` (no provider id) ⇒ both valid, n=1 and n=2, two distinct fingerprints, 2 tx (−4,000 total). Re-importing the same file ⇒ both `possible_duplicate`. Provider id rows with existing pid ⇒ `duplicate`, auto-skipped.
