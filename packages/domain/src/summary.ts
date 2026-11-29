/**
 * Data for the Summary page (DIRECTIVES §3a): the annual and current-quarter
 * sections, each a signal plus bars by sub-period. Pure; the page only renders.
 */
import { compareDates, type IsoDate } from "./dates";
import {
  isOffFocus,
  periodSignal,
  quarterOf,
  weeklySignal,
  yearOf,
  type Period,
  type PeriodSignal,
} from "./signal";
import type { Item, Week, WeekSnapshot } from "./types";

export type Bar = {
  key: string;
  label: string;
  /** 0–100, or null when no week in it has a signal (or it hasn't started). */
  pct: number | null;
  offFocus: boolean;
  /** Not started yet (after today). */
  future: boolean;
};

export type SummarySection = { period: string; signal: PeriodSignal; bars: Bar[] };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (d: IsoDate) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

/** Year-to-date signal with one bar per quarter. */
export function annualSection(
  weeks: readonly Week[],
  snapshots: readonly WeekSnapshot[],
  items: readonly Item[],
  today: IsoDate,
): SummarySection {
  const year = yearOf(today);
  const bars: Bar[] = [1, 2, 3, 4].map((q) => {
    const start = `${year.label}-${String((q - 1) * 3 + 1).padStart(2, "0")}-01`;
    const period: Period = quarterOf(start);
    const future = compareDates(period.start, today) > 0;
    const s = periodSignal(weeks, snapshots, items, period, today);
    return { key: `${year.label}-Q${q}`, label: `Q${q}`, pct: future ? null : s.pct, offFocus: !future && s.offFocus, future };
  });
  return { period: year.label, signal: periodSignal(weeks, snapshots, items, year, today), bars };
}

/** Quarter-to-date signal with one bar per week (by its Sunday) that has started this quarter. */
export function quarterSection(
  weeks: readonly Week[],
  snapshots: readonly WeekSnapshot[],
  items: readonly Item[],
  today: IsoDate,
): SummarySection {
  const quarter = quarterOf(today);
  const snap = new Map(snapshots.map((s) => [s.week_id, s.signal_pct]));
  const bars: Bar[] = weeks
    .filter((w) => compareDates(w.start_date, quarter.start) >= 0 && compareDates(w.start_date, quarter.end) <= 0)
    .filter((w) => compareDates(w.start_date, today) <= 0)
    .sort((a, b) => compareDates(a.start_date, b.start_date))
    .map((w) => {
      const pct = snap.has(w.id) ? snap.get(w.id)! : weeklySignal(items, w.id).pct;
      return { key: w.id, label: short(w.start_date), pct, offFocus: isOffFocus(pct), future: false };
    });
  return { period: quarter.label, signal: periodSignal(weeks, snapshots, items, quarter, today), bars };
}
