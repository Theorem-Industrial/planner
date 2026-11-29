import type { KeyResult, Objective } from "@planner/domain/types";
import type { KeyResultOption } from "./item-detail";

/** Key results as options for the item detail: "Objective › key result", current periods first. */
export function keyResultOptions(objectives: readonly Objective[], keyResults: readonly KeyResult[]): KeyResultOption[] {
  const byId = new Map(objectives.map((o) => [o.id, o]));
  return [...keyResults]
    .sort((a, b) => (byId.get(b.objective_id)?.period ?? "").localeCompare(byId.get(a.objective_id)?.period ?? ""))
    .map((k) => ({ id: k.id, label: `${byId.get(k.objective_id)?.title ?? "Objective"} › ${k.label}` }));
}
