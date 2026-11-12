import type { Item, Priority } from "@/domain/types";
import type { OrgId } from "@/domain/orgs";

export const GROUPS: readonly Priority[] = ["A", "B", "C"];

/** Open items only, optionally for one org, grouped by priority and ordered by target date (undated last). */
export function groupItems(items: readonly Item[], org?: OrgId): Record<Priority, Item[]> {
  const out: Record<Priority, Item[]> = { A: [], B: [], C: [] };
  for (const item of items) {
    if (item.status !== "open") continue;
    if (org && item.org !== org) continue;
    out[item.priority].push(item);
  }
  for (const p of GROUPS) {
    out[p].sort((a, b) => {
      if (a.target_date === b.target_date) return 0;
      if (a.target_date === null) return 1;
      if (b.target_date === null) return -1;
      return a.target_date < b.target_date ? -1 : 1;
    });
  }
  return out;
}
