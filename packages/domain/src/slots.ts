/**
 * Week slot rules (ARCHITECTURE §1). Pure functions over one week's slot
 * assignments plus the items they point at.
 *
 * - A1–A2 hold business items, A3–A4 personal items.
 * - B1–B5 are the 5 connections and B6–B14 the 3 × 3 focus grid, ranked row-major
 *   (B6 B7 B8 / B9 B10 B11 / B12 B13 B14; a focus area is a column). Connections are ordinary items: the
 *   person is the title and the ask is the sub line. Any open item fits any B slot.
 * - One slot per item per week: assigning moves it out of its old slot.
 * - Whatever loses its slot (displaced or cleared) becomes C.
 * - Priority follows the slot.
 *
 * Rule violations return a typed `SlotError`; nothing here throws for them.
 */
import { orgKind, type OrgKind } from "./orgs";
import { err, ok, type Result } from "./result";
import {
  A_SLOTS,
  type FocusAreaPosition,
  type Item,
  type Priority,
  type Slot,
  type SlotAssignment,
} from "./types";

// ---------- slot classification ----------

export const BUSINESS_A_SLOTS = ["A1", "A2"] as const satisfies readonly Slot[];
export const PERSONAL_A_SLOTS = ["A3", "A4"] as const satisfies readonly Slot[];
export const CONNECTION_SLOTS = ["B1", "B2", "B3", "B4", "B5"] as const satisfies readonly Slot[];
export const FOCUS_SLOTS = [
  "B6", "B7", "B8", "B9", "B10", "B11", "B12", "B13", "B14",
] as const satisfies readonly Slot[];

export type ASlot = (typeof A_SLOTS)[number];
export type FocusSlot = (typeof FOCUS_SLOTS)[number];
export type ConnectionSlot = (typeof CONNECTION_SLOTS)[number];

export function isASlot(slot: Slot): slot is ASlot {
  return (A_SLOTS as readonly Slot[]).includes(slot);
}

export function isFocusSlot(slot: Slot): slot is FocusSlot {
  return (FOCUS_SLOTS as readonly Slot[]).includes(slot);
}

export function isConnectionSlot(slot: Slot): slot is ConnectionSlot {
  return (CONNECTION_SLOTS as readonly Slot[]).includes(slot);
}

/** The org kind an A slot requires, or null for slots without an org rule. */
export function requiredOrgKind(slot: Slot): OrgKind | null {
  if ((BUSINESS_A_SLOTS as readonly Slot[]).includes(slot)) return "business";
  if ((PERSONAL_A_SLOTS as readonly Slot[]).includes(slot)) return "personal";
  return null;
}

/**
 * The focus grid is 3 × 3 and ranks ROW-MAJOR: B6 B7 B8 / B9 B10 B11 / B12 B13 B14. A focus
 * area is a COLUMN of that grid, so the top row outranks the rows below it whatever the column.
 */
export const FOCUS_GRID_COLUMNS = 3;

/** Focus area (1–3: the grid column) a B6–B14 slot sits in, or null for any other slot. */
export function focusAreaFor(slot: Slot): FocusAreaPosition | null {
  const i = (FOCUS_SLOTS as readonly Slot[]).indexOf(slot);
  if (i < 0) return null;
  return ((i % FOCUS_GRID_COLUMNS) + 1) as FocusAreaPosition;
}

/** The three B slots in focus area 1–3: that grid column, top to bottom (area 1: B6, B9, B12). */
export function slotsForFocusArea(position: FocusAreaPosition): FocusSlot[] {
  // Same as the lane b_focus{position}: each area is a column of the grid, top to bottom.
  return [0, 1, 2].map((row) => FOCUS_SLOTS[row * FOCUS_GRID_COLUMNS + position - 1]!);
}

/** The grid rows, top to bottom, each left to right: [[B6, B7, B8], [B9, B10, B11], [B12, B13, B14]]. */
export function focusGridRows(): FocusSlot[][] {
  return [0, 1, 2].map((row) => FOCUS_SLOTS.slice(row * FOCUS_GRID_COLUMNS, (row + 1) * FOCUS_GRID_COLUMNS));
}

// ---------- priority ----------

/**
 * Priority follows the slot: A slot → A, B slot → B, no slot → C.
 * (B1–B5 connections are ordinary items and map to B like every other B slot.)
 */
export function priorityFor(slot: Slot | null | undefined): Priority {
  if (slot == null) return "C";
  return isASlot(slot) ? "A" : "B";
}

// ---------- state, changes, errors ----------

