/**
 * Day plan rules (ARCHITECTURE §1): the top-3 suggestion, draft → confirm,
 * swaps, signal:noise and the weekly trend.
 *
 * Priority follows the slot, so the suggestion reads A/B from the week's slot
 * assignments (the week containing `date`), not from `item.priority`.
 * Connections (B10–B14) are people, not items, and are never suggested.
 */
import { addDays, compareDates, isoDate, isOverdue, sundayOf, weekDays } from "./dates";
import { ORGS, type OrgId } from "./orgs";
import { err, ok, type Result } from "./result";
import { isASlot, isFocusSlot } from "./slots";
import { SLOTS, type DayPlan, type DayPlanEntry, type Item, type Slot, type SlotAssignment, type TopPosition } from "./types";

export const TOP_POSITIONS: readonly TopPosition[] = [1, 2, 3];

/** Signal:noise below this share is flagged. */
export const FLAG_THRESHOLD = 0.5;

// ---------- suggestion ----------

/** Suggestion buckets in §1 order; lower is earlier. */
export const SUGGESTION_BUCKETS = [
  "overdue_a",
  "a_due_today",
  "other_a",
  "b_due_or_overdue",
  "other_b",
] as const;
export type SuggestionBucket = (typeof SUGGESTION_BUCKETS)[number];

export type Suggestion = { item: Item; slot: Slot; bucket: SuggestionBucket };

function bucketFor(slot: Slot, target: string | null, date: string): SuggestionBucket {
  const overdue = isOverdue(target, date);
  const dueToday = target != null && compareDates(target, date) === 0;
  if (isASlot(slot)) return overdue ? "overdue_a" : dueToday ? "a_due_today" : "other_a";
  return overdue || dueToday ? "b_due_or_overdue" : "other_b";
}

const slotRank = (slot: Slot) => SLOTS.indexOf(slot);

/**
 * Ties inside a bucket:
 * - overdue A and B due/overdue: earliest target date first (most overdue
 *   leads), then slot order;
 * - everything else: slot order (A1 → A4, and B1 → B9 is F1 → F3).
 * Slots are unique per week, so slot order always settles the tie.
 */
function compareSuggestions(a: Suggestion, b: Suggestion): number {
  const byBucket = SUGGESTION_BUCKETS.indexOf(a.bucket) - SUGGESTION_BUCKETS.indexOf(b.bucket);
  if (byBucket !== 0) return byBucket;
  if (a.bucket === "overdue_a" || a.bucket === "b_due_or_overdue") {
    // Both have a target date in these buckets.
    const byDate = compareDates(a.item.target_date!, b.item.target_date!);
    if (byDate !== 0) return byDate;
  }
  return slotRank(a.slot) - slotRank(b.slot);
}

/**
 * Every open A/B item of the week containing `date`, ranked in §1 order.
 * `suggestTop3` takes the first three; the UI can use the rest as swap hints.
 */
export function rankCandidates(
  items: readonly Item[],
  assignments: readonly SlotAssignment[],
  date: string,
): Suggestion[] {
  const monday = sundayOf(date);
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: Suggestion[] = [];
  for (const a of assignments) {
    if (a.monday !== monday) continue;
    if (!isASlot(a.slot) && !isFocusSlot(a.slot)) continue;
    const item = byId.get(a.item_id);
    if (!item || item.status !== "open") continue;
    out.push({ item, slot: a.slot, bucket: bucketFor(a.slot, item.target_date, date) });
  }
  return out.sort(compareSuggestions);
}

/**
 * Up to 3 suggested items for `date`, in order:
 * 1. overdue A, 2. A due today, 3. other A, 4. B due today or overdue,
 * 5. other B in focus-area order. C items are never suggested, so a thin week
 * gives fewer than 3.
 */
export function suggestTop3(
  items: readonly Item[],
  assignments: readonly SlotAssignment[],
  date: string,
): Item[] {
  return rankCandidates(items, assignments, date)
    .slice(0, 3)
    .map((s) => s.item);
}

