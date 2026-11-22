/**
 * Week lifecycle (ARCHITECTURE §1): starting a week with carry-over, renaming
 * focus areas, and slot writes that emit ItemEvents.
 *
 * Carry-over runs once, when the week is created. It copies every uncompleted
 * slotted item (open items in A1–B9, connections not done in B10–B14) from the
 * latest earlier week into the same slots, marked `carried: true`, along with
 * the focus-area names. Done and dropped items stay on the old week.
 * After that, carried assignments are ordinary: reassigning, clearing or
 * editing them sticks, and calling `startWeek` again never re-adds anything.
 */
import { compareDates, weekEnd, weekday } from "./dates";
import { itemEvent, type DomainContext } from "./events";
import { applyPriorityChanges } from "./items";
import { err, ok, type Result } from "./result";
import {
  assignSlot,
  checkSlot,
  clearSlot,
  isConnectionSlot,
  priorityFor,
  type PriorityChange,
  type SlotChange,
  type SlotError,
} from "./slots";
import type {
  Connection,
  FocusAreaPosition,
  Item,
  ItemEvent,
  Slot,
  SlotAssignment,
  Week,
} from "./types";

/** Everything the week rules read and write. */
export type PlannerState = {
  weeks: readonly Week[];
  assignments: readonly SlotAssignment[];
  items: readonly Item[];
  connections: readonly Connection[];
};

/** The full state after a change (so it can be fed straight back in) plus its events. */
export type PlannerUpdate = {
  weeks: Week[];
  assignments: SlotAssignment[];
  items: Item[];
  connections: Connection[];
  events: ItemEvent[];
};

// ---------- startWeek ----------

export type StartWeekResult = PlannerUpdate & {
  /** False when the week already existed; the state is then returned unchanged. */
  created: boolean;
  /** The Sunday carried from, or null when there was no earlier week. */
  carriedFrom: string | null;
  /** The new week's carried assignments. */
  carried: SlotAssignment[];
};

export type StartWeekError = { code: "not_a_sunday"; date: string };

function weekExists(state: PlannerState, sunday: string): boolean {
  return (
    state.weeks.some((w) => w.start_date === sunday) ||
    state.assignments.some((a) => a.monday === sunday)
  );
}

/** The latest existing week strictly before `monday`, or null. */
export function previousWeek(weeks: readonly Week[], sunday: string): Week | null {
  let best: Week | null = null;
  for (const w of weeks) {
    if (compareDates(w.start_date, sunday) >= 0) continue;
    if (!best || compareDates(w.start_date, best.start_date) > 0) best = w;
  }
  return best;
}

/** Whether an assignment on the old week is still uncompleted and may carry. */
function shouldCarry(state: PlannerState, a: SlotAssignment): boolean {
  if (isConnectionSlot(a.slot)) {
    const c = state.connections.find((x) => x.id === a.item_id);
    return c !== undefined && !c.done;
  }
  // checkSlot rejects done/dropped items and A-slot org-kind violations.
  return (
    checkSlot(
      { monday: a.monday, assignments: state.assignments, items: state.items, connections: state.connections },
      a.slot,
      a.item_id,
    ) === null
  );
}

/**
 * Create the week starting `monday`, carrying over from the latest earlier week.
 * If the week already exists, nothing changes (`created: false`): carry-over
 * runs only once, so cleared or reassigned carried items are never re-added.
 *
 * An open item left on the old week that can't carry (its org no longer fits
 * its A slot) loses its slot and becomes C, with events.
 */
