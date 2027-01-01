import { isoDate, sundayOf } from "@planner/domain/dates";
import { quarterOf, weeklySignal, yearOf } from "@planner/domain/signal";
import { annualSection, quarterSection } from "@planner/domain/summary";
import { SummaryView } from "@/features/summary/summary-view";
import { openStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

/** Summary: the focus signal, then objectives, key results and KPIs in a column per org (DIRECTIVES §3a). */
export default async function SummaryPage() {
  const store = await openStore();
  const today = isoDate();
  const [weeks, items, snapshots, objectives, keyResults, kpis, layout] = await Promise.all([
    store.listWeeks(),
    store.listItems(),
    store.listSnapshots(),
    store.listObjectives(),
    store.listKeyResults(),
    store.listKpis(),
    store.getSummaryLayout(),
  ]);
  const thisWeek = weeks.find((w) => w.start_date === sundayOf(today));
  return (
    <AppShell active="summary" wide>
      <h2 className="mb-3 text-xl font-semibold tracking-tight">Summary</h2>
      <SummaryView
        annual={annualSection(weeks, snapshots, items, today)}
        quarter={quarterSection(weeks, snapshots, items, today)}
        week={thisWeek ? weeklySignal(items, thisWeek.id) : null}
        objectives={objectives}
        keyResults={keyResults}
        kpis={kpis}
        layout={layout}
        year={yearOf(today).label}
        quarterLabel={quarterOf(today).label}
      />
    </AppShell>
  );
}
