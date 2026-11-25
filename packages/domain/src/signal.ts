/**
 * Signal and objective progress (DIRECTIVES §4). Pure functions over items,
 * weeks and snapshots; no I/O.
 *
 * - **Weekly signal %** = done A items / total A items in that week. An A item
 *   is a row of the week whose slot (`code`) is A1–A4. Under 50% is "off focus".
 *   A week with no A items has no signal (null), not 0%.
 * - **Quarter and annual signal** = the average of the weekly signals in the
 *   period: closed weeks from their snapshots, plus the live current week.
 *   A week belongs to the period its start date (Sunday) falls in. Weeks that
 *   haven't started yet (pre-planning) and weeks with no signal are left out.
 * - **Objective progress %** = the average of its key results' current / target,
 *   each capped at 100%.
 * - **Snapshots**: a week is snapshotted only once its end date has passed,
 *   and only once (idempotent). A snapshot must match the signal recomputed
 *   from the week's items; editing a closed week recalculates it and records
 *   `corrected_at`.
 *
 * The top-3 share of a day (`dayTop3Share` in `day.ts`) is a different, legacy
 * measure and is not used here.
 */
import { addDays, compareDates, type IsoDate } from "./dates";
import type { Item, KeyResult, Objective, Week, WeekSnapshot } from "./types";

/** A weekly signal under this percentage is flagged "off focus". */
export const OFF_FOCUS_THRESHOLD = 50;

// ---------- weekly signal ----------

export type Tier = "A" | "B" | "C";
export type TierCounts = { done: number; total: number };
export type WeekCounts = Record<Tier, TierCounts>;

/** A rows hold A1–A4, B rows B1–B14, everything else is C. */
export function tierOf(item: Pick<Item, "code">): Tier {
  if (item.code === null) return "C";
  return item.code.startsWith("A") ? "A" : "B";
}

/** Done and total rows per tier for one week. Every row of the week counts; only `done` rows are done. */
export function weekCounts(items: readonly Item[], weekId: string): WeekCounts {
  const counts: WeekCounts = {
    A: { done: 0, total: 0 },
    B: { done: 0, total: 0 },
    C: { done: 0, total: 0 },
  };
  for (const item of items) {
    if (item.week_id !== weekId) continue;
    const c = counts[tierOf(item)];
    c.total += 1;
    if (item.status === "done") c.done += 1;
  }
  return counts;
}

export type WeeklySignal = {
  done: number;
  total: number;
  /** Percent 0–100, or null when the week has no A items. */
  pct: number | null;
  offFocus: boolean;
};

export function isOffFocus(pct: number | null): boolean {
  return pct !== null && pct < OFF_FOCUS_THRESHOLD;
}

/** Done A items / total A items in the week. */
export function weeklySignal(items: readonly Item[], weekId: string): WeeklySignal {
  const { done, total } = weekCounts(items, weekId).A;
  const pct = total === 0 ? null : (done / total) * 100;
  return { done, total, pct, offFocus: isOffFocus(pct) };
}

// ---------- snapshots ----------

/** A week has ended once its Saturday is before `today`. */
export function weekHasEnded(week: Pick<Week, "end_date">, today: IsoDate): boolean {
  return compareDates(week.end_date, today) < 0;
}

/** The snapshot of a week as its items stand now. `closed_at` is `now`; `corrected_at` is null. */
export function snapshotWeek(week: Pick<Week, "id">, items: readonly Item[], now: string): WeekSnapshot {
  return {
    week_id: week.id,
    signal_pct: weeklySignal(items, week.id).pct,
    counts: weekCounts(items, week.id),
    closed_at: now,
    corrected_at: null,
  };
}

/**
 * Snapshots that are due: weeks that have ended by the calendar and have none
 * yet. Run on any app load; once the result is stored, the next call returns [].
 * A week that is merely being looked at, or the next week being planned, is
 * never snapshotted.
 */
export function snapshotsDue(
  weeks: readonly Week[],
  snapshots: readonly WeekSnapshot[],
  items: readonly Item[],
  today: IsoDate,
  now: string,
): WeekSnapshot[] {
  const have = new Set(snapshots.map((s) => s.week_id));
  return weeks
    .filter((w) => weekHasEnded(w, today) && !have.has(w.id))
    .sort((a, b) => compareDates(a.start_date, b.start_date))
    .map((w) => snapshotWeek(w, items, now));
}

