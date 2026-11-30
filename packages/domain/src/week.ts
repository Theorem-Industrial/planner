/**
 * Week lifecycle (DIRECTIVES §4): starting a week with carry-over, renaming
 * focus areas, and slot writes that emit ItemEvents.
 *
 * Items belong to a week (`week_id`) and hold their own slot (`code`). Slot
 * assignments are a read model derived from items (`assignmentsOf`).
 *
 * Carry-over preserves history. When a week is started, every open slotted
 * item of the latest earlier week gets a NEW row in the new week: same slot
 * (or C when it no longer fits),
 * `carried_from` = the old row's id, `carried_weeks` + 1. The old rows are
 * never touched, so a closed week's contents and signal never change. Carry-over
 * runs once, when the week is created; after that carried rows are ordinary
 * rows that can be reassigned, cleared (→ C) or edited, and `startWeek` on an
 * existing week adds nothing.
 */
import { compareDates, weekEnd, weekday } from "./dates";
import { itemEvent, type DomainContext } from "./events";
import { laneCapacity, laneOfSlot, placement, slotAt } from "./lanes";
import { applyPriorityChanges, setStage, setStatus, sortCRows, type StageError } from "./items";
import { err, ok, type Result } from "./result";
import {
  assignSlot,
  checkSlot,
  clearSlot,
  priorityFor,
  type SlotChange,
  type SlotError,
} from "./slots";
import type { FocusAreaPosition, Item, ItemEvent, ItemStage, Lane, Slot, SlotAssignment, Week } from "./types";

/** Everything the week rules read and write. */
export type PlannerState = {
  weeks: readonly Week[];
  items: readonly Item[];
};

/** The full state after a change (so it can be fed straight back in) plus its events. */
export type PlannerUpdate = {
  weeks: Week[];
  items: Item[];
  events: ItemEvent[];
};

// ---------- derived assignments ----------

/**
 * The slot assignments of every week, derived from items: an item holds a slot
 * when it has a week and a code. `carried` is true for rows carried over.
 */
export function assignmentsOf(state: PlannerState): SlotAssignment[] {
  const startById = new Map(state.weeks.map((w) => [w.id, w.start_date]));
  const out: SlotAssignment[] = [];
  for (const item of state.items) {
    if (item.week_id === null || item.code === null) continue;
    const start_date = startById.get(item.week_id);
    if (start_date === undefined) continue;
    out.push({ start_date, slot: item.code, item_id: item.id, carried: item.carried_from !== null });
  }
  return out;
}

/** One week's assignments, or [] when the week isn't in `state`. */
export function weekAssignments(state: PlannerState, start_date: string): SlotAssignment[] {
  return assignmentsOf(state).filter((a) => a.start_date === start_date);
}

// ---------- startWeek ----------

export type StartWeekResult = PlannerUpdate & {
  /** False when the week already existed; the state is then returned unchanged. */
  created: boolean;
  /** The Sunday carried from, or null when there was no earlier week. */
  carriedFrom: string | null;
  /** The new rows created in the new week by carry-over. */
  carried: Item[];
};

export type StartWeekError = { code: "not_a_sunday"; date: string };

/** The latest existing week strictly before `sunday`, or null. */
export function previousWeek(weeks: readonly Week[], sunday: string): Week | null {
  let best: Week | null = null;
  for (const w of weeks) {
    if (compareDates(w.start_date, sunday) >= 0) continue;
    if (!best || compareDates(w.start_date, best.start_date) > 0) best = w;
  }
  return best;
}

/**
 * Create the week starting `sunday`, carrying over from the latest earlier week.
 * If the week already exists, nothing changes (`created: false`).
 *
 * Only open items that still hold a slot are carried. An open item whose org no
 * longer fits its A slot is carried as a C item (no slot, `carried_from` set); its
 * old row is left as it was.
 */
