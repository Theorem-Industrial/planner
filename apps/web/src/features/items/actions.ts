"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isoDate, sundayOf } from "@planner/domain/dates";
import { idSchema, isoDateSchema, itemStageSchema, itemStatusSchema, orgIdSchema, type Item, type ItemEvent } from "@planner/domain/types";
import { getStore } from "@/store";
import { describeError } from "@/features/week/messages";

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

/** Server action: delete an item for good (its history goes too). Not undoable. */
export async function deleteItemAction(id: unknown): Promise<ItemActionOutcome> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: z.prettifyError(parsed.error) };
  const result = await getStore().deleteItem(parsed.data);
  if (!result.ok) return { ok: false, message: describeError(result.error) };
  revalidatePath("/items", "layout");
  revalidatePath("/week", "layout");
  revalidatePath("/calendar");
  revalidatePath("/summary");
  return { ok: true };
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
  stage: itemStageSchema.optional(),
  delegated_to: z.string().trim().max(80).nullable().optional(),
  key_result_id: idSchema.nullable().optional(),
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
  if (!result.ok) return { ok: false, message: describeError(result.error) };
  revalidatePath("/items", "layout");
  revalidatePath("/week", "layout");
  revalidatePath("/summary");
  revalidatePath("/calendar");
  return { ok: true, item: result.value, events: await store.listItemEvents(parsedId.data) };
}

const newTaskSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(120),
  org: orgIdSchema,
  sub: z.string().trim().max(500).default(""),
  due_date: isoDateSchema.nullable().default(null),
  category: z.string().min(1).nullable().default(null),
  /** "backlog": no week. "week": this week's C list (the week is started if needed). */
  where: z.enum(["backlog", "week"]).default("backlog"),
});

export type AddTaskOutcome = { ok: true; item: Item } | { ok: false; message: string };

/** Server action: add a task from All Tasks, to the backlog or to this week as C. */
export async function addTaskAction(input: unknown): Promise<AddTaskOutcome> {
  const p = newTaskSchema.safeParse(input);
  if (!p.success) return { ok: false, message: z.prettifyError(p.error) };
  const store = getStore();
  const { where, ...fields } = p.data;
  let sunday: string | undefined;
  if (where === "week") {
    sunday = sundayOf(isoDate());
    const started = await store.startWeek(sunday); // no-op when it exists
    if (!started.ok) return { ok: false, message: describeError(started.error) };
  }
  const created = await store.createItem({ ...fields, ...(sunday ? { sunday } : {}) });
  if (!created.ok) return { ok: false, message: describeError(created.error) };
  revalidatePath("/items", "layout");
  revalidatePath("/week", "layout");
  revalidatePath("/calendar");
  return { ok: true, item: created.value };
}
