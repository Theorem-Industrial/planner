import type { PlannerStore } from "@planner/domain/store/planner-store";

/**
 * Everything open belongs on Weekly Focus (Nick, 2026-11-29). When the current week opens,
 * every open item that has no week yet (added from All Tasks or quick add, or imported without
 * a date this week) joins it as Everything Else (C). Its due date decides where it sorts.
 * Returns how many items joined.
 */
export async function pullBacklogIntoWeek(store: PlannerStore, sunday: string): Promise<number> {
  const backlog = (await store.listItems({ status: "open" })).filter((i) => i.week_id === null);
  let joined = 0;
  for (const item of backlog) {
    if (item.week_id !== null) continue;
    const r = await store.moveItem(sunday, item.id, { to: "C" });
    if (r.ok) joined++;
  }
  return joined;
}
