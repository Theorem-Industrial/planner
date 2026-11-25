import type { Item, Priority } from "@planner/domain/types";
import type { CategoryDef } from "@planner/domain/categories";
import type { OrgId } from "@planner/domain/orgs";

export const GROUPS: readonly Priority[] = ["A", "B", "C"];

/** Open items only, optionally for one org, grouped by priority and ordered by due date (undated last). */
export function groupItems(items: readonly Item[], org?: OrgId, category?: string): Record<Priority, Item[]> {
  const out: Record<Priority, Item[]> = { A: [], B: [], C: [] };
  for (const item of items) {
    if (item.status !== "open") continue;
    if (org && item.org !== org) continue;
    if (!matchesCategory(item, category)) continue;
    out[item.priority].push(item);
  }
  for (const p of GROUPS) {
    out[p].sort((a, b) => {
      if (a.due_date === b.due_date) return 0;
      if (a.due_date === null) return 1;
      if (b.due_date === null) return -1;
      return a.due_date < b.due_date ? -1 : 1;
    });
  }
  return out;
}

/** `category`: undefined = any; "none" = no subcategory; otherwise a subcategory id. */
export function matchesCategory(item: Pick<Item, "category">, category?: string): boolean {
  if (category === undefined || category === "") return true;
  return category === "none" ? item.category === null : item.category === category;
}

export type CategoryGroup = { key: string; label: string; items: Item[] };

/**
 * Open items grouped by subcategory: the settings list order first (retired ones too, if an item
 * still has them), then ids that are no longer in the list, then "No subcategory". Within a
 * group, by priority (A, B, C) and then due date.
 */
export function groupByCategory(
  items: readonly Item[],
  categories: readonly CategoryDef[],
  org?: OrgId,
  category?: string,
): CategoryGroup[] {
  const byPriority = groupItems(items, org, category);
  const flat = GROUPS.flatMap((p) => byPriority[p]);
  const keys = [
    ...categories.map((c) => ({ key: c.id, label: c.label + (c.retired ? " (retired)" : "") })),
    ...[...new Set(flat.map((i) => i.category))]
      .filter((id): id is string => id !== null && !categories.some((c) => c.id === id))
      .map((id) => ({ key: id, label: id })),
    { key: "none", label: "No subcategory" },
  ];
  return keys
    .map(({ key, label }) => ({ key, label, items: flat.filter((i) => (key === "none" ? i.category === null : i.category === key)) }))
    .filter((g) => g.items.length > 0);
}
