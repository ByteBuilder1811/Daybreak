/** Display formatting for LocalDate strings (YYYY-MM-DD). Always formats the calendar date itself, never shifts zones. */
const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { ...o, timeZone: "UTC" });
export const day = (d: string) => f(d, { day: "numeric", month: "short" });
export const date = (d: string) => f(d, { day: "numeric", month: "short", year: "numeric" });
export const weekday = (d: string) => f(d, { weekday: "long", day: "numeric", month: "long" });
export const shortWeekday = (d: string) => f(d, { weekday: "short", day: "numeric", month: "short" });
const n = (d: string) => Date.parse(d + "T00:00:00Z") / 86400000;
/** "Today", "Tomorrow", "in 3 days", "4 days ago", else a date. */
export function relative(d: string, today: string): string {
  const k = n(d) - n(today);
  if (k === 0) return "Today";
  if (k === 1) return "Tomorrow";
  if (k === -1) return "Yesterday";
  if (k > 1 && k <= 14) return `in ${k} days`;
  if (k < 0 && k >= -14) return `${-k} days ago`;
  return day(d);
}
