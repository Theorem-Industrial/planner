import { notFound } from "next/navigation";
import { isoDate } from "@planner/domain/dates";
import { currentRows } from "@planner/domain/items";
import { getOrg, isOrgId } from "@planner/domain/orgs";
import { eventsByItem } from "@/features/items/history";
import { ItemsView } from "@/features/items/items-view";
import { getStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

export default async function OrgItemsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  if (!isOrgId(org)) notFound();
  const store = getStore();
  const [all, events] = await Promise.all([store.listItems({ org }), store.listItemEvents()]);
  const items = currentRows(all).filter((i) => i.status === "open");
  return (
    <AppShell active="items">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">{getOrg(org).label} · All Tasks</h2>
      <ItemsView items={items} org={org} today={isoDate()} events={eventsByItem(events)} />
    </AppShell>
  );
}