// ---------- draft → confirm → swap ----------

export type DayPlanError =
  | { code: "already_confirmed"; date: string }
  | { code: "empty_plan"; date: string }
  | { code: "item_not_found"; item_id: string }
  | { code: "item_not_open"; item_id: string }
  | { code: "duplicate_item"; item_id: string; position: TopPosition }
  | { code: "empty_text" }
  | { code: "no_entry"; position: TopPosition }
  | { code: "not_free_text"; position: TopPosition };

/** A fresh draft plan for `date` from the suggestion. */
export function draftDayPlan(
  items: readonly Item[],
  assignments: readonly SlotAssignment[],
  date: string,
): DayPlan {
  const entries: DayPlanEntry[] = suggestTop3(items, assignments, date).map((item, i) => ({
    position: TOP_POSITIONS[i]!,
    item_id: item.id,
    text: null,
    done: false,
  }));
  return { date, status: "draft", entries };
}

/**
 * Re-run the suggestion for a draft (e.g. after the week changed). A confirmed
 * plan is Nick's choice and is never overwritten.
 */
export function redraftDayPlan(
  plan: DayPlan,
  items: readonly Item[],
  assignments: readonly SlotAssignment[],
): Result<DayPlan, DayPlanError> {
  if (plan.status === "confirmed") return err({ code: "already_confirmed", date: plan.date });
  return ok(draftDayPlan(items, assignments, plan.date));
}

/** Draft → confirmed. Confirming twice is a no-op; an empty plan can't be confirmed. */
export function confirmDayPlan(plan: DayPlan): Result<DayPlan, DayPlanError> {
  if (plan.entries.length === 0) return err({ code: "empty_plan", date: plan.date });
  if (plan.status === "confirmed") return ok(plan);
  return ok({ ...plan, status: "confirmed" });
}

export type SwapChoice = { item_id: string } | { text: string };

function sortEntries(entries: DayPlanEntry[]): DayPlanEntry[] {
  return entries.sort((a, b) => a.position - b.position);
}

/**
 * Put any open item or a free-text entry at `position` (filling it if empty).
 * Works on drafts and confirmed plans and keeps the status. The new entry
 * starts not done. An item can't sit at two positions.
 */
export function swapEntry(
  plan: DayPlan,
  position: TopPosition,
  choice: SwapChoice,
  items: readonly Item[],
): Result<DayPlan, DayPlanError> {
  let entry: DayPlanEntry;
  if ("item_id" in choice) {
    const item = items.find((i) => i.id === choice.item_id);
    if (!item) return err({ code: "item_not_found", item_id: choice.item_id });
    if (item.status !== "open") return err({ code: "item_not_open", item_id: item.id });
    const dup = plan.entries.find((e) => e.item_id === item.id && e.position !== position);
    if (dup) return err({ code: "duplicate_item", item_id: item.id, position: dup.position });
    entry = { position, item_id: item.id, text: null, done: false };
  } else {
    const text = choice.text.trim();
    if (!text) return err({ code: "empty_text" });
    entry = { position, item_id: null, text, done: false };
  }
  const rest = plan.entries.filter((e) => e.position !== position);
  return ok({ ...plan, entries: sortEntries([...rest, entry]) });
}

/**
 * Tick or untick a free-text entry. Item entries take their done state from
 * the item (mark the item done instead), so they're rejected here.
 */
export function setFreeTextDone(
  plan: DayPlan,
  position: TopPosition,
  done: boolean,
): Result<DayPlan, DayPlanError> {
  const entry = plan.entries.find((e) => e.position === position);
  if (!entry) return err({ code: "no_entry", position });
  if (entry.item_id !== null) return err({ code: "not_free_text", position });
  return ok({
    ...plan,
    entries: plan.entries.map((e) => (e.position === position ? { ...e, done } : e)),
  });
}

// ---------- signal:noise ----------

/** True when `item` was done by the end of `date` (local calendar day). */
export function completedBy(item: Item, date: string): boolean {
  if (item.status !== "done" || item.completed_at == null) return false;
  return compareDates(isoDate(new Date(item.completed_at)), date) <= 0;
}

