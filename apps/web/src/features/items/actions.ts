"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { idSchema, isoDateSchema, itemStatusSchema, orgIdSchema, type Item, type ItemEvent } from "@planner/domain/types";
import { getStore } from "@/store";

export type ItemActionOutcome = { ok: true } | { ok: false; message: string };

async function setStatus(raw: unknown, status: "done" | "dropped"): Promise<ItemActionOutcome> {
  const parsed = idSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: z.prettifyError(parsed.error) };
  const result = await getStore().updateItem(parsed.data, { status });
  if (!result.ok) {
    const e = result.error;
    return { ok: false, message: "message" in e ? e.message : "Could not update the item" };
  }
  revalidatePath("/items", "layout");
  return { ok: true };
}

/** Server action: mark an item done. */
export async function markDoneAction(id: unknown): Promise<ItemActionOutcome> {
  return setStatus(id, "done");
}

/** Server action: drop an item. */
export async function dropItemAction(id: unknown): Promise<ItemActionOutcome> {
  return setStatus(id, "dropped");
}

const patchSchema = z.object({
  title: z.string().trim().min(1, "Title can't be empty").optional(),
  sub: z.string().max(500).optional(),
  category: z.string().min(1).nullable().optional(),
  notes: z.string().optional(),
  org: orgIdSchema.optional(),
  due_date: isoDateSchema.nullable().optional(),
  status: itemStatusSchema.optional(),
});

export type ItemUpdateOutcome =
  | { ok: true; item: Item; events: ItemEvent[] }
  | { ok: false; message: string };

/** Server action: edit title, notes, org, due date or status. Returns the item and its history. */
export async function updateItemAction(id: unknown, patch: unknown): Promise<ItemUpdateOutcome> {
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, message: z.prettifyError(parsedId.error) };
  const parsedPatch = patchSchema.safeParse(patch);
  if (!parsedPatch.success) return { ok: false, message: z.prettifyError(parsedPatch.error) };
  const store = getStore();
  const result = await store.updateItem(parsedId.data, parsedPatch.data);
  if (!result.ok) {
    const e = result.error;
    return { ok: false, message: "message" in e ? e.message : "Could not update the item" };
  }
  revalidatePath("/items", "layout");
  revalidatePath("/week", "layout");
  return { ok: true, item: result.value, events: await store.listItemEvents(parsedId.data) };
}
