import { notFound, redirect } from "next/navigation";
import { addDays, compareDates, isoDate, sundayOf } from "@planner/domain/dates";
import { weeklySignal } from "@planner/domain/signal";
import { sundaySchema } from "@planner/domain/types";
import { eventsByItem } from "@/features/items/history";
import type { WeekHistoryEntry } from "@/features/week/week-picker";
import { WeekView } from "@/features/week/week-view";
import { getStore } from "@/store";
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

  const store = getStore();
  await store.startWeek(thisWeek); // no-op when it exists; carries over when it is new
  if (sunday === nextWeek) await store.startWeek(nextWeek);
  const view = await store.getWeek(sunday);
  if (!view) redirect(`/week/${thisWeek}`); // a past week that was never started

  const [allItems, weeks, events, categories] = await Promise.all([
    store.listItems(),
    store.listWeeks(),
    store.listItemEvents(),
    store.listCategories(),
  ]);
  const weekItems = allItems.filter((i) => i.week_id === view.week.id);
  const candidates = allItems.filter((i) => i.status === "open" && (i.week_id === null || i.week_id === view.week.id));
  const history: WeekHistoryEntry[] = [...weeks]
    .sort((a, b) => compareDates(b.start_date, a.start_date))
    .map((w) => ({ start_date: w.start_date, end_date: w.end_date, pct: weeklySignal(allItems, w.id).pct }));
  const earlier = weeks.filter((w) => compareDates(w.start_date, sunday) < 0).map((w) => w.start_date);
  const later = weeks.filter((w) => compareDates(w.start_date, sunday) > 0).map((w) => w.start_date);
  const prev = earlier.length ? earlier.reduce((a, b) => (compareDates(a, b) > 0 ? a : b)) : null;
  const next = sunday === nextWeek ? null : sunday === thisWeek ? nextWeek : (later.reduce<string | null>((a, b) => (a === null || compareDates(b, a) < 0 ? b : a), null));
  const itemIds = new Set(weekItems.map((i) => i.id));
  const weekEvents = Object.fromEntries(Object.entries(eventsByItem(events)).filter(([id]) => itemIds.has(id)));

  return (
    <AppShell active="week">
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
        picker={{ current: view.week, prev, next, thisWeek, history }}
      />
    </AppShell>
  );
}
