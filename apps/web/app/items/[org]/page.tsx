import { notFound } from "next/navigation";
import { isoDate } from "@planner/domain/dates";
import { currentRows } from "@planner/domain/items";
import { getOrg, isOrgId } from "@planner/domain/orgs";
import { eventsByItem } from "@/features/items/history";
import { ItemsView } from "@/features/items/items-view";
import { keyResultOptions } from "@/features/items/kr-options";
import { openStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

export default async function OrgItemsPage({
  params,
  searchParams,
}: {
  params: Promise<{ org: string }>;
  searchParams?: Promise<{ cat?: string; group?: string }>;
}) {
  const { org } = await params;
  const { cat, group } = (await searchParams) ?? {};
  if (!isOrgId(org)) notFound();
  const store = await openStore();
  const [all, events, categories, objectives, keyResults] = await Promise.all([store.listItems({ org }), store.listItemEvents(), store.listCategories(), store.listObjectives(), store.listKeyResults()]);
  const items = currentRows(all).filter((i) => i.status === "open");
  return (
    <AppShell active="items">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">{getOrg(org).label} · All Tasks</h2>
      <ItemsView
        items={items}
        org={org}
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