export function startWeek(
  prev: PlannerState,
  sunday: string,
  ctx: DomainContext,
): Result<StartWeekResult, StartWeekError> {
  if (weekday(sunday) !== 7) return err({ code: "not_a_sunday", date: sunday });

  const unchanged = {
    weeks: [...prev.weeks],
    items: [...prev.items],
    events: [],
  };
  if (prev.weeks.some((w) => w.start_date === sunday)) {
    return ok({ ...unchanged, created: false, carriedFrom: null, carried: [] });
  }

  const source = previousWeek(prev.weeks, sunday);
  const week: Week = {
    id: ctx.newId(),
    start_date: sunday,
    end_date: weekEnd(sunday),
    focus_areas: source ? source.focus_areas.map((f) => ({ ...f })) : [],
  };

  const carried: Item[] = [];
  const events: ItemEvent[] = [];
  if (source) {
    const slotState = { start_date: source.start_date, assignments: assignmentsOf(prev), items: prev.items };
    for (const old of prev.items) {
      if (old.week_id !== source.id || old.code === null || old.status !== "open") continue;
      const fits = checkSlot(slotState, old.code, old.id) === null;
      const row: Item = {
        ...old,
        id: ctx.newId(),
        week_id: week.id,
        ...placement(fits ? old.code : null),
        priority: fits ? priorityFor(old.code) : "C",
        carried_from: old.id,
        carried_weeks: old.carried_weeks + 1,
        status: "open",
        completed_at: null,
        created_at: ctx.now,
        updated_at: ctx.now,
      };
      carried.push(row);
      events.push(itemEvent(ctx, row.id, "created", null, row.priority));
    }
  }

  return ok({
    weeks: [...prev.weeks, week],
    items: [...prev.items, ...carried],
    events,
    created: true,
    carriedFrom: source?.start_date ?? null,
    carried,
  });
}

// ---------- focus areas ----------

/**
 * Rename focus area F1–F3 on a week. An empty or null name removes it.
 * Renaming a carried name only changes this week.
 */
export function renameFocusArea(
  week: Week,
  position: FocusAreaPosition,
  name: string | null,
): Week {
  const trimmed = name?.trim() ?? "";
  const others = week.focus_areas.filter((f) => f.position !== position);
  const focus_areas = trimmed ? [...others, { position, name: trimmed }] : others;
  focus_areas.sort((a, b) => a.position - b.position);
  return { ...week, focus_areas };
}

// ---------- slot writes with events ----------

export type WeekWriteError =
  | SlotError
  | { code: "week_not_found"; start_date: string }
  | { code: "item_in_other_week"; item_id: string; week_id: string };

/**
 * Write the result of a slot change back onto items: every item of the week
 * (and the item being assigned) takes the slot the change gives it, or none.
 * Items of other weeks are never touched.
 */
function applySlotChange(
  state: PlannerState,
  week: Week,
  change: SlotChange,
  assignedId: string | null,
  slotEvents: Array<[id: string, from: Slot | null, to: Slot | null]>,
  ctx: DomainContext,
): PlannerUpdate {
  const slotOfId = new Map(
    change.assignments.filter((a) => a.start_date === week.start_date).map((a) => [a.item_id, a.slot]),
  );
  const items = state.items.map((item) => {
    if (item.week_id !== week.id && item.id !== assignedId) return item;
    const code = slotOfId.get(item.id) ?? null;
    if (item.week_id === week.id && item.code === code) return item;
    return { ...item, week_id: week.id, ...placement(code), updated_at: ctx.now };
  });
  const events = slotEvents.map(([id, from, to]) => itemEvent(ctx, id, "slot_changed", from, to));
  const applied = applyPriorityChanges(items, change.priorityChanges, ctx);
  return {
    weeks: [...state.weeks],
    items: applied.items,
    events: [...events, ...applied.events],
  };
}

/**
 * Put item `id` into `slot` on the week starting `sunday` (see `assignSlot`),
 * apply the priority changes and emit `slot_changed` / `priority_changed`
 * events. An item that belongs to another week can't be assigned here (carry-over
 * makes a new row for it); an item with no week joins this week.
 */
export function assignToSlot(
  state: PlannerState,
  sunday: string,
  slot: Slot,
  id: string,
  ctx: DomainContext,
): Result<PlannerUpdate, WeekWriteError> {
  const week = state.weeks.find((w) => w.start_date === sunday);
  if (!week) return err({ code: "week_not_found", start_date: sunday });
  const item = state.items.find((i) => i.id === id);
  if (item && item.week_id !== null && item.week_id !== week.id) {
    return err({ code: "item_in_other_week", item_id: id, week_id: item.week_id });
  }

  const result = assignSlot({ start_date: sunday, assignments: assignmentsOf(state), items: state.items }, slot, id);
  if (!result.ok) return result;
  const change = result.value;
  const alreadyThere = item?.week_id === week.id && item.code === slot;

  const slotEvents: Array<[string, Slot | null, Slot | null]> = [];
  if (change.displaced) slotEvents.push([change.displaced, slot, null]);
  if (!alreadyThere) slotEvents.push([id, change.movedFrom, slot]);
  return ok(applySlotChange(state, week, change, id, slotEvents, ctx));
}

