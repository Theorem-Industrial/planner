"use server";

import { revalidatePath } from "next/cache";
import { getPlannerStore } from "./get-store";
import { submitQuickAdd, type QuickAddOutcome } from "./submit";

/** Server action behind the quick-add sheet. Validates with zod inside `submitQuickAdd`. */
export async function quickAddAction(raw: unknown): Promise<QuickAddOutcome> {
  const out = await submitQuickAdd(await getPlannerStore(), raw);
  if (out.ok) {
    revalidatePath("/week", "layout");
    revalidatePath("/items", "layout");
    revalidatePath("/calendar");
  }
  return out;
}
