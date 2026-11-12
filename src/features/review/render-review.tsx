import { notFound } from "next/navigation";
import { addDays } from "@/domain/dates";
import { TREND_WEEKS } from "@/domain/day";
import { mondaySchema } from "@/domain/types";
import { getStore } from "@/store";
import { AppShell } from "@/ui/app-shell";
import { ReviewView } from "./review-view";

/** Server-side: loads the plans, items and weeks the Review needs. */
export async function renderReview(monday: string) {
  const parsed = mondaySchema.safeParse(monday);
  if (!parsed.success) notFound();
  const store = getStore();
  const from = addDays(parsed.data, -7 * (TREND_WEEKS - 1));
  const [plans, items, weeks] = await Promise.all([
    store.listDayPlans({ from, to: addDays(parsed.data, 6) }),
    store.listItems(),
    store.listWeeks(),
  ]);
  return (
    <AppShell active="review">
      <ReviewView monday={parsed.data} plans={plans} items={items} weeks={weeks} />
    </AppShell>
  );
}
