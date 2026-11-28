/**
 * The Weekly Focus STATUS board (P4c) as plain data: To do | Scheduled | Delegated |
 * In Progress | Done. Pure, so every rule is unit-tested; the store enforces them again.
 *
 * - Dragging ACROSS columns changes the stage (Done marks it done; any other column
 *   reopens a done card). Scheduled asks for a due date and Delegated for a name, so
 *   those drops come back as a prompt to fill in before anything is saved.
 * - Dragging WITHIN a column reprioritizes: cards in a column are in priority order
 *   (A1…A4, B1…B14, C), and dropping a card on another one takes that card's place,
 *   so the labels renumber exactly as on the priority plan (moving B9 above B8 makes it B8).
 */
import { laneCapacity, laneOfSlot } from "@planner/domain/lanes";
import { sortCRows } from "@planner/domain/items";
import { orgKind } from "@planner/domain/orgs";
import { requiredOrgKind } from "@planner/domain/slots";
import { BOARD_COLUMNS, boardColumnOf, priorityOrder, type BoardColumn } from "@planner/domain/stages";
import type { Item, Priority } from "@planner/domain/types";
import type { ItemMove } from "@planner/domain/week";

export type StatusTarget = { kind: "column"; column: BoardColumn } | { kind: "card"; id: string };

export const statusColumnId = (c: BoardColumn) => `scol:${c}`;
/** The iPhone column picker's segments are drop targets too: drop a card on "Done" to finish it. */
export const statusPickerId = (c: BoardColumn) => `spick:${c}`;
export const statusCardId = (id: string) => `scard:${id}`;

export function parseStatusId(id: string | null | undefined): StatusTarget | null {
  if (!id) return null;
  if (id.startsWith("scol:") || id.startsWith("spick:")) {
    const c = id.slice(id.indexOf(":") + 1) as BoardColumn;
    return (BOARD_COLUMNS as readonly string[]).includes(c) ? { kind: "column", column: c } : null;
  }
  if (id.startsWith("scard:")) return { kind: "card", id: id.slice(6) };
  return null;
}

/** The cards of one column, in priority order (Done: newest completion first). */
export function columnCards(rows: readonly Item[], column: BoardColumn): Item[] {
  const own = rows.filter((r) => boardColumnOf(r) === column);
  if (column === "done") return [...own].sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
  return priorityOrder(own);
}

export type Prompt = { kind: "due_date"; current: string | null } | { kind: "delegate"; current: string | null };

export type StatusPlan =
  | { ok: true; move: ItemMove | null }
  /** Needs an answer first (a due date or a name); `move` is completed with it. */
  | { ok: true; move: ItemMove; prompt: Prompt }
  | { ok: false; message: string };

const NOTHING: StatusPlan = { ok: true, move: null };

function toColumn(active: Item, column: BoardColumn): StatusPlan {
  const from = boardColumnOf(active);
  if (from === column) return NOTHING;
  if (column === "done") return { ok: true, move: { done: true } };
  if (column === "scheduled") return { ok: true, move: { stage: "scheduled" }, prompt: { kind: "due_date", current: active.due_date } };
  if (column === "delegated") return { ok: true, move: { stage: "delegated" }, prompt: { kind: "delegate", current: active.delegated_to } };
  return { ok: true, move: { stage: column } };
}

const LANE_NAME = {
  a_pro: "the business positions (A1–A2)",
  a_personal: "the personal positions (A3–A4)",
  b_conn: "the connections (B1–B5)",
  b_focus: "the focus grid (B6–B14)",
} as const;

/** "Card `activeId` dropped on `target`" → a store move, a prompt, or why it is blocked. */
export function planStatusDrop(rows: readonly Item[], activeId: string, target: StatusTarget | null): StatusPlan {
  const active = rows.find((r) => r.id === activeId);
  if (!active || !target) return NOTHING;
  if (target.kind === "column") return toColumn(active, target.column);

  const over = rows.find((r) => r.id === target.id);
  if (!over || over.id === active.id) return NOTHING;
  const column = boardColumnOf(over);
  if (column === null) return NOTHING;
  if (column !== boardColumnOf(active)) return toColumn(active, column);
  if (column === "done") return NOTHING; // Done is ordered by completion, not by priority

  // Same column: take the other card's priority position.
  if (over.code !== null) {
    if (over.code === active.code) return NOTHING;
    const need = requiredOrgKind(over.code);
    if (need && orgKind(active.org) !== need) {
      return { ok: false, message: `${over.code} only takes ${need} items, and this one is ${orgKind(active.org)}.` };
    }
    const { lane } = laneOfSlot(over.code);
    const inLane = rows.filter((r) => r.lane === lane && r.code !== null && r.id !== active.id).length;
    if (active.lane !== lane && inLane >= laneCapacity(lane)) {
      return { ok: false, message: `No room in ${LANE_NAME[lane]}: all ${laneCapacity(lane)} are taken. Move one out first.` };
    }
    return { ok: true, move: { to: over.code } };
  }
  const others = sortCRows(rows.filter((r) => r.code === null && r.id !== active.id));
  const index = others.findIndex((r) => r.id === over.id);
  return index < 0 ? NOTHING : { ok: true, move: { to: "C", index } };
}

/** Keyboard drop order: each column's zone followed by its cards, left to right. */
export function statusDropOrder(rows: readonly Item[]): string[] {
  return BOARD_COLUMNS.flatMap((c) => [statusColumnId(c), ...columnCards(rows, c).map((r) => statusCardId(r.id))]);
}

/** Tier for the A/B/C filter chips. */
export const tierOf = (item: Pick<Item, "code">): Priority =>
  item.code === null ? "C" : item.code.startsWith("A") ? "A" : "B";
