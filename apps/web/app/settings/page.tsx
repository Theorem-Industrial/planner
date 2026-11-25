import { CategorySettings } from "@/features/settings/category-settings";
import { getStore } from "@/store";
import { AppShell } from "@/ui/app-shell";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const store = getStore();
  const [categories, items] = await Promise.all([store.listCategories(), store.listItems()]);
  const usage: Record<string, number> = {};
  for (const item of items) if (item.category !== null) usage[item.category] = (usage[item.category] ?? 0) + 1;
  return (
    <AppShell active={null}>
      <h2 className="mb-4 text-xl font-semibold tracking-tight">Settings</h2>
      <h3 className="mb-2 text-sm font-semibold text-ink-muted">Subcategories</h3>
      <CategorySettings categories={categories} usage={usage} />
    </AppShell>
  );
}
