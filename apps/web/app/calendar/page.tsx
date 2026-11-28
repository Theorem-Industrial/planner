import { isoDate, isIsoDate } from "@planner/domain/dates";
import { CalendarView } from "@/features/calendar/calendar-view";
import type { CalendarMode } from "@/features/calendar/calendar-model";
import { eventsByItem } from "@/features/items/history";
import { keyResultOptions } from "@/features/items/kr-options";
import { openStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

const MODES: readonly CalendarMode[] = ["month", "week", "day"];

/** Calendar: month, week and day views of items with a due date (DIRECTIVES §3b). `?view=` and `?date=` pick the start. */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ view?: string; date?: string }> }) {
  const params = await searchParams;
  const store = await openStore();
  const today = isoDate();
  const [items, weeks, events, categories, objectives, keyResults] = await Promise.all([
    store.listItems(),
    store.listWeeks(),
    store.listItemEvents(),
    store.listCategories(),
    store.listObjectives(),
    store.listKeyResults(),
  ]);
  const mode = MODES.find((m) => m === params.view) ?? "week";
  const anchor = params.date && isIsoDate(params.date) ? params.date : today;
  return (
    <AppShell active="calendar" wide>
      <h2 className="mb-4 text-xl font-semibold tracking-tight">Calendar</h2>
      <CalendarView
        items={items}
        weeks={weeks}
        today={today}
        initialMode={mode}
        initialAnchor={anchor}
        events={eventsByItem(events)}
        categories={categories}
        keyResults={keyResultOptions(objectives, keyResults)}
      />
    </AppShell>
  );
}
