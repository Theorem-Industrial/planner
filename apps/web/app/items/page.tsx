import { isoDate } from "@planner/domain/dates";
import { currentRows } from "@planner/domain/items";
import { eventsByItem } from "@/features/items/history";
import { ItemsView } from "@/features/items/items-view";
import { getStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

export default async function ItemsPage() {
  const store = getStore();
  // Every item across all weeks, backlog included; old rows that were carried forward are hidden.
  const [all, events] = await Promise.all([store.listItems(), store.listItemEvents()]);
  const items = currentRows(all).filter((i) => i.status === "open");
  return (
    <AppShell active="items">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">All Tasks</h2>
      <ItemsView items={items} today={isoDate()} events={eventsByItem(events)} />
    </AppShell>
  );
}
