import { notFound } from "next/navigation";
import { sundaySchema } from "@/domain/types";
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
  const [items, connections] = await Promise.all([
    store.listItems({ status: "open" }),
    store.listConnections(),
  ]);
  return (
    <AppShell active="week">
      <WeekView
        monday={parsed.data}
        week={started.value.week}
        assignments={started.value.assignments}
        items={items}
        connections={connections}
      />
    </AppShell>
  );
}
