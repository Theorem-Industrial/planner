import { pullBacklogIntoWeek } from "@/store/pull-backlog";
import { notFound, redirect } from "next/navigation";
import { addDays, compareDates, isoDate, sundayOf } from "@planner/domain/dates";
import { objectiveScore } from "@planner/domain/okrs";
import { quarterOf, weeklySignal } from "@planner/domain/signal";
import { sundaySchema } from "@planner/domain/types";
import { eventsByItem } from "@/features/items/history";
import { keyResultOptions } from "@/features/items/kr-options";
import type { WeekHistoryEntry } from "@/features/week/week-picker";
import { WeekView } from "@/features/week/week-view";
import { openStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

/**
 * Weekly Focus. Opens any existing week, this week, or next week (pre-planning);
 * nothing further ahead, and a past week that was never started is not created.
 * Starting a week carries the previous week's unfinished items into new rows.
 */
export default async function WeekPage({ params }: { params: Promise<{ monday: string }> }) {
  const parsed = sundaySchema.safeParse((await params).monday);
  if (!parsed.success) notFound();
  const sunday = parsed.data;
  const today = isoDate();
  const thisWeek = sundayOf(today);
  const nextWeek = addDays(thisWeek, 7);
  if (compareDates(sunday, nextWeek) > 0) redirect(`/week/${nextWeek}`);

  const store = await openStore(); // also snapshots any week that has ended
  await store.startWeek(thisWeek); // no-op when it exists; carries over when it is new
  if (sunday === nextWeek) await store.startWeek(nextWeek);
  if (sunday === thisWeek) await pullBacklogIntoWeek(store, thisWeek); // everything open shows on this week
  const view = await store.getWeek(sunday);
  if (!view) redirect(`/week/${thisWeek}`); // a past week that was never started

  const [allItems, weeks, events, categories, objectives, keyResults, snapshots] = await Promise.all([
    store.listItems(),
    store.listWeeks(),
    store.listItemEvents(),
    store.listCategories(),
    store.listObjectives(),
    store.listKeyResults(),
    store.listSnapshots(),
  ]);
  const snapshotPct = new Map(snapshots.map((s) => [s.week_id, s.signal_pct]));
  // Current-quarter OKR bars: always today's quarter, whichever week is open (DIRECTIVES §3c).
  const quarter = quarterOf(today).label;
  const okr = objectives
    .filter((o) => o.level === "quarterly" && o.period === quarter)
    .map((o) => ({ id: o.id, title: o.title, score: objectiveScore(o, keyResults) }));
  const weekItems = allItems.filter((i) => i.week_id === view.week.id);
  const candidates = allItems.filter((i) => i.status === "open" && (i.week_id === null || i.week_id === view.week.id));
  const history: WeekHistoryEntry[] = [...weeks]
    .sort((a, b) => compareDates(b.start_date, a.start_date))
    .map((w) => ({
      start_date: w.start_date,
      end_date: w.end_date,
      pct: snapshotPct.has(w.id) ? snapshotPct.get(w.id)! : weeklySignal(allItems, w.id).pct,
    }));
  const earlier = weeks.filter((w) => compareDates(w.start_date, sunday) < 0).map((w) => w.start_date);
  const later = weeks.filter((w) => compareDates(w.start_date, sunday) > 0).map((w) => w.start_date);
  const prev = earlier.length ? earlier.reduce((a, b) => (compareDates(a, b) > 0 ? a : b)) : null;
  const next = sunday === nextWeek ? null : sunday === thisWeek ? nextWeek : (later.reduce<string | null>((a, b) => (a === null || compareDates(b, a) < 0 ? b : a), null));
  const itemIds = new Set(weekItems.map((i) => i.id));
  const weekEvents = Object.fromEntries(Object.entries(eventsByItem(events)).filter(([id]) => itemIds.has(id)));

  return (
    <AppShell active="week" wide>
      <WeekView
        key={sunday}
        sunday={sunday}
        week={view.week}
        assignments={view.assignments}
        items={candidates}
        weekItems={weekItems}
        readOnly={compareDates(view.week.end_date, today) < 0}
        events={weekEvents}
        categories={categories}
        okr={okr}
        keyResults={keyResultOptions(objectives, keyResults)}
        picker={{ current: view.week, prev, next, thisWeek, history }}
      />
    </AppShell>
  );
}