/** Recompute a closed week's snapshot after an explicit edit: new numbers, same `closed_at`, `corrected_at` = now. */
export function recalculateSnapshot(snapshot: WeekSnapshot, items: readonly Item[], now: string): WeekSnapshot {
  return {
    week_id: snapshot.week_id,
    signal_pct: weeklySignal(items, snapshot.week_id).pct,
    counts: weekCounts(items, snapshot.week_id),
    closed_at: snapshot.closed_at,
    corrected_at: now,
  };
}

/** True when the stored snapshot equals the signal and counts recomputed from the week's items. */
export function snapshotMatches(snapshot: WeekSnapshot, items: readonly Item[]): boolean {
  const pct = weeklySignal(items, snapshot.week_id).pct;
  const counts = weekCounts(items, snapshot.week_id);
  return (
    pct === snapshot.signal_pct &&
    (["A", "B", "C"] as const).every(
      (t) => counts[t].done === snapshot.counts[t].done && counts[t].total === snapshot.counts[t].total,
    )
  );
}

// ---------- quarter and annual signal ----------

export type Period = { start: IsoDate; end: IsoDate };

const pad = (n: number) => String(n).padStart(2, "0");

/** The calendar quarter containing `date`. */
export function quarterOf(date: IsoDate): Period & { label: string } {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const q = Math.floor((month - 1) / 3);
  const start = `${String(year).padStart(4, "0")}-${pad(q * 3 + 1)}-01`;
  const nextStart = q === 3 ? `${String(year + 1).padStart(4, "0")}-01-01` : `${String(year).padStart(4, "0")}-${pad(q * 3 + 4)}-01`;
  return { start, end: addDays(nextStart, -1), label: `${year}-Q${q + 1}` };
}

/** The calendar year containing `date`. */
export function yearOf(date: IsoDate): Period & { label: string } {
  const year = date.slice(0, 4);
  return { start: `${year}-01-01`, end: `${year}-12-31`, label: year };
}

export type PeriodSignal = {
  /** Average of the weekly signals in the period, 0–100, or null when no week has a signal. */
  pct: number | null;
  /** Weeks that contributed a signal. */
  weeks: number;
  offFocus: boolean;
};

/**
 * Average of the weekly signals of the weeks starting in `period` and not after
 * `today`. A week with a snapshot uses it; any other week (the live current
 * week, or one that ended but isn't snapshotted yet) is computed from its items.
 */
export function periodSignal(
  weeks: readonly Week[],
  snapshots: readonly WeekSnapshot[],
  items: readonly Item[],
  period: Period,
  today: IsoDate,
): PeriodSignal {
  const snapshotOf = new Map(snapshots.map((s) => [s.week_id, s]));
  const values: number[] = [];
  for (const week of weeks) {
    if (compareDates(week.start_date, period.start) < 0 || compareDates(week.start_date, period.end) > 0) continue;
    if (compareDates(week.start_date, today) > 0) continue;
    const snap = snapshotOf.get(week.id);
    const pct = snap ? snap.signal_pct : weeklySignal(items, week.id).pct;
    if (pct !== null) values.push(pct);
  }
  const pct = values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
  return { pct, weeks: values.length, offFocus: isOffFocus(pct) };
}

/** Quarter-to-date signal for the quarter containing `today`. */
export function quarterSignal(
  weeks: readonly Week[],
  snapshots: readonly WeekSnapshot[],
  items: readonly Item[],
  today: IsoDate,
): PeriodSignal {
  return periodSignal(weeks, snapshots, items, quarterOf(today), today);
}

/** Year-to-date signal for the year containing `today`. */
export function annualSignal(
  weeks: readonly Week[],
  snapshots: readonly WeekSnapshot[],
  items: readonly Item[],
  today: IsoDate,
): PeriodSignal {
  return periodSignal(weeks, snapshots, items, yearOf(today), today);
}

// ---------- objective progress ----------

/** One key result's progress in percent, 0–100: current / target, capped at 100. A target of 0 or less counts as 0. */
export function keyResultProgress(kr: Pick<KeyResult, "current" | "target">): number {
  if (kr.target <= 0) return 0;
  return Math.min(Math.max(kr.current / kr.target, 0), 1) * 100;
}

/** The average progress of an objective's key results, or null when it has none. */
export function objectiveProgress(
  objective: Pick<Objective, "id">,
  keyResults: readonly KeyResult[],
): number | null {
  const own = keyResults.filter((k) => k.objective_id === objective.id);
  if (own.length === 0) return null;
  return own.reduce((sum, k) => sum + keyResultProgress(k), 0) / own.length;
}
