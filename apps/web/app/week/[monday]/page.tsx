import { notFound } from "next/navigation";
import { sundaySchema } from "@planner/domain/types";
import { WeekView } from "@/features/week/week-view";
import { getStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

export default async function WeekPage({ params }: { params: Promise<{ monday: string }> }) {
  const parsed = sundaySchema.safeParse((await params).monday);
  if (!parsed.success) notFound();
  const store = getStore();
  const started = await store.startWeek(parsed.data);
  if (!started.ok) notFound();
  // Items that can take a slot this week: no week yet, or already in this week.
  const items = (await store.listItems({ status: "open" })).filter(
    (i) => i.week_id === null || i.week_id === started.value.week.id,
  );
  return (
    <AppShell active="week">
      <WeekView
        sunday={parsed.data}
        week={started.value.week}
        assignments={started.value.assignments}
        items={items}
      />
    </AppShell>
  );
}