/** Whether one top-3 entry counts as done for its day. */
export function entryDone(entry: DayPlanEntry, items: readonly Item[], date: string): boolean {
  if (entry.item_id === null) return entry.done;
  const item = items.find((i) => i.id === entry.item_id);
  return item ? completedBy(item, date) : false;
}

/**
 * Share (0–1) of the confirmed top 3 that's done for `date`. An item counts
 * only if it was completed on or before that date; a free-text entry counts
 * when ticked. Returns null for "no plan": a draft, an empty plan, or a plan
 * for another date. The denominator is the number of entries (≤ 3).
 */
export function signalNoise(
  plan: DayPlan | null | undefined,
  items: readonly Item[],
  date: string,
): number | null {
  if (!plan || plan.status !== "confirmed" || plan.date !== date) return null;
  if (plan.entries.length === 0) return null;
  const done = plan.entries.filter((e) => entryDone(e, items, date)).length;
  return done / plan.entries.length;
}

export function isFlagged(value: number | null): boolean {
  return value !== null && value < FLAG_THRESHOLD;
}

// ---------- weekly trend ----------

export type TrendDay = { date: string; value: number | null; flagged: boolean };
export type WeekTrend = {
  monday: string;
  /** Sunday … Saturday; `value` is null for "no plan". */
  days: TrendDay[];
  /** Mean of the planned days, or null when no day has a plan. */
  average: number | null;
  /** Dates whose value is under 50%. */
  flagged: string[];
};

/**
 * The 7 daily signal:noise values for the week starting `monday`, the average
 * of the planned days and the flagged days. "No plan" days are null and don't
 * pull the average down. Needs `items` to tell when each item was completed.
 */
export function weekTrend(
  plans: readonly DayPlan[],
  monday: string,
  items: readonly Item[],
): WeekTrend {
  const days = weekDays(monday).map((date): TrendDay => {
    const plan = plans.find((p) => p.date === date && p.status === "confirmed");
    const value = signalNoise(plan, items, date);
    return { date, value, flagged: isFlagged(value) };
  });
  const planned = days.flatMap((d) => (d.value === null ? [] : [d.value]));
  const average = planned.length ? planned.reduce((s, v) => s + v, 0) / planned.length : null;
  return {
    monday,
    days,
    average,
    flagged: days.filter((d) => d.flagged).map((d) => d.date),
  };
}

export const TREND_WEEKS = 8;

/**
 * Weekly averages for the `count` weeks ending with the week of `monday`
 * (oldest first). Weeks without any confirmed plan have a null average.
 */
export function recentWeekAverages(
  plans: readonly DayPlan[],
  monday: string,
  items: readonly Item[],
  count: number = TREND_WEEKS,
): { monday: string; average: number | null }[] {
  return Array.from({ length: count }, (_, i) => {
    const m = addDays(monday, -7 * (count - 1 - i));
    return { monday: m, average: weekTrend(plans, m, items).average };
  });
}

// ---------- rest of the day ----------

export type OrgGroup = { org: OrgId; items: Item[] };

/**
 * "The rest of the day" (§2): open items with a target date on or before
 * `date`, minus anything already in the plan's top 3, grouped by org in config
 * order. Within a group the oldest target date leads (most overdue first).
 * Empty orgs are left out.
 */
export function restOfDay(items: readonly Item[], plan: DayPlan | null | undefined, date: string): OrgGroup[] {
  const inTop = new Set((plan?.entries ?? []).flatMap((e) => (e.item_id ? [e.item_id] : [])));
  const due = items.filter(
    (i) => i.status === "open" && i.target_date != null && compareDates(i.target_date, date) <= 0 && !inTop.has(i.id),
  );
  return ORGS.flatMap((o) => {
    const group = due
      .filter((i) => i.org === o.id)
      .sort((a, b) => compareDates(a.target_date!, b.target_date!));
    return group.length ? [{ org: o.id, items: group }] : [];
  });
}
