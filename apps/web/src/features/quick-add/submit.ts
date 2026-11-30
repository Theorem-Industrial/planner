/**
 * Quick-add save logic, kept free of Next.js so it can be tested with any
 * PlannerStore. The server action in `actions.ts` wraps it with the store.
 */
import { z } from "zod";
import { isoDate, sundayOf } from "@planner/domain/dates";
import { ORG_IDS } from "@planner/domain/orgs";
import { parseQuickAdd, type QuickAddError } from "@planner/domain/quick-add";
import type { PlannerStore, StoreError } from "@planner/domain/store/planner-store";

export const quickAddInputSchema = z.object({
  input: z.string().max(500),
  defaultOrg: z.enum(ORG_IDS),
});

export type QuickAddOutcome =
  | { ok: true; itemId: string }
  | { ok: false; errors: QuickAddError[]; storeError?: StoreError };

export async function submitQuickAdd(
  store: PlannerStore,
  raw: unknown,
  today: string = isoDate(),
): Promise<QuickAddOutcome> {
  const checked = quickAddInputSchema.safeParse(raw);
  if (!checked.success) {
    return { ok: false, errors: [], storeError: { code: "invalid", message: "Invalid quick-add input" } };
  }
  const { input, defaultOrg } = checked.data;
  const parsed = parseQuickAdd(input, today);
  if (parsed.errors.length > 0) return { ok: false, errors: parsed.errors };

  // Everything open lives on this week's Weekly Focus, so a quick-added item joins it straight away.
  const sunday = sundayOf(today);
  const started = await store.startWeek(sunday); // no-op when the week exists
  if (!started.ok) return { ok: false, errors: [], storeError: started.error };
  const created = await store.createItem({
    title: parsed.title,
    org: parsed.org ?? defaultOrg,
    due_date: parsed.due_date,
    sunday,
  });
  if (!created.ok) return { ok: false, errors: [], storeError: created.error };

  if (parsed.slot) {
    const assigned = await store.assignSlot(sunday, parsed.slot, created.value.id);
    if (!assigned.ok) {
      // Don't leave a half-created item behind when the slot is refused.
      await store.deleteItem(created.value.id);
      return { ok: false, errors: [], storeError: assigned.error };
    }
  }
  return { ok: true, itemId: created.value.id };
}