/** One week's slot state. Assignments for other weeks are passed through untouched. */
export type WeekSlotState = {
  start_date: string;
  assignments: readonly SlotAssignment[];
  items: readonly Item[];
};

export type PriorityChange = { item_id: string; from: Priority; to: Priority };

export type SlotChange = {
  /** The full assignment list after the change (same shape as the input). */
  assignments: SlotAssignment[];
  /** Items whose priority must change. */
  priorityChanges: PriorityChange[];
  /** The id that was pushed out of the target slot, if any. */
  displaced: string | null;
  /** The slot the assigned id came from this week, if it moved. */
  movedFrom: Slot | null;
};

export type SlotError =
  | { code: "not_found"; id: string }
  | { code: "item_not_open"; item_id: string; status: Item["status"] }
  | {
      code: "wrong_org_kind";
      slot: Slot;
      item_id: string;
      required: OrgKind;
      actual: OrgKind;
    };

export type SlotResult = Result<SlotChange, SlotError>;

// ---------- lookups ----------

function inWeek(state: WeekSlotState): SlotAssignment[] {
  return state.assignments.filter((a) => a.start_date === state.start_date);
}

/** The slot an item holds this week, or null. */
export function slotOf(state: Pick<WeekSlotState, "start_date" | "assignments">, id: string): Slot | null {
  return (
    state.assignments.find((a) => a.start_date === state.start_date && a.item_id === id)?.slot ?? null
  );
}

/** Who holds a slot this week, or null when it's empty. */
export function occupantOf(
  state: Pick<WeekSlotState, "start_date" | "assignments">,
  slot: Slot,
): string | null {
  return (
    state.assignments.find((a) => a.start_date === state.start_date && a.slot === slot)?.item_id ?? null
  );
}

function priorityChangeTo(state: WeekSlotState, id: string, to: Priority): PriorityChange[] {
  const item = state.items.find((i) => i.id === id);
  if (!item || item.priority === to) return [];
  return [{ item_id: id, from: item.priority, to }];
}

// ---------- rules ----------

/** Check whether `id` may go into `slot`, without changing anything. */
export function checkSlot(state: WeekSlotState, slot: Slot, id: string): SlotError | null {
  const item = state.items.find((i) => i.id === id);
  if (!item) return { code: "not_found", id };
  if (item.status !== "open") return { code: "item_not_open", item_id: id, status: item.status };

  const required = requiredOrgKind(slot);
  const actual = orgKind(item.org);
  if (required && required !== actual) {
    return { code: "wrong_org_kind", slot, item_id: id, required, actual };
  }
  return null;
}

/**
 * Put the item `id` into `slot` for the week.
 * - If `id` already holds another slot this week, it moves.
 * - If `slot` is taken by someone else, they're displaced and become C.
 * - The assigned item takes the slot's priority.
 * Assigning an id to the slot it already holds is a no-op.
 */
export function assignSlot(state: WeekSlotState, slot: Slot, id: string): SlotResult {
  const error = checkSlot(state, slot, id);
  if (error) return err(error);

  const week = inWeek(state);
  const current = week.find((a) => a.item_id === id);
  if (current?.slot === slot) {
    return ok({
      assignments: [...state.assignments],
      priorityChanges: priorityChangeTo(state, id, priorityFor(slot)),
      displaced: null,
      movedFrom: null,
    });
  }

  const occupant = week.find((a) => a.slot === slot)?.item_id ?? null;
  const assignments = state.assignments.filter(
    (a) => a.start_date !== state.start_date || (a.slot !== slot && a.item_id !== id),
  );
  assignments.push({ start_date: state.start_date, slot, item_id: id, carried: false });

  return ok({
    assignments,
    priorityChanges: [
      ...(occupant ? priorityChangeTo(state, occupant, "C") : []),
      ...priorityChangeTo(state, id, priorityFor(slot)),
    ],
    displaced: occupant,
    movedFrom: current?.slot ?? null,
  });
}

/**
 * Empty `slot` for the week. Whatever was there becomes C.
 * Clearing an empty slot succeeds and changes nothing.
 */
export function clearSlot(state: WeekSlotState, slot: Slot): SlotResult {
  const occupant = occupantOf(state, slot);
  const assignments = state.assignments.filter(
    (a) => a.start_date !== state.start_date || a.slot !== slot,
  );
  return ok({
    assignments,
    priorityChanges: occupant ? priorityChangeTo(state, occupant, "C") : [],
    displaced: null,
    movedFrom: null,
  });
}
