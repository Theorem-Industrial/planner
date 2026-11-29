import { isoDate, sundayOf } from "@planner/domain/dates";
import { quarterOf, weeklySignal, yearOf } from "@planner/domain/signal";
import { annualSection, quarterSection } from "@planner/domain/summary";
import { SummaryView } from "@/features/summary/summary-view";
import { openStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

/** Summary: year-to-date and quarter-to-date signal, objectives and key results (DIRECTIVES §3a). */
export default async function SummaryPage() {
  const store = await openStore();
  const today = isoDate();
  const [weeks, items, snapshots, objectives, keyResults] = await Promise.all([
    store.listWeeks(),
    store.listItems(),
    store.listSnapshots(),
    store.listObjectives(),
    store.listKeyResults(),
  ]);
  const thisWeek = weeks.find((w) => w.start_date === sundayOf(today));
  return (
    <AppShell active="summary">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">Summary</h2>
      <SummaryView
        annual={annualSection(weeks, snapshots, items, today)}
        quarter={quarterSection(weeks, snapshots, items, today)}
        week={thisWeek ? weeklySignal(items, thisWeek.id) : null}
        objectives={objectives}
        keyResults={keyResults}
        year={yearOf(today).label}
        quarterLabel={quarterOf(today).label}
      />
    </AppShell>
  );
}