export function startWeek(
  prev: PlannerState,
  sunday: string,
  ctx: DomainContext,
): Result<StartWeekResult, StartWeekError> {
  if (weekday(sunday) !== 7) return err({ code: "not_a_sunday", date: sunday });

  const unchanged = {
    weeks: [...prev.weeks],
    assignments: [...prev.assignments],
    items: [...prev.items],
    connections: [...prev.connections],
    events: [],
  };
  if (weekExists(prev, sunday)) {
    return ok({ ...unchanged, created: false, carriedFrom: null, carried: [] });
  }

  const source = previousWeek(prev.weeks, sunday);
  const week: Week = {
    id: ctx.newId(),
    start_date: sunday,
    end_date: weekEnd(sunday),
    focus_areas: source ? source.focus_areas.map((f) => ({ ...f })) : [],
    board_check: null,
  };

  const carried: SlotAssignment[] = [];
  const priorityChanges: PriorityChange[] = [];
  const events: ItemEvent[] = [];

  if (source) {
    for (const a of prev.assignments) {
      if (a.monday !== source.start_date) continue;
      if (shouldCarry(prev, a)) {
        carried.push({ monday: sunday, slot: a.slot, item_id: a.item_id, carried: true });
        // Normally a no-op: the item already has its slot's priority.
        const item = prev.items.find((i) => i.id === a.item_id);
        if (item) {
          priorityChanges.push({ item_id: item.id, from: item.priority, to: priorityFor(a.slot) });
        }
        continue;
      }
      // Open item that can't keep its slot: drops to C.
      const item = prev.items.find((i) => i.id === a.item_id);
      if (item && item.status === "open") {
        events.push(itemEvent(ctx, item.id, "slot_changed", a.slot, null));
        priorityChanges.push({ item_id: item.id, from: item.priority, to: "C" });
      }
    }
  }

  const applied = applyPriorityChanges(prev.items, priorityChanges, ctx);
  return ok({
    weeks: [...prev.weeks, week],
    assignments: [...prev.assignments, ...carried],
    items: applied.items,
    connections: [...prev.connections],
    events: [...events, ...applied.events],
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

function applySlotChange(
  state: PlannerState,
  change: SlotChange,
  slotEvents: Array<[id: string, from: Slot | null, to: Slot | null]>,
  ctx: DomainContext,
): PlannerUpdate {
  const isItem = (id: string) => state.items.some((i) => i.id === id);
  const events = slotEvents
    .filter(([id]) => isItem(id))
    .map(([id, from, to]) => itemEvent(ctx, id, "slot_changed", from, to));
  const applied = applyPriorityChanges(state.items, change.priorityChanges, ctx);
  return {
    weeks: [...state.weeks],
    assignments: change.assignments,
    items: applied.items,
    connections: [...state.connections],
    events: [...events, ...applied.events],
  };
}

/**
 * Assign `id` to `slot` on week `monday` (see `assignSlot`), apply the
 * priority changes and emit `slot_changed` / `priority_changed` events.
 * Connections don't get events.
 */
export function assignToSlot(
  state: PlannerState,
  monday: string,
  slot: Slot,
  id: string,
  ctx: DomainContext,
): Result<PlannerUpdate, SlotError> {
  const result = assignSlot({ monday, ...state }, slot, id);
  if (!result.ok) return result;
  const change = result.value;
  const alreadyThere = state.assignments.some(
    (a) => a.monday === monday && a.slot === slot && a.item_id === id,
  );

  const slotEvents: Array<[string, Slot | null, Slot | null]> = [];
  if (change.displaced) slotEvents.push([change.displaced, slot, null]);
  if (!alreadyThere) slotEvents.push([id, change.movedFrom, slot]);
  return ok(applySlotChange(state, change, slotEvents, ctx));
}

/** Clear `slot` on week `monday`; the item there becomes C, with events. */
export function clearFromSlot(
  state: PlannerState,
  monday: string,
  slot: Slot,
  ctx: DomainContext,
): Result<PlannerUpdate, SlotError> {
  const occupant =
    state.assignments.find((a) => a.monday === monday && a.slot === slot)?.item_id ?? null;
  const result = clearSlot({ monday, ...state }, slot);
  if (!result.ok) return result;
  const slotEvents: Array<[string, Slot | null, Slot | null]> = occupant
    ? [[occupant, slot, null]]
    : [];
  return ok(applySlotChange(state, result.value, slotEvents, ctx));
}
