import { LANE_NAME, spotName } from "./spot-names";
/**
 * The Weekly Focus board as plain data: which column a row is in, what a drop
 * means, and why a drop is blocked. Pure, so every rule is unit-tested; the
 * store enforces the same rules again (`moveItem`).
 *
 * Columns: A (A1–A2 business, A3–A4 personal), B (B1–B5 connections, then the
 * B6–B14 focus grid, row-major), C (no slot, ordered by rank) and Done. Rank
 * order is the truth and the slot label is derived from it: dropping a card on a
 * position INSERTS it there and the cards below it move down one (so the label
 * of every card that shifts changes). A done row keeps its place in its lane (it
 * still counts as an A item for the weekly signal).
 */
import { laneCapacity, laneOfSlot, LANE_SLOTS, aLaneFor, nextFocusLane } from "@planner/domain/lanes";
import { orgKind } from "@planner/domain/orgs";
import { sortCRows } from "@planner/domain/items";
import { requiredOrgKind } from "@planner/domain/slots";
import { slotSchema, type Item, type Lane, type Slot } from "@planner/domain/types";
import type { ItemMove } from "@planner/domain/week";

export type ColumnId = "A" | "B" | "C" | "done";

const COLUMN_LANE_LIST: Record<"A" | "B", readonly Lane[]> = { A: ["a_pro", "a_personal"], B: ["b_conn", "b_focus1", "b_focus2", "b_focus3"] };

export const COLUMN_LABEL: Record<ColumnId, string> = {
  A: "Top Priorities",
  B: "Most Important Connections",
  C: "Everything Else",
  done: "Done",
};

/** Which column a row sits in: done wins over its slot. */
export function columnOf(item: Pick<Item, "status" | "code">): ColumnId {
  if (item.status === "done") return "done";
  if (item.code === null) return "C";
  return item.code.startsWith("A") ? "A" : "B";
}

// ---------- drop ids ----------

export const slotDropId = (slot: Slot) => `slot:${slot}`;
export const columnDropId = (column: ColumnId) => `col:${column}`;
export const cardDropId = (id: string) => `card:${id}`;

export type DropTarget =
  | { kind: "slot"; slot: Slot }
  | { kind: "column"; column: ColumnId }
  | { kind: "card"; id: string };

export function parseDropId(id: string | null | undefined): DropTarget | null {
  if (!id) return null;
  if (id.startsWith("slot:")) {
    const slot = slotSchema.safeParse(id.slice(5));
    return slot.success ? { kind: "slot", slot: slot.data } : null;
  }
  if (id.startsWith("col:")) {
    const column = id.slice(4);
    return column === "A" || column === "B" || column === "C" || column === "done" ? { kind: "column", column } : null;
  }
  if (id.startsWith("card:")) return { kind: "card", id: id.slice(5) };
  return null;
}

/** Next droppable in keyboard order: down/right = forward, up/left = back. Clamped at the ends. */
export function nextDropId(order: readonly string[], current: string | null, key: string): string | null {
  const forward = key === "ArrowDown" || key === "ArrowRight";
  const back = key === "ArrowUp" || key === "ArrowLeft";
  if (!forward && !back) return null;
  const i = current ? order.indexOf(current) : -1;
  if (i === -1) return order[forward ? 0 : order.length - 1] ?? null;
  return order[Math.min(order.length - 1, Math.max(0, i + (forward ? 1 : -1)))] ?? null;
}

// ---------- capacity ----------

const rowsInLane = (rows: readonly Item[], lane: Lane, exceptId?: string) =>
  rows.filter((r) => r.lane === lane && r.code !== null && r.id !== exceptId);

/** Positions of a lane that no row holds. Done rows hold theirs too. `ignoreId` is the row being moved. */
export function freeSlots(rows: readonly Item[], lane: Lane, ignoreId?: string): Slot[] {
  const held = new Set(rowsInLane(rows, lane, ignoreId).map((r) => r.code));
  return LANE_SLOTS[lane].filter((s) => !held.has(s));
}

/** Rows and capacity of a whole column (A: 4 over two lanes; B: 14 over two lanes). */
export function columnUsage(rows: readonly Item[], column: "A" | "B"): { used: number; capacity: number } {
  const lanes = COLUMN_LANE_LIST[column];
  return {
    used: lanes.reduce((n, lane) => n + rowsInLane(rows, lane).length, 0),
    capacity: lanes.reduce((n, lane) => n + laneCapacity(lane), 0),
  };
}

