/**
 * The only way the app reads or writes planner data (ARCHITECTURE §4).
 * Implementations: memory (tests), file (local dev), supabase (database phase).
 * All of them must pass the contract suite in `contract.ts`.
 *
 * Rule violations come back as a typed `StoreError` in a `Result`; methods only
 * reject (throw) for infrastructure failures such as I/O. Records are returned
 * as copies: mutating a result never changes the store.
 */
import type { DayPlanError, SwapChoice } from "../domain/day";
import type { OrgId } from "../domain/orgs";
import type { Result } from "../domain/result";
import type { SlotError } from "../domain/slots";
import type { StartWeekError } from "../domain/week";
import type {
  BoardCheck,
  Connection,
  DayPlan,
  FocusAreaPosition,
  Item,
  ItemEvent,
  ItemStatus,
  Priority,
  Slot,
  SlotAssignment,
  TopPosition,
  Week,
} from "../domain/types";

export type StoreError =
  | SlotError
  | StartWeekError
  | DayPlanError
  | { code: "invalid"; message: string }
  | { code: "week_not_found"; monday: string }
  | { code: "plan_not_found"; date: string };

export type StoreResult<T> = Result<T, StoreError>;

// ---------- items ----------

/** Priority isn't an input: it follows the slot, so new items start as C. */
export type NewItemInput = {
  title: string;
  org: OrgId;
  notes?: string;
  target_date?: string | null;
};

/**
 * Priority isn't editable either; assign or clear a slot instead. Changing the
 * org of an open item in an A slot re-checks the business/personal rule.
 */
export type ItemPatch = {
  title?: string;
  notes?: string;
  org?: OrgId;
  target_date?: string | null;
  status?: ItemStatus;
};

export type ItemFilter = {
  org?: OrgId;
  priority?: Priority;
  status?: ItemStatus;
  /** Inclusive bounds on `target_date`. Items without a date never match a bound. */
  target_from?: string;
  target_to?: string;
  /** true: only items with no target date. */
  no_target_date?: boolean;
};

// ---------- weeks ----------

/** A week plus its 18 slots' assignments (only filled slots appear). */
export type WeekView = { week: Week; assignments: SlotAssignment[] };

export type StartedWeek = WeekView & {
  /** False when the week already existed; nothing changed. */
  created: boolean;
  carriedFrom: string | null;
};

// ---------- connections ----------

export type NewConnectionInput = { name: string; org: OrgId; note?: string };
export type ConnectionPatch = { name?: string; org?: OrgId; note?: string; done?: boolean };

// ---------- day plans ----------

export type DayPlanRange = { from: string; to: string };

export interface PlannerStore {
  // items
  createItem(input: NewItemInput): Promise<StoreResult<Item>>;
  getItem(id: string): Promise<Item | null>;
  updateItem(id: string, patch: ItemPatch): Promise<StoreResult<Item>>;
  /** Removes the item, its slot assignments, its events and its top-3 entries. */
  deleteItem(id: string): Promise<StoreResult<void>>;
  /** Ordered by `created_at`, then creation order. */
  listItems(filter?: ItemFilter): Promise<Item[]>;
  /** One item's events, or every event when `item_id` is omitted, oldest first. */
  listItemEvents(item_id?: string): Promise<ItemEvent[]>;

  // weeks and slots
  /** null when the week hasn't been started. */
  getWeek(monday: string): Promise<WeekView | null>;
  /** Oldest first. */
  listWeeks(): Promise<Week[]>;
  /** Creates the week with carry-over; a no-op when it already exists. */
  startWeek(monday: string): Promise<StoreResult<StartedWeek>>;
  /** Moves the item (or connection, for B10–B14) into the slot; displaced items become C. */
  assignSlot(monday: string, slot: Slot, id: string): Promise<StoreResult<WeekView>>;
  /** Empties the slot; its item becomes C. */
  clearSlot(monday: string, slot: Slot): Promise<StoreResult<WeekView>>;
  /** An empty or null name removes the focus area. */
  setFocusAreaName(
    monday: string,
    position: FocusAreaPosition,
    name: string | null,
  ): Promise<StoreResult<WeekView>>;
  /** Pass/fail plus notes; answering again replaces the earlier answer. */
  setBoardCheck(
    monday: string,
    answer: { passed: boolean; notes: string },
  ): Promise<StoreResult<BoardCheck>>;

  // connections
  createConnection(input: NewConnectionInput): Promise<StoreResult<Connection>>;
  getConnection(id: string): Promise<Connection | null>;
  listConnections(): Promise<Connection[]>;
  updateConnection(id: string, patch: ConnectionPatch): Promise<StoreResult<Connection>>;
  /** Also removes its slot assignments. */
  deleteConnection(id: string): Promise<StoreResult<void>>;

  // day plans
  /**
   * The stored plan for `date`, or a freshly suggested draft that isn't stored
   * until `saveDayPlan` or `confirmDayPlan`.
   */
  getDayPlan(date: string): Promise<DayPlan>;
  /** Stored plans with `from <= date <= to`, by date. */
  listDayPlans(range: DayPlanRange): Promise<DayPlan[]>;
  /** Stores a plan (draft or confirmed) as given, after validating its entries. */
  saveDayPlan(plan: DayPlan): Promise<StoreResult<DayPlan>>;
  /** Swaps one position on the stored (or suggested) plan and stores it. Keeps status. */
  swapDayPlanEntry(
    date: string,
    position: TopPosition,
    choice: SwapChoice,
  ): Promise<StoreResult<DayPlan>>;
  /** Ticks a free-text entry on the stored (or suggested) plan. */
  setDayPlanTextDone(
    date: string,
    position: TopPosition,
    done: boolean,
  ): Promise<StoreResult<DayPlan>>;
  /** Confirms the stored plan, or the suggested draft when none is stored. */
  confirmDayPlan(date: string): Promise<StoreResult<DayPlan>>;
}
