/**
 * The Weekly Focus board as plain data: which column a row is in, what a drop
 * means, and why a drop is blocked. Pure, so every rule is unit-tested; the
 * store enforces the same rules again (`moveItem`).
 *
 * Columns: A (A1–A4, four positions), B (B1–B5 connections then B6–B14 focus
 * areas, fourteen positions), C (no slot, ordered by rank) and Done. A row's
 * position in A or B IS its slot, so dragging a card to another position is
 * reprioritising it. A done row keeps its slot (it still counts as an A item
 * for the weekly signal), so its position stays taken.
 */
import { orgKind } from "@planner/domain/orgs";
import { sortCRows } from "@planner/domain/items";
import { A_SLOTS, B_SLOTS, slotSchema, type Item, type Slot } from "@planner/domain/types";
import type { ItemMove } from "@planner/domain/week";

export type ColumnId = "A" | "B" | "C" | "done";

export const COLUMN_SLOTS: Record<"A" | "B", readonly Slot[]> = { A: A_SLOTS, B: B_SLOTS };

export const COLUMN_LABEL: Record<ColumnId, string> = {
  A: "A · Top priorities",
  B: "B · Connections and focus areas",
  C: "C · Everything else",
  done: "Done",
};

/** Which column a row sits in: done wins over its slot. */
export function columnOf(item: Pick<Item, "status" | "code">): ColumnId {
  if (item.status === "done") return "done";
  if (item.code === null) return "C";
  return item.code.startsWith("A") ? "A" : "B";
}

const tierOf = (slot: Slot): "A" | "B" => (slot.startsWith("A") ? "A" : "B");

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

/** Positions of a column that no row holds. Done rows hold theirs too. `ignoreId` is the row being moved. */
export function freeSlots(rows: readonly Item[], column: "A" | "B", ignoreId?: string): Slot[] {
  const held = new Set(rows.filter((r) => r.id !== ignoreId && r.code !== null).map((r) => r.code));
  return COLUMN_SLOTS[column].filter((s) => !held.has(s));
}

export function columnUsage(rows: readonly Item[], column: "A" | "B"): { used: number; capacity: number } {
  const slots = COLUMN_SLOTS[column];
  return { used: rows.filter((r) => r.code !== null && slots.includes(r.code)).length, capacity: slots.length };
}

/** The C rows in board order (done rows are in the Done column). */
export function cColumn(rows: readonly Item[]): Item[] {
  return sortCRows(rows.filter((r) => r.code === null && r.status !== "done" && r.status !== "dropped"));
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
export function planDrop(rows: readonly Item[], activeId: string, target: DropTarget | null): DropPlan {
  const active = rows.find((r) => r.id === activeId);
  if (!active || !target) return { ok: true, move: null };
  const reopen = active.status === "done" ? { done: false } : {};

  if (target.kind === "slot") {
    const slot = target.slot;
    if (slot === active.code) return active.status === "done" ? { ok: true, move: { done: false } } : { ok: true, move: null };
    const holder = rows.find((r) => r.id !== active.id && r.code === slot);
    if (!holder) return { ok: true, move: { to: slot, ...reopen } };
    if (holder.status === "done") {
      return { ok: false, message: `${slot} is held by a finished item, so it can't be swapped. Reopen that one first.` };
    }
    if (active.code !== null && active.status !== "done" && tierOf(active.code) === tierOf(slot)) {
      return { ok: true, move: { to: slot } }; // swap inside the column
    }
    return {
      ok: false,
      message: `${slot} is taken by "${holder.title}". Drop on the column to use a free slot, or move that one first.`,
    };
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

  // Dropped on the A or B column itself: use a free position in it.
  if (active.status !== "done" && active.code !== null && columnOf(active) === column) return { ok: true, move: null };
  if (active.status === "done" && active.code !== null && columnOf({ status: "open", code: active.code }) === column) {
    return { ok: true, move: { done: false } }; // reopen in place
  }
  const free = freeSlots(rows, column, active.id);
  if (free.length === 0) {
    const { capacity } = columnUsage(rows, column);
    return { ok: false, message: `${columnName(column)} is full (${capacity} of ${capacity} positions in use). Move something out first.` };
  }
  let usable = free;
  if (column === "A") {
    const kind = orgKind(active.org);
    usable = free.filter((s) => (kind === "business" ? s === "A1" || s === "A2" : s === "A3" || s === "A4"));
    if (usable.length === 0) {
      return {
        ok: false,
        message: `No free ${kind} position in A (${kind === "business" ? "A1–A2" : "A3–A4"}). Move something out first.`,
      };
    }
  }
  return { ok: true, move: { to: usable[0]!, ...reopen } };
}
