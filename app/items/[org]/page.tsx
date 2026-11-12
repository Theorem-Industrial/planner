import { notFound } from "next/navigation";
import { isoDate } from "@/domain/dates";
import { getOrg, isOrgId } from "@/domain/orgs";
import { ItemsView } from "@/features/items/items-view";
import { getStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

export default async function OrgItemsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  if (!isOrgId(org)) notFound();
  const items = await getStore().listItems({ status: "open", org });
  return (
    <AppShell active="items">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">{getOrg(org).label} items</h2>
      <ItemsView items={items} org={org} today={isoDate()} />
    </AppShell>
  );
}
