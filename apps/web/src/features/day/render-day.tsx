import { notFound } from "next/navigation";
import { isoDateSchema } from "@planner/domain/types";
import { getStore } from "@/store";
import { AppShell } from "@/ui/app-shell";
import { DayView } from "./day-view";

/** Server-side: loads the day's plan and items and renders the Day view. Shared by `/` and `/day/[date]`. */
export async function renderDay(date: string) {
  const parsed = isoDateSchema.safeParse(date);
  if (!parsed.success) notFound();
  const store = getStore();
  const [plan, items] = await Promise.all([store.getDayPlan(parsed.data), store.listItems()]);
  return (
    <AppShell active="day">
      <DayView key={parsed.data} date={parsed.data} plan={plan} items={items} />
    </AppShell>
  );
}
