"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isoDate } from "@planner/domain/dates";
import { aLaneFor, LANE_SLOTS, nextFocusLane } from "@planner/domain/lanes";
import { orgKind } from "@planner/domain/orgs";
import type { PlannerStore } from "@planner/domain/store/planner-store";
import {
  focusAreaPositionSchema,
  idSchema,
  itemStageSchema,
  isoDateSchema,
  orgIdSchema,
  slotSchema,
  sundaySchema,
  type Item,
  type Slot,
  type SlotAssignment,
  type Week,
} from "@planner/domain/types";
import { getStore } from "@/store";
import { describeError } from "./messages";

/** What every week action returns: the week as it is now, including all of its rows (slotted and C). */
export type WeekActionOutcome =
  | { ok: true; week: Week; assignments: SlotAssignment[]; items?: Item[]; displacedId: string | null }
  | { ok: false; message: string };

const fail = (message: string): WeekActionOutcome => ({ ok: false, message });

/** `unlocked` is the "Edit this week" choice on a week that has ended; without it a closed week refuses changes. */
const base = { sunday: sundaySchema, unlocked: z.boolean().optional() };

async function closedGuard(store: PlannerStore, sunday: string, unlocked: boolean | undefined): Promise<string | null> {
  const view = await store.getWeek(sunday);
  if (!view) return "That week does not exist.";
  if (view.week.end_date < isoDate() && !unlocked) {
    return "This week has ended. Choose “Edit this week” before changing it.";
  }
  return null;
}

async function outcomeFor(store: PlannerStore, sunday: string, displacedId: string | null): Promise<WeekActionOutcome> {
  const view = await store.getWeek(sunday);
  if (!view) return fail("That week does not exist.");
  // An "Edit this week" change to a closed week recalculates its snapshot (sets corrected_at).
  if (view.week.end_date < isoDate()) await store.correctSnapshot(sunday);
  const items = await store.listItems({ week_id: view.week.id });
  revalidatePath("/week", "layout");
  revalidatePath("/items", "layout");
  return { ok: true, week: view.week, assignments: view.assignments, items, displacedId };
}

const assignInput = z.object({ ...base, slot: slotSchema, id: idSchema });

/** Server action: move an item into a slot; reports who was displaced. */
export async function assignSlotAction(input: unknown): Promise<WeekActionOutcome> {
  const p = assignInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const store = getStore();
  const blocked = await closedGuard(store, p.data.sunday, p.data.unlocked);
  if (blocked) return fail(blocked);
  const before = await store.getWeek(p.data.sunday);
  const occupant = before?.assignments.find((a) => a.slot === p.data.slot)?.item_id ?? null;
  const r = await store.assignSlot(p.data.sunday, p.data.slot, p.data.id);
  if (!r.ok) return fail(describeError(r.error));
  return outcomeFor(store, p.data.sunday, occupant && occupant !== p.data.id ? occupant : null);
}

const clearInput = z.object({ ...base, slot: slotSchema });

export async function clearSlotAction(input: unknown): Promise<WeekActionOutcome> {
  const p = clearInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const store = getStore();
  const blocked = await closedGuard(store, p.data.sunday, p.data.unlocked);
  if (blocked) return fail(blocked);
  const r = await store.clearSlot(p.data.sunday, p.data.slot);
  if (!r.ok) return fail(describeError(r.error));
  return outcomeFor(store, p.data.sunday, null);
}

const nameInput = z.object({ ...base, position: focusAreaPositionSchema, name: z.string().trim().max(80) });

/** Server action: rename a focus area (empty removes it). */
export async function renameFocusAreaAction(input: unknown): Promise<WeekActionOutcome> {
  const p = nameInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const store = getStore();
  const blocked = await closedGuard(store, p.data.sunday, p.data.unlocked);
  if (blocked) return fail(blocked);
  const r = await store.setFocusAreaName(p.data.sunday, p.data.position, p.data.name || null);
  if (!r.ok) return fail(describeError(r.error));
  return outcomeFor(store, p.data.sunday, null);
}

