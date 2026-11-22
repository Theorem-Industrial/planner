"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  focusAreaPositionSchema,
  idSchema,
  sundaySchema,
  orgIdSchema,
  slotSchema,
  type BoardCheck,
  type SlotAssignment,
  type Week,
} from "@/domain/types";
import { getStore } from "@/store";
import { describeError } from "./messages";

export type WeekActionOutcome =
  | { ok: true; week: Week; assignments: SlotAssignment[]; displacedId: string | null }
  | { ok: false; message: string };

const fail = (message: string): WeekActionOutcome => ({ ok: false, message });

const assignInput = z.object({ monday: sundaySchema, slot: slotSchema, id: idSchema });

/** Server action: move an item into a slot; reports who was displaced. */
export async function assignSlotAction(input: unknown): Promise<WeekActionOutcome> {
  const p = assignInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const store = getStore();
  const before = await store.getWeek(p.data.monday);
  const occupant = before?.assignments.find((a) => a.slot === p.data.slot)?.item_id ?? null;
  const r = await store.assignSlot(p.data.monday, p.data.slot, p.data.id);
  if (!r.ok) return fail(describeError(r.error));
  revalidatePath("/week", "layout");
  return { ok: true, ...r.value, displacedId: occupant && occupant !== p.data.id ? occupant : null };
}

const clearInput = z.object({ monday: sundaySchema, slot: slotSchema });

export async function clearSlotAction(input: unknown): Promise<WeekActionOutcome> {
  const p = clearInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await getStore().clearSlot(p.data.monday, p.data.slot);
  if (!r.ok) return fail(describeError(r.error));
  revalidatePath("/week", "layout");
  return { ok: true, ...r.value, displacedId: null };
}

const nameInput = z.object({
  monday: sundaySchema,
  position: focusAreaPositionSchema,
  name: z.string().trim().max(80),
});

/** Server action: rename a focus area (empty removes it). */
export async function renameFocusAreaAction(input: unknown): Promise<WeekActionOutcome> {
  const p = nameInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await getStore().setFocusAreaName(p.data.monday, p.data.position, p.data.name || null);
  if (!r.ok) return fail(describeError(r.error));
  revalidatePath("/week", "layout");
  return { ok: true, ...r.value, displacedId: null };
}

const newItemInput = z.object({
  monday: sundaySchema,
  slot: slotSchema,
  title: z.string().trim().min(1, "Title is required").max(120),
  org: orgIdSchema,
  sub: z.string().trim().max(500).default(""),
});

/** Server action: create an item (for B1–B5, the person plus the ask) and put it straight into a slot. */
export async function addItemToSlotAction(input: unknown): Promise<WeekActionOutcome> {
  const p = newItemInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const store = getStore();
  const created = await store.createItem({ title: p.data.title, org: p.data.org, sub: p.data.sub });
  if (!created.ok) return fail(describeError(created.error));
  const out = await assignSlotAction({ monday: p.data.monday, slot: p.data.slot, id: created.value.id });
  if (!out.ok) {
    await store.deleteItem(created.value.id);
    return out;
  }
  return out;
}

const boardCheckInput = z.object({
  monday: sundaySchema,
  passed: z.boolean(),
  notes: z.string().trim().max(2000),
});

export type BoardCheckOutcome = { ok: true; boardCheck: BoardCheck } | { ok: false; message: string };

/** Server action: answer (or re-answer) the weekly board check. */
export async function setBoardCheckAction(input: unknown): Promise<BoardCheckOutcome> {
  const p = boardCheckInput.safeParse(input);
  if (!p.success) return { ok: false, message: z.prettifyError(p.error) };
  const { monday, ...answer } = p.data;
  const r = await getStore().setBoardCheck(monday, answer);
  if (!r.ok) return { ok: false, message: describeError(r.error) };
  revalidatePath("/week", "layout");
  revalidatePath("/review", "layout");
  return { ok: true, boardCheck: r.value };
}
