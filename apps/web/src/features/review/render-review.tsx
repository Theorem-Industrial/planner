import { notFound } from "next/navigation";
import { addDays } from "@planner/domain/dates";
import { TREND_WEEKS } from "@planner/domain/day";
import { sundaySchema } from "@planner/domain/types";
import { getStore } from "@/store";
import { AppShell } from "@/ui/app-shell";
import { ReviewView } from "./review-view";

/** Server-side: loads the plans, items and weeks the Review needs. */
export async function renderReview(sunday: string) {
  const parsed = sundaySchema.safeParse(sunday);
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
      <ReviewView sunday={parsed.data} plans={plans} items={items} weeks={weeks} />
    </AppShell>
  );
}
