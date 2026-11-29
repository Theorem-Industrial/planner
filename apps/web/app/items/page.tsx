import { isoDate } from "@planner/domain/dates";
import { currentRows } from "@planner/domain/items";
import { eventsByItem } from "@/features/items/history";
import { ItemsView } from "@/features/items/items-view";
import { keyResultOptions } from "@/features/items/kr-options";
import { openStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

export default async function ItemsPage({
  searchParams,
}: {
  searchParams?: Promise<{ cat?: string; group?: string }>;
}) {
  const { cat, group } = (await searchParams) ?? {};
  const store = await openStore();
  // Every item across all weeks, backlog included; old rows that were carried forward are hidden.
  const [all, events, categories, objectives, keyResults] = await Promise.all([store.listItems(), store.listItemEvents(), store.listCategories(), store.listObjectives(), store.listKeyResults()]);
  const items = currentRows(all).filter((i) => i.status === "open");
  return (
    <AppShell active="items">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">All Tasks</h2>
      <ItemsView
        items={items}
        today={isoDate()}
        events={eventsByItem(events)}
        categories={categories}
        keyResults={keyResultOptions(objectives, keyResults)}
        category={cat}
        groupBy={group === "category" ? "category" : undefined}
      />
    </AppShell>
  );
}
