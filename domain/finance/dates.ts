/** Pure civil-calendar helpers. LocalDate = "YYYY-MM-DD" in the user's timezone. Never uses local-tz Date parsing. */
export type LocalDate = string;

export function isLeap(y: number): boolean {
  return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
}
export function lastDayOfMonth(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
}
export const clampDay = (y: number, m: number, d: number) => Math.min(d, lastDayOfMonth(y, m));

export function parts(d: LocalDate): { y: number; m: number; d: number } {
  const mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!mt) throw new Error(`bad LocalDate: ${d}`);
  const y = +mt[1]!, m = +mt[2]!, day = +mt[3]!;
  if (m < 1 || m > 12 || day < 1 || day > lastDayOfMonth(y, m)) throw new Error(`bad LocalDate: ${d}`);
  return { y, m, d: day };
}
export function isValidDate(y: number, m: number, d: number): boolean {
  return m >= 1 && m <= 12 && d >= 1 && d <= lastDayOfMonth(y, m) && y >= 1900 && y <= 2200;
}
export const fmt = (y: number, m: number, d: number): LocalDate =>
  `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Days since 1970-01-01 (Howard Hinnant's civil algorithm). */
export function dayNumber(date: LocalDate): number {
  const { y: y0, m, d } = parts(date);
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
export function fromDayNumber(z0: number): LocalDate {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return fmt(y, m, d);
}
export const addDays = (d: LocalDate, n: number): LocalDate => fromDayNumber(dayNumber(d) + n);
export const daysInclusive = (a: LocalDate, b: LocalDate): number => dayNumber(b) - dayNumber(a) + 1;
export const compare = (a: LocalDate, b: LocalDate) => (a < b ? -1 : a > b ? 1 : 0); // ISO strings sort lexicographically
export const inRange = (d: LocalDate, from: LocalDate, to: LocalDate) => d >= from && d <= to;

/** Calendar date of an instant in an IANA timezone. */
export function toLocalDate(now: Date | string, timeZone: string): LocalDate {
  const dt = typeof now === "string" ? new Date(now) : now;
  const p = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(dt);
  return p; // en-CA yields YYYY-MM-DD
}

function addMonths(y: number, m: number, k: number): { y: number; m: number } {
  const idx = y * 12 + (m - 1) + k;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}

export interface BudgetPeriod { start: LocalDate; end: LocalDate } // both inclusive

export function budgetPeriod(today: LocalDate, startDay: number): BudgetPeriod {
  const t = parts(today);
  const s = clampDay(t.y, t.m, startDay);
  let sy = t.y, sm = t.m;
  if (t.d < s) ({ y: sy, m: sm } = addMonths(t.y, t.m, -1));
  const start = fmt(sy, sm, clampDay(sy, sm, startDay));
  const nx = addMonths(sy, sm, 1);
  const nextStart = fmt(nx.y, nx.m, clampDay(nx.y, nx.m, startDay));
  return { start, end: addDays(nextStart, -1) };
}

export const remainingDays = (today: LocalDate, periodEnd: LocalDate) => Math.max(1, daysInclusive(today, periodEnd));

// ---------- recurrence ----------
export type Freq = "once" | "weekly" | "biweekly" | "monthly" | "yearly";
export interface Recurrence { freq: Freq; anchor: LocalDate; until?: LocalDate | null }

/** Occurrence dates within [from, to], computed from the anchor each time (no drift). */
export function generateOccurrences(rec: Recurrence, from: LocalDate, to: LocalDate): LocalDate[] {
  const out: LocalDate[] = [];
  const a = parts(rec.anchor);
  const limit = rec.until && rec.until < to ? rec.until : to;
  const push = (d: LocalDate) => { if (d >= from && d <= limit && d >= rec.anchor) out.push(d); };
  if (rec.freq === "once") { push(rec.anchor); return out; }
  const MAX = 5000;
  for (let k = 0; k < MAX; k++) {
    let d: LocalDate;
    if (rec.freq === "weekly") d = addDays(rec.anchor, 7 * k);
    else if (rec.freq === "biweekly") d = addDays(rec.anchor, 14 * k);
    else if (rec.freq === "monthly") { const { y, m } = addMonths(a.y, a.m, k); d = fmt(y, m, clampDay(y, m, a.d)); }
    else { const y = a.y + k; d = fmt(y, a.m, clampDay(y, a.m, a.d)); }
    if (d > limit) break;
    push(d);
  }
  return out;
}

export const occurrenceKey = (kind: "bill" | "income", seriesId: string, nominal: LocalDate) => `${kind}:${seriesId}:${nominal}`;
