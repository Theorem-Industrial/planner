/**
 * Item lifecycle (ARCHITECTURE §1): create, edit, status, due date moves,
 * and applying priority changes from the slot rules. Every function returns a
 * new item plus the ItemEvents it caused; inputs are never mutated.
 *
 * Moves: pushing `due_date` later increments `move_count`. Setting a first
 * date, pulling it earlier or clearing it doesn't count.
 */
import { compareDates } from "./dates";
import { itemEvent, type DomainContext } from "./events";
import type { OrgId } from "./orgs";
import type { PriorityChange } from "./slots";
import type { Item, ItemEvent, ItemStatus, Priority } from "./types";

export type ItemUpdate = { item: Item; events: ItemEvent[] };

export type NewItem = {
  title: string;
  org: OrgId;
  sub?: string;
  notes?: string;
  /** Subcategory id; the caller checks it against the settings list. */
  category?: string | null;
  /** Defaults to C. A and B normally come from assigning a slot. */
  priority?: Priority;
  due_date?: string | null;
};

/** A new open item with `move_count` 0, plus its `created` event. */
export function createItem(input: NewItem, ctx: DomainContext): ItemUpdate {
  const item: Item = {
    id: ctx.newId(),
    title: input.title.trim(),
    sub: (input.sub ?? "").trim(),
    notes: input.notes ?? "",
    org: input.org,
    priority: input.priority ?? "C",
    due_date: input.due_date ?? null,
    status: "open",
    move_count: 0,
    created_at: ctx.now,
    updated_at: ctx.now,
    completed_at: null,
    week_id: null,
    code: null,
    carried_from: null,
    carried_weeks: 0,
    key_result_id: null,
    rank: null,
    lane: null,
    category: input.category ?? null,
  };
  return { item, events: [itemEvent(ctx, item.id, "created", null, item.priority)] };
}

/**
 * Set or clear the due date.
 * - Later than the current date → `move_count + 1`, `due_moved` event.
 * - Earlier, first set, or cleared → `move_count` unchanged, `due_changed` event.
 * - Same date → no change, no event.
 */
export function setDueDate(item: Item, date: string | null, ctx: DomainContext): ItemUpdate {
  const from = item.due_date;
  if (from === date) return { item, events: [] };

  const later = from !== null && date !== null && compareDates(date, from) > 0;
  return {
    item: {
      ...item,
      due_date: date,
      move_count: later ? item.move_count + 1 : item.move_count,
      updated_at: ctx.now,
    },
    events: [itemEvent(ctx, item.id, later ? "due_moved" : "due_changed", from, date)],
  };
}

/**
 * Change status. `completed_at` is set when an item becomes done and cleared
 * when it leaves done. Same status → no change, no event.
 * Slot assignments are untouched: a done item stays on its week as history.
 */
export function setStatus(item: Item, status: ItemStatus, ctx: DomainContext): ItemUpdate {
  if (item.status === status) return { item, events: [] };
  return {
    item: {
      ...item,
      status,
      completed_at: status === "done" ? ctx.now : null,
      updated_at: ctx.now,
    },
    events: [itemEvent(ctx, item.id, "status_changed", item.status, status)],
  };
}

export type ItemEdit = { title?: string; sub?: string; notes?: string; org?: OrgId; category?: string | null };

/**
 * Edit title, sub line, notes or org. These have no event kind, so no events.
 * Changing the org of an item in an A slot can break the business/personal
 * rule: the caller re-checks with `checkSlot` before saving.
 */
export function editItem(item: Item, edit: ItemEdit, ctx: DomainContext): ItemUpdate {
  const next: Item = {
    ...item,
    title: edit.title !== undefined ? edit.title.trim() : item.title,
    sub: edit.sub !== undefined ? edit.sub.trim() : item.sub,
    notes: edit.notes ?? item.notes,
    org: edit.org ?? item.org,
    category: edit.category !== undefined ? edit.category : item.category,
  };
  if (
    next.title === item.title &&
    next.sub === item.sub &&
    next.notes === item.notes &&
    next.org === item.org &&
    next.category === item.category
  ) {
    return { item, events: [] };
  }
  return { item: { ...next, updated_at: ctx.now }, events: [] };
}

/** Apply slot-rule priority changes to the item list, with a `priority_changed` event each. */
export function applyPriorityChanges(
  items: readonly Item[],
  changes: readonly PriorityChange[],
  ctx: DomainContext,
): { items: Item[]; events: ItemEvent[] } {
  const events: ItemEvent[] = [];
  const next = items.map((item) => {
    const change = changes.find((c) => c.item_id === item.id);
    if (!change || item.priority === change.to) return item;
    events.push(itemEvent(ctx, item.id, "priority_changed", item.priority, change.to));
    return { ...item, priority: change.to, updated_at: ctx.now };
  });
  return { items: next, events };
}

/**
 * The rows that stand for work still to do across all weeks: every row except
 * the old rows that a newer carried row has replaced. Carry-over leaves the old
 * row open in its closed week (history), so a cross-week list must hide it or
 * the same task would show once per week it was carried.
 */
export function currentRows(items: readonly Item[]): Item[] {
  const replaced = new Set(items.map((i) => i.carried_from).filter((id): id is string => id !== null));
  return items.filter((i) => !replaced.has(i.id));
}

/**
 * C rows in board order: manually ranked rows first (1 = top), then unranked rows
 * in their given order. Does not mutate; the sort is stable.
 */
export function sortCRows<T extends Pick<Item, "rank">>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || 0);
}
