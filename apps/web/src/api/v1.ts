import { keyResultScore, objectiveScore } from "@planner/domain/okrs";
/**
 * Read-only API v1 (DIRECTIVES §6), for future systems and the nightly backup.
 * Pure functions over a `PlannerStore`: the route handler only parses the path
 * and wraps the result in a Response, so every endpoint is tested here.
 *
 *   GET /api/v1/signal       this week, quarter-to-date and year-to-date signal
 *   GET /api/v1/okrs         objectives with key results and progress
 *   GET /api/v1/weeks        every week with its snapshot (or live numbers)
 *   GET /api/v1/weeks/:id    one week (by id or by its Sunday) with its items
 *   GET /api/v1/export       everything, as one JSON document
 *
 * Each call first writes any snapshots that are due (weeks that have ended),
 * like an app load does. Shapes are versioned: change them only by adding fields.
 */
import { addDays, sundayOf } from "@planner/domain/dates";
import {
  annualSignal,
  keyResultProgress,
  objectiveProgress,
  quarterOf,
  quarterSignal,
  weekCounts,
  weeklySignal,
  yearOf,
} from "@planner/domain/signal";
import type { PlannerStore } from "@planner/domain/store/planner-store";
import type { Week } from "@planner/domain/types";

export const API_VERSION = 1;

export type ApiResult = { status: number; body: unknown };

const ok = (body: unknown): ApiResult => ({ status: 200, body: { api_version: API_VERSION, ...(body as object) } });
const notFound = (message: string): ApiResult => ({ status: 404, body: { api_version: API_VERSION, error: message } });

async function weekSummaries(store: PlannerStore) {
  const [weeks, items, snapshots] = await Promise.all([store.listWeeks(), store.listItems(), store.listSnapshots()]);
  const snap = new Map(snapshots.map((s) => [s.week_id, s]));
  return weeks.map((w) => {
    const s = snap.get(w.id);
    return {
      id: w.id,
      start_date: w.start_date,
      end_date: w.end_date,
      status: s ? ("closed" as const) : ("open" as const),
      signal_pct: s ? s.signal_pct : weeklySignal(items, w.id).pct,
      counts: s ? s.counts : weekCounts(items, w.id),
      closed_at: s?.closed_at ?? null,
      corrected_at: s?.corrected_at ?? null,
      focus_areas: w.focus_areas,
    };
  });
}

export async function getSignal(store: PlannerStore, today: string): Promise<ApiResult> {
  const [weeks, items, snapshots] = await Promise.all([store.listWeeks(), store.listItems(), store.listSnapshots()]);
  const sunday = sundayOf(today);
  const week = weeks.find((w) => w.start_date === sunday) ?? null;
  const live = week ? weeklySignal(items, week.id) : null;
  const q = quarterSignal(weeks, snapshots, items, today);
  const y = annualSignal(weeks, snapshots, items, today);
  return ok({
    as_of: today,
    week: {
      start_date: sunday,
      end_date: addDays(sunday, 6),
      pct: live?.pct ?? null,
      done: live?.done ?? 0,
      total: live?.total ?? 0,
      off_focus: live?.offFocus ?? false,
    },
    quarter: { period: quarterOf(today).label, pct: q.pct, weeks: q.weeks, off_focus: q.offFocus },
    year: { period: yearOf(today).label, pct: y.pct, weeks: y.weeks, off_focus: y.offFocus },
  });
}

export async function getOkrs(store: PlannerStore): Promise<ApiResult> {
  const [objectives, keyResults, kpis] = await Promise.all([store.listObjectives(), store.listKeyResults(), store.listKpis()]);
  return ok({
    kpis,
    objectives: objectives.map((o) => ({
      ...o,
      progress: objectiveProgress(o, keyResults),
      score: objectiveScore(o, keyResults),
      key_results: keyResults.filter((k) => k.objective_id === o.id).map((k) => ({ ...k, progress: keyResultProgress(k), score: keyResultScore(k) })),
    })),
  });
}

export async function getWeeks(store: PlannerStore): Promise<ApiResult> {
  return ok({ weeks: await weekSummaries(store) });
}

export async function getWeek(store: PlannerStore, idOrSunday: string): Promise<ApiResult> {
  const summaries = await weekSummaries(store);
  const summary = summaries.find((w) => w.id === idOrSunday || w.start_date === idOrSunday);
  if (!summary) return notFound("No such week");
  const items = await store.listItems({ week_id: summary.id });
  return ok({ week: summary, items });
}

export async function getExport(store: PlannerStore, now: string): Promise<ApiResult> {
  const [weeks, items, events, objectives, key_results, kpis, snapshots, categories, summary_layout] = await Promise.all([
    store.listWeeks(),
    store.listItems(),
    store.listItemEvents(),
    store.listObjectives(),
    store.listKeyResults(),
    store.listKpis(),
    store.listSnapshots(),
    store.listCategories(),
    store.getSummaryLayout(),
  ]);
  return ok({
    exported_at: now,
    weeks: weeks as Week[],
    items,
    item_events: events,
    objectives,
    key_results,
    kpis,
    week_snapshots: snapshots,
    settings: { categories, summary_layout },
  });
}

/** Route `/api/v1/...` path segments to an endpoint. Writes due snapshots first. */
export async function handleV1(
  store: PlannerStore,
  segments: readonly string[],
  clock: { today: string; now: string },
): Promise<ApiResult> {
  await store.snapshotEndedWeeks(clock.today);
  const [first, second, ...rest] = segments;
  if (rest.length > 0) return notFound("Unknown endpoint");
  if (first === "signal" && !second) return getSignal(store, clock.today);
  if (first === "okrs" && !second) return getOkrs(store);
  if (first === "weeks" && !second) return getWeeks(store);
  if (first === "weeks" && second) return getWeek(store, second);
  if (first === "export" && !second) return getExport(store, clock.now);
  return notFound("Unknown endpoint");
}
