/**
 * Plain calendar dates as `YYYY-MM-DD` strings.
 *
 * A plain date has no time and no zone. The only place a zone matters is
 * `isoDate(jsDate)`, which reads the calendar date of an instant in the app
 * zone, America/Chicago (DIRECTIVES §3a), regardless of the machine's zone
 * (the Workers runtime is UTC). All arithmetic runs on UTC midnights
 * internally, so DST transitions can never shift a result by a day.
 * Weeks run Sunday to Saturday and are identified by their Sunday.
 */

/** The zone every "today" and week boundary is read in. */
export const APP_TIME_ZONE = "America/Chicago";

const CHICAGO_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export type IsoDate = string;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** True when `s` is a real calendar date in `YYYY-MM-DD` form. */
export function isIsoDate(s: string): boolean {
  const m = ISO_DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function toUtcMs(date: IsoDate): number {
  const m = ISO_DATE_RE.exec(date);
  if (!m || !isIsoDate(date)) {
    throw new RangeError(`Invalid date: ${JSON.stringify(date)} (expected YYYY-MM-DD)`);
  }
  const utc = new Date(0);
  utc.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return utc.getTime();
}

function fromUtcMs(ms: number): IsoDate {
  const d = new Date(ms);
  return format(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function format(y: number, m: number, d: number): IsoDate {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The America/Chicago calendar date of an instant (default: now). */
export function isoDate(date: Date = new Date()): IsoDate {
  if (Number.isNaN(date.getTime())) throw new RangeError("Invalid Date");
  const part = (type: string) =>
    Number(CHICAGO_PARTS.formatToParts(date).find((p) => p.type === type)?.value);
  return format(part("year"), part("month"), part("day"));
}

/**
 * The calendar date of a JS Date as the machine's local zone reads it. Only for
 * Dates built from local-zone fields (e.g. chrono-node output); use `isoDate`
 * for real instants.
 */
export function localIsoDate(date: Date): IsoDate {
  if (Number.isNaN(date.getTime())) throw new RangeError("Invalid Date");
  return format(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** `date` plus `n` days (n may be negative). */
export function addDays(date: IsoDate, n: number): IsoDate {
  return fromUtcMs(toUtcMs(date) + n * MS_PER_DAY);
}

/** `date` plus `n` weeks (n may be negative). */
export function addWeeks(date: IsoDate, n: number): IsoDate {
  return addDays(date, n * 7);
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function weekday(date: IsoDate): number {
  const dow = new Date(toUtcMs(date)).getUTCDay(); // 0 = Sunday
  return dow === 0 ? 7 : dow;
}

/** The Sunday of the Sunday–Saturday week containing `date`. */
export function sundayOf(date: IsoDate): IsoDate {
  return addDays(date, -(weekday(date) % 7));
}

/** The Saturday that ends the week starting `sunday`. */
export function weekEnd(sunday: IsoDate): IsoDate {
  return addDays(sunday, 6);
}

/** The 7 dates Sunday…Saturday of the week starting `sunday`. Throws if `sunday` isn't a Sunday. */
export function weekDays(sunday: IsoDate): IsoDate[] {
  if (weekday(sunday) !== 7) {
    throw new RangeError(`Not a Sunday: ${sunday}`);
  }
  return Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / MS_PER_DAY);
}

/** Lexical compare works for valid `YYYY-MM-DD`; validated here for safety. */
export function compareDates(a: IsoDate, b: IsoDate): number {
  return Math.sign(toUtcMs(a) - toUtcMs(b));
}

/**
 * A target date is overdue when it's strictly before `today`.
 * Due today is not overdue; no target date is never overdue.
 */
export function isOverdue(target: IsoDate | null | undefined, today: IsoDate): boolean {
  if (target == null) return false;
  return compareDates(target, today) < 0;
}
