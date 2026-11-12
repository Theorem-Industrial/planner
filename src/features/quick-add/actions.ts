"use server";

import { getPlannerStore } from "./get-store";
import { submitQuickAdd, type QuickAddOutcome } from "./submit";

/** Server action behind the quick-add sheet. Validates with zod inside `submitQuickAdd`. */
export async function quickAddAction(raw: unknown): Promise<QuickAddOutcome> {
  return submitQuickAdd(await getPlannerStore(), raw);
}