/** The C rows in board order (done rows are in the Done column). */
/**
 * Everything Else (C), soonest due date first (Nick, 2026-11-29); undated items last.
 * Items due the same day (or undated) keep their manual order.
 */
export function cColumn(rows: readonly Item[]): Item[] {
  const open = sortCRows(rows.filter((r) => r.code === null && r.status !== "done" && r.status !== "dropped"));
  return open
    .map((item, i) => ({ item, i }))
    .sort((a, b) => {
      const da = a.item.due_date ?? "9999-12-31";
      const db = b.item.due_date ?? "9999-12-31";
      return da < db ? -1 : da > db ? 1 : a.i - b.i;
    })
    .map((x) => x.item);
}

/** The Done column: newest completion first. */
export function doneColumn(rows: readonly Item[]): Item[] {
  return rows
    .filter((r) => r.status === "done")
    .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
}

// ---------- what a drop means ----------

export type DropPlan =
  | { ok: true; move: ItemMove }
  /** Dropped where it already is: nothing to do. */
  | { ok: true; move: null }
  | { ok: false; message: string };

const columnName = (c: ColumnId) => (c === "A" ? "A" : c === "B" ? "B" : c === "C" ? "C" : "Done");


/**
 * Turn "card `activeId` dropped on `target`" into a store move, or the reason it
 * is blocked. Blocked drops never reach the store.
 */
/** Top Priorities lanes overflow into C instead of refusing (domain rule in moveItem). */
const isTopLane = (lane: Lane) => lane === "a_pro" || lane === "a_personal";

export function planDrop(rows: readonly Item[], activeId: string, target: DropTarget | null): DropPlan {
  const active = rows.find((r) => r.id === activeId);
  if (!active || !target) return { ok: true, move: null };
  const reopen = active.status === "done" ? { done: false } : {};

  if (target.kind === "slot") {
    const slot = target.slot;
    const { lane } = laneOfSlot(slot);
    if (slot === active.code) return active.status === "done" ? { ok: true, move: { done: false } } : { ok: true, move: null };
    const need = requiredOrgKind(slot);
    if (need && orgKind(active.org) !== need) {
      return { ok: false, message: `${spotName(slot)} only takes ${need} items, and this one is ${orgKind(active.org)}.` };
    }
    if (!isTopLane(lane) && active.lane !== lane && rowsInLane(rows, lane, active.id).length >= laneCapacity(lane)) {
      return { ok: false, message: `No room in ${LANE_NAME[lane]}: all ${laneCapacity(lane)} spots are taken. Move one out first.` };
    }
    // Inserted here; the cards below move down. A full Top Priorities lane pushes its last card to the top of C.
    return { ok: true, move: { to: slot, ...reopen } };
  }

  if (target.kind === "card") {
    // Dropped on a C card: sit just before it.
    const others = cColumn(rows).filter((r) => r.id !== active.id);
    const index = others.findIndex((r) => r.id === target.id);
    if (index < 0) return { ok: true, move: null };
    const current = cColumn(rows).findIndex((r) => r.id === active.id);
    if (active.code === null && active.status !== "done" && current === index) return { ok: true, move: null };
    return { ok: true, move: { to: "C", index, ...reopen } };
  }

  const column = target.column;
  if (column === "done") return active.status === "done" ? { ok: true, move: null } : { ok: true, move: { done: true } };
  if (column === "C") return { ok: true, move: { to: "C", ...reopen } };

  // Dropped on the A or B column itself: the first free position of a lane that suits the card.
  const inColumn = active.lane !== null && COLUMN_LANE_LIST[column].includes(active.lane);
  if (inColumn) return active.status === "done" ? { ok: true, move: { done: false } } : { ok: true, move: null };
  // B: connections first, then the focus area with the fewest cards (fills across: B6, B7, B8, B9 …).
  const focus = nextFocusLane(rows, active.id);
  const lanes: readonly Lane[] = column === "A" ? [aLaneFor(orgKind(active.org))] : focus ? ["b_conn", focus] : ["b_conn"];
  for (const lane of lanes) {
    const free = freeSlots(rows, lane, active.id);
    if (free.length > 0) return { ok: true, move: { to: free[0]!, ...reopen } };
  }
  if (column === "A") {
    // Full: take the last spot; the card there drops to the top of C.
    const lane = lanes[0]!;
    return { ok: true, move: { to: LANE_SLOTS[lane][laneCapacity(lane) - 1]!, ...reopen } };
  }
  const { capacity } = columnUsage(rows, "B");
  return { ok: false, message: `${columnName(column)} is full (${capacity} of ${capacity} positions in use). Move something out first.` };
}
