import type { PlannerStore } from "@planner/domain/store/planner-store";
import { getStore } from "@/store";

/** The store behind quick add: the same one every page uses. */
export async function getPlannerStore(): Promise<PlannerStore> {
  return getStore();
}
