import { spotName } from "@/features/week/spot-names";
/**
 * Calendar views (DIRECTIVES §3b, P9) as plain data. Pure, so it is unit-tested.
 *
 * - Shows items that have a `due_date`, except dropped ones, and only the current
 *   row of a carried task (the old rows stay in their closed weeks as history).
 * - Within a day, items sort A1…A4, then B1…B14, then C (by their C rank).
 * - Reordering within a day writes through the SAME rank mechanism as the Weekly
 *   Focus board (`moveItem`): the dragged item takes the lane position (or C index)
 *   of the item it is dropped on, so the board and the calendar always agree and
 *   the slot labels renumber the same way. Items in different tiers can't pass each
 *   other, both must be planned into the same week, and an ended week is read only.
 */
import { addDays, compareDates, sundayOf, type IsoDate } from "@planner/domain/dates";
import { currentRows, sortCRows } from "@planner/domain/items";
import { orgKind } from "@planner/domain/orgs";
import { requiredOrgKind } from "@planner/domain/slots";
import { priorityOrder } from "@planner/domain/stages";
import type { Item, Week } from "@planner/domain/types";
import type { ItemMove } from "@planner/domain/week";

export type CalendarMode = "month" | "week" | "day";

/** Items the calendar shows: dated, not dropped, current rows only. */
export function calendarItems(items: readonly Item[]): Item[] {
  return currentRows(items).filter((i) => i.due_date !== null && i.status !== "dropped");
}

/** One day's items in priority order. */
export function itemsOn(items: readonly Item[], date: IsoDate): Item[] {
  return priorityOrder(items.filter((i) => i.due_date === date));
}

/** The Sunday-start weeks (7 dates each) covering the month of `anchor`. */
export function monthGrid(anchor: IsoDate): IsoDate[][] {
  const first = `${anchor.slice(0, 7)}-01`;
  const month = anchor.slice(5, 7);
  const rows: IsoDate[][] = [];
  let start = sundayOf(first);
  while (rows.length === 0 || start.slice(5, 7) === month) {
    rows.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
    start = addDays(start, 7);
  }
  return rows;
}

/** Move the anchor by one month, week or day. */
export function shift(mode: CalendarMode, anchor: IsoDate, dir: 1 | -1): IsoDate {
  if (mode === "day") return addDays(anchor, dir);
  if (mode === "week") return addDays(anchor, 7 * dir);
  const y = Number(anchor.slice(0, 4));
  const m = Number(anchor.slice(5, 7)) - 1 + dir;
  const ny = y + Math.floor(m / 12);
  const nm = ((m % 12) + 12) % 12;
  return `${String(ny).padStart(4, "0")}-${String(nm + 1).padStart(2, "0")}-01`;
}

/** Drop target id for a whole day in the calendar. */
export const dayDropId = (date: IsoDate) => `day:${date}`;

/**
 * Dragging to another day changes the due date (Nick, 2026-11-29). Returns the new date when
 * `activeId` lands on a day cell, or on a card due another day; null when it's a reorder or nothing.
 */
export function plannedNewDate(rows: readonly Item[], activeId: string, overId: string | null): IsoDate | null {
  const active = rows.find((r) => r.id === activeId);
  if (!active || !overId) return null;
  const date = overId.startsWith("day:") ? overId.slice(4) : rows.find((r) => r.id === overId)?.due_date ?? null;
  return date && date !== active.due_date ? date : null;
}

const tier = (i: Pick<Item, "code">) => (i.code === null ? "C" : i.code[0]!);

export type CalendarDrop =
  | { ok: true; sunday: string; move: ItemMove | null }
  | { ok: false; message: string };

/**
 * "Item `activeId` dropped on item `overId`" in the week or day view. Returns the
 * week (by its Sunday) and the store move, or why it isn't allowed.
 */
export function planCalendarDrop(
  rows: readonly Item[],
  weeks: readonly Week[],
  activeId: string,
  overId: string | null,
  today: IsoDate,
): CalendarDrop {
  const active = rows.find((r) => r.id === activeId);
  const over = overId ? rows.find((r) => r.id === overId) : undefined;
  if (!active || !over || over.id === active.id) return { ok: true, sunday: "", move: null };
  if (active.due_date !== over.due_date) {
    return { ok: false, message: "Reorder within a day. To move it to another day, change its due date." };
  }
  if (tier(active) !== tier(over)) return { ok: false, message: "Within a day, A stays before B and B before C." };
  if (active.week_id === null || active.week_id !== over.week_id) {
    return { ok: false, message: "Only items planned into the same week can be reordered against each other." };
  }
  const week = weeks.find((w) => w.id === active.week_id);
  if (!week) return { ok: false, message: "That week no longer exists." };
  if (compareDates(week.end_date, today) < 0) {
    return { ok: false, message: "That week has ended. Use “Edit this week” on Weekly Focus to change it." };
  }
  const weekRows = rows.filter((r) => r.week_id === week.id);
  if (over.code !== null) {
    if (over.code === active.code) return { ok: true, sunday: week.start_date, move: null };
    const need = requiredOrgKind(over.code);
    if (need && orgKind(active.org) !== need) {
      return { ok: false, message: `${spotName(over.code)} only takes ${need} items, and this one is ${orgKind(active.org)}.` };
    }
    return { ok: true, sunday: week.start_date, move: { to: over.code } };
  }
  const others = sortCRows(weekRows.filter((r) => r.code === null && r.id !== active.id));
  const index = others.findIndex((r) => r.id === over.id);
  return index < 0 ? { ok: true, sunday: week.start_date, move: null } : { ok: true, sunday: week.start_date, move: { to: "C", index } };
}