const newItemInput = z.object({
  ...base,
  title: z.string().trim().min(1, "Title is required").max(120),
  org: orgIdSchema,
  sub: z.string().trim().max(500).default(""),
  due_date: isoDateSchema.nullable().default(null),
  /** Subcategory id (an active one from the settings list). */
  category: z.string().min(1).nullable().default(null),
  /** A specific position to insert at (the board's empty positions). */
  slot: slotSchema.nullable().default(null),
  /**
   * Or just a lane: the item goes to the next free position of it, in order. "a" is A1–A2 for a
   * business item and A3–A4 for a personal one; the grid fills row-major (B6 B7 B8 / B9 …).
   * null (with no slot) puts it in the C list.
   */
  lane: z.enum(["a", "b_conn", "b_focus"]).nullable().default(null),
});

/**
 * Server action: add an item to a week, optionally straight into a position. A full Top Priorities
 * lane takes it in its last spot and pushes that spot's item to the top of C; a full B lane or a
 * rule break (a personal item in A1) refuses it and nothing is created.
 */
export async function addItemAction(input: unknown): Promise<WeekActionOutcome> {
  const p = newItemInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const store = getStore();
  const blocked = await closedGuard(store, p.data.sunday, p.data.unlocked);
  if (blocked) return fail(blocked);
  const created = await store.createItem({
    title: p.data.title,
    org: p.data.org,
    sub: p.data.sub,
    due_date: p.data.due_date,
    category: p.data.category,
    sunday: p.data.sunday,
  });
  if (!created.ok) return fail(describeError(created.error));
  let target = p.data.slot ?? (p.data.lane && p.data.lane !== "b_focus" ? appendSlot(p.data.lane, p.data.org) : null);
  if (!target && p.data.lane === "b_focus") {
    // Any focus area: the one with the fewest cards (fills across B6, B7, B8, then B9 …).
    const lane = nextFocusLane(await store.listItems({ week_id: created.value.week_id ?? "" }));
    if (!lane) {
      await store.deleteItem(created.value.id);
      return fail("No room in Focus Areas: every spot is taken. Move one out first.");
    }
    target = LANE_SLOTS[lane].at(-1)!;
  }
  if (target) {
    const placed = await store.moveItem(p.data.sunday, created.value.id, { to: target });
    if (!placed.ok) {
      await store.deleteItem(created.value.id);
      return fail(describeError(placed.error));
    }
  }
  return outcomeFor(store, p.data.sunday, null);
}

/** The last position of a lane: moving there appends, since a move clamps to the end of the lane. */
function appendSlot(lane: "a" | "b_conn", org: z.infer<typeof orgIdSchema>): Slot {
  const target = lane === "a" ? aLaneFor(orgKind(org)) : lane;
  return LANE_SLOTS[target].at(-1)!;
}

const doneInput = z.object({ ...base, id: idSchema, done: z.boolean() });

/** Server action: tick or untick an item in the open week. */
export async function setDoneAction(input: unknown): Promise<WeekActionOutcome> {
  const p = doneInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const store = getStore();
  const blocked = await closedGuard(store, p.data.sunday, p.data.unlocked);
  if (blocked) return fail(blocked);
  const r = await store.updateItem(p.data.id, { status: p.data.done ? "done" : "open" });
  if (!r.ok) return fail(describeError(r.error));
  return outcomeFor(store, p.data.sunday, null);
}

const moveInput = z.object({
  ...base,
  id: idSchema,
  /** A slot, or "C" for no slot; omit to keep the slot. */
  to: z.union([slotSchema, z.literal("C")]).optional(),
  /** Position among the C rows when `to` is "C". */
  index: z.number().int().min(0).optional(),
  done: z.boolean().optional(),
  /** Status-board stage (P4c). */
  stage: itemStageSchema.optional(),
  /** The Scheduled prompt's due date. */
  due_date: isoDateSchema.nullable().optional(),
  /** The Delegated prompt's name. */
  delegated_to: z.string().trim().min(1).max(80).nullable().optional(),
});

/**
 * Server action: one drag on the Weekly Focus board. Moves the row to a position
 * (swapping with the occupant in the same column), to C at an index, and/or
 * marks it done or open. Refuses a drop on a taken position in another column.
 */
export async function moveItemAction(input: unknown): Promise<WeekActionOutcome> {
  const p = moveInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const store = getStore();
  const blocked = await closedGuard(store, p.data.sunday, p.data.unlocked);
  if (blocked) return fail(blocked);
  const { sunday, id, to, index, done, stage, due_date, delegated_to } = p.data;
  const r = await store.moveItem(sunday, id, { to, index, done, stage, due_date, delegated_to });
  if (!r.ok) return fail(describeError(r.error));
  return outcomeFor(store, sunday, null);
}
