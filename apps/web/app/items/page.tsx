import { isoDate } from "@planner/domain/dates";
import { eventsByItem } from "@/features/items/history";
import { ItemsView } from "@/features/items/items-view";
import { getStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

export default async function ItemsPage() {
  const store = getStore();
  const [items, events] = await Promise.all([store.listItems({ status: "open" }), store.listItemEvents()]);
  return (
    <AppShell active="items">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">Items</h2>
      <ItemsView items={items} today={isoDate()} events={eventsByItem(events)} />
    </AppShell>
  );
}
