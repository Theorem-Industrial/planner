import { isoDate } from "@/domain/dates";
import { ItemsView } from "@/features/items/items-view";
import { getStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

export default async function ItemsPage() {
  const items = await getStore().listItems({ status: "open" });
  return (
    <AppShell active="items">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">Items</h2>
      <ItemsView items={items} today={isoDate()} />
    </AppShell>
  );
}
