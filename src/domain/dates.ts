/**
 * Plain calendar dates as `YYYY-MM-DD` strings.
 *
 * A plain date has no time and no zone. The only place the local zone matters
 * is `isoDate(jsDate)`, which reads the calendar date of a JS `Date` as seen in
 * the local zone. All arithmetic runs on UTC midnights internally, so DST
 * transitions (23h / 25h days) can never shift a result by a day.
 */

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

/** The local-zone calendar date of a JS Date (default: now). */
export function isoDate(date: Date = new Date()): IsoDate {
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

/** The Monday of the Monday–Sunday week containing `date`. Sunday maps back 6 days. */
export function mondayOf(date: IsoDate): IsoDate {
  return addDays(date, 1 - weekday(date));
}

/** The 7 dates Monday…Sunday of the week starting `monday`. Throws if `monday` isn't a Monday. */
export function weekDays(monday: IsoDate): IsoDate[] {
  if (weekday(monday) !== 1) {
    throw new RangeError(`Not a Monday: ${monday}`);
  }
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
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