/** Clear `slot` on the week starting `sunday`; the item there becomes C, with events. */
export function clearFromSlot(
  state: PlannerState,
  sunday: string,
  slot: Slot,
  ctx: DomainContext,
): Result<PlannerUpdate, WeekWriteError> {
  const week = state.weeks.find((w) => w.start_date === sunday);
  if (!week) return err({ code: "week_not_found", start_date: sunday });
  const assignments = assignmentsOf(state);
  const occupant = assignments.find((a) => a.start_date === sunday && a.slot === slot)?.item_id ?? null;
  const result = clearSlot({ start_date: sunday, assignments, items: state.items }, slot);
  if (!result.ok) return result;
  const slotEvents: Array<[string, Slot | null, Slot | null]> = occupant ? [[occupant, slot, null]] : [];
  return ok(applySlotChange(state, week, result.value, null, slotEvents, ctx));
}

// ---------- moving items on the board ----------

/**
 * One drag on the Weekly Focus board.
 * - `to`: a slot (A1–A4, B1–B14) meaning "this position in that slot's lane", or "C" for no slot.
 *   Omit to keep the current slot.
 * - `index`: with `to: "C"`, the position among the week's C rows (0 = top); omit for the bottom.
 * - `done`: set the item done or open in the same move; omit to leave its status.
 */
export type ItemMove = {
  to?: Slot | "C";
  index?: number;
  done?: boolean;
  /**
   * Status-board stage (P4c). Moving to a stage reopens a done item. Scheduled needs a due
   * date (pass `due_date`, or the item already has one); Delegated needs `delegated_to`.
   */
  stage?: ItemStage;
  /** A due date set in the same move (the Scheduled prompt). */
  due_date?: string | null;
  /** Who it is delegated to, set in the same move (the Delegated prompt). */
  delegated_to?: string | null;
};

export type MoveError = WeekWriteError | StageError | { code: "lane_full"; slot: Slot; lane: Lane };

/** Rows of a lane in rank order. */
function inLane(items: readonly Item[], weekId: string, lane: Lane, exceptId?: string): Item[] {
  return items
    .filter((i) => i.week_id === weekId && i.lane === lane && i.code !== null && i.id !== exceptId)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
}

/**
 * Move one row of a week. Rank order is the truth; slot labels follow from it:
 * - Moving to a position in a lane INSERTS the row there: the lane is renumbered in the new order,
 *   so moving the item labelled B9 above the one labelled B8 makes it B8 and the old B8 B9.
 *   The lane it leaves closes up the same way. Gaps in a lane close whenever it is reordered.
 * - Top Priorities overflow: a move into a full A lane (A1–A2 or A3–A4) still inserts the row,
 *   and the row that falls off the bottom of that lane goes to the TOP of C (Nick, 2026-11-29).
 * - A move into a full B lane is refused (`lane_full`); B never pushes an item down to C.
 * - A lane keeps its rule (business in A1–A2, personal in A3–A4); a break is refused and nothing changes.
 * - "C" frees the position and puts the row at `index` among the C rows (ranks renumbered 1..n).
 * - `done` changes status only; a done item keeps its position, so a done A item still counts for the signal.
 * Rows of other weeks are never touched, and an item of another week is refused.
 */
/** The A lanes: full ones push their last row down to the top of C instead of refusing. */
const isTopPriorityLane = (lane: Lane) => lane === "a_pro" || lane === "a_personal";

export function moveItem(
  state: PlannerState,
  sunday: string,
  id: string,
  move: ItemMove,
  ctx: DomainContext,
): Result<PlannerUpdate, MoveError> {
  const week = state.weeks.find((w) => w.start_date === sunday);
  if (!week) return err({ code: "week_not_found", start_date: sunday });
  const original = state.items.find((i) => i.id === id);
  if (!original) return err({ code: "not_found", id });
  if (original.week_id !== null && original.week_id !== week.id) {
    return err({ code: "item_in_other_week", item_id: id, week_id: original.week_id });
  }

  const touch = (item: Item): Item => ({ ...item, updated_at: ctx.now });
  const before = new Map(state.items.filter((i) => i.week_id === week.id).map((i) => [i.id, i.code]));
  let items = [...state.items];
  const events: ItemEvent[] = [];
  const put = (next: Item) => {
    items = items.map((i) => (i.id === next.id ? next : i));
  };
  /** Write a lane's rows in the given order as positions 1..n. */
  const renumber = (lane: Lane, order: readonly Item[]) => {
    order.forEach((row, i) => {
      const slot = slotAt(lane, i + 1)!;
      const current = items.find((r) => r.id === row.id)!;
      if (current.code !== slot || current.rank !== i + 1 || current.lane !== lane) {
        put(touch({ ...current, ...placement(slot) }));
      }
    });
  };

  let x: Item = original.week_id === week.id ? original : touch({ ...original, week_id: week.id });
  put(x);

  if (move.stage !== undefined) {
    const u = setStage(x, { stage: move.stage, due_date: move.due_date, delegated_to: move.delegated_to }, ctx);
    if (!u.ok) return u;
    x = u.value.item;
    put(x);
    events.push(...u.value.events);
  }

  if (move.done !== undefined) {
    const u = setStatus(x, move.done ? "done" : "open", ctx);
    x = u.item;
    put(x);
    events.push(...u.events);
  }

  const fromLane = x.code !== null ? laneOfSlot(x.code).lane : null;
  let priorityEvent: ItemEvent | null = null;

  if (move.to === "C") {
    if (x.priority !== "C") priorityEvent = itemEvent(ctx, x.id, "priority_changed", x.priority, "C");
    x = touch({ ...x, ...placement(null), priority: "C" });
    put(x);
    if (fromLane) renumber(fromLane, inLane(items, week.id, fromLane));
    const others = sortCRows(items.filter((i) => i.week_id === week.id && i.code === null && i.id !== x.id));
    const at = Math.min(Math.max(move.index ?? others.length, 0), others.length);
    const ordered = [...others.slice(0, at), x, ...others.slice(at)];
    items = items.map((i) => {
      const pos = ordered.findIndex((o) => o.id === i.id);
      if (pos < 0) return i;
      const base = i.id === x.id ? x : i;
      return base.rank === pos + 1 ? base : touch({ ...base, rank: pos + 1 });
    });
    x = items.find((i) => i.id === x.id)!;
  } else if (move.to !== undefined) {
    const slot = move.to;
    const { lane, position } = laneOfSlot(slot);
    const bad = checkSlot({ start_date: sunday, assignments: [], items: [x] }, slot, x.id);
    if (bad) return err(bad);
    let others = inLane(items, week.id, lane, x.id);
    let bumped: Item | null = null;
    if (fromLane !== lane && others.length >= laneCapacity(lane)) {
      if (!isTopPriorityLane(lane)) return err({ code: "lane_full", slot, lane });
      // Insert anyway; whoever ends up below the last position drops to the top of C.
      const index = Math.min(position, others.length + 1) - 1;
      const order = [...others.slice(0, index), x, ...others.slice(index)];
      bumped = order[order.length - 1]!;
      others = others.filter((o) => o.id !== bumped!.id);
    }
    const index = Math.min(position, others.length + 1) - 1;
    const priority = priorityFor(slot);
    if (x.priority !== priority) {
      priorityEvent = itemEvent(ctx, x.id, "priority_changed", x.priority, priority);
      x = touch({ ...x, priority });
      put(x);
    }
    renumber(lane, [...others.slice(0, index), x, ...others.slice(index)]);
    if (fromLane && fromLane !== lane) renumber(fromLane, inLane(items, week.id, fromLane, x.id));
    if (bumped) {
      const b = items.find((i) => i.id === bumped!.id)!;
      if (b.priority !== "C") events.push(itemEvent(ctx, b.id, "priority_changed", b.priority, "C"));
      put(touch({ ...b, ...placement(null), priority: "C" }));
      const cRows = sortCRows(items.filter((i) => i.week_id === week.id && i.code === null && i.id !== b.id));
      const ordered = [items.find((i) => i.id === b.id)!, ...cRows];
      items = items.map((i) => {
        const pos = ordered.findIndex((o) => o.id === i.id);
        return pos < 0 || i.rank === pos + 1 ? i : touch({ ...i, rank: pos + 1 });
      });
    }
    x = items.find((i) => i.id === x.id)!;
  }

  // Slot events come from what actually changed: the dragged row first, then rows that shifted.
  const slotEvents: ItemEvent[] = [];
  const changed = (row: Item) => before.has(row.id) ? before.get(row.id) !== row.code : row.code !== null;
  const afterRows = items.filter((i) => i.week_id === week.id);
  const mine = afterRows.find((r) => r.id === x.id);
  if (mine && changed(mine)) slotEvents.push(itemEvent(ctx, mine.id, "slot_changed", before.get(mine.id) ?? null, mine.code));
  if (priorityEvent) slotEvents.push(priorityEvent);
  for (const row of afterRows) {
    if (row.id === x.id || !changed(row)) continue;
    slotEvents.push(itemEvent(ctx, row.id, "slot_changed", before.get(row.id) ?? null, row.code));
  }
  events.push(...slotEvents);
  return ok({ weeks: [...state.weeks], items, events });
}
