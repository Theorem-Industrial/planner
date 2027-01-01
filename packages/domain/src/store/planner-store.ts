/**
 * The only way the app reads or writes planner data (ARCHITECTURE §4).
 * Implementations: memory (tests), file (local dev), d1 (backend phase).
 * All of them must pass the contract suite in `contract.ts`.
 *
 * Rule violations come back as a typed `StoreError` in a `Result`; methods only
 * reject (throw) for infrastructure failures such as I/O. Records are returned
 * as copies: mutating a result never changes the store.
 */
import type { CategoryDef } from "../categories";
import type { OrgId } from "../orgs";
import type { Result } from "../result";
import type { SlotError } from "../slots";
import type { StageError } from "../items";
import type { KeyResultPatch, NewKeyResult, NewObjective, ObjectivePatch, OkrError } from "../okrs";
import type { KpiPatch, NewKpi } from "../kpis";
import type { SummaryLayout } from "../summary-layout";
import type { KeyResultMove, KpiMove, ObjectiveMove } from "../okr-order";
import type { ItemMove, MoveError, StartWeekError } from "../week";
import type {
  FocusAreaPosition,
  Item,
  ItemEvent,
  KeyResult,
  Kpi,
  Objective,
  WeekSnapshot,
  ItemStage,
  ItemStatus,
  Priority,
  Slot,
  SlotAssignment,
  Week,
} from "../types";

export type StoreError =
  | SlotError
  | MoveError
  | StageError
  | OkrError
  | StartWeekError
  | { code: "invalid"; message: string }
  | { code: "week_not_found"; start_date: string }
  | { code: "item_in_other_week"; item_id: string; week_id: string }
  | { code: "plan_not_found"; date: string };

export type StoreResult<T> = Result<T, StoreError>;

// ---------- items ----------

/** Priority isn't an input: it follows the slot, so new items start as C. */
export type NewItemInput = {
  title: string;
  org: OrgId;
  /** Sub line; for a B1–B5 connection, the ask. */
  sub?: string;
  notes?: string;
  due_date?: string | null;
  /** Start date (Sunday) of an existing week to put the new item in as a C row; omit for a backlog item with no week. */
  sunday?: string;
  /** Subcategory id: an existing, active one from the settings list. */
  category?: string | null;
};

/**
 * Priority isn't editable either; assign or clear a slot instead. Changing the
 * org of an open item in an A slot re-checks the business/personal rule.
 */
export type ItemPatch = {
  title?: string;
  sub?: string;
  notes?: string;
  org?: OrgId;
  due_date?: string | null;
  status?: ItemStatus;
  /** Subcategory id (null clears it). An unchanged retired one is fine; a new value must be active. */
  category?: string | null;
  /** Board stage; Scheduled needs a due date and Delegated needs `delegated_to` (see `setStage`). */
  stage?: ItemStage;
  /** Who it is delegated to; null clears it. */
  delegated_to?: string | null;
  /** The key result this item supports; null unlinks it. Must be an existing key result. */
  key_result_id?: string | null;
};

export type ItemFilter = {
  org?: OrgId;
  priority?: Priority;
  status?: ItemStatus;
  /** Only rows of this week (by week id). */
  week_id?: string;
  /** Only rows with this subcategory id; `null` means rows with none. */
  category?: string | null;
  /** Inclusive bounds on `due_date`. Items without a date never match a bound. */
  due_from?: string;
  due_to?: string;
  /** true: only items with no due date. */
  no_due_date?: boolean;
};

// ---------- weeks ----------

/** A week plus its 18 slots' assignments (only filled slots appear). */
export type WeekView = { week: Week; assignments: SlotAssignment[] };

export type StartedWeek = WeekView & {
  /** False when the week already existed; nothing changed. */
  created: boolean;
  carriedFrom: string | null;
};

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
  getWeek(sunday: string): Promise<WeekView | null>;
  /** Oldest first. */
  listWeeks(): Promise<Week[]>;
  /** Creates the week with carry-over; a no-op when it already exists. */
  startWeek(sunday: string): Promise<StoreResult<StartedWeek>>;
  /** Moves the item into the slot; displaced items become C. */
  assignSlot(sunday: string, slot: Slot, id: string): Promise<StoreResult<WeekView>>;
  /** Empties the slot; its item becomes C. */
  clearSlot(sunday: string, slot: Slot): Promise<StoreResult<WeekView>>;
  /**
   * One drag on the Weekly Focus board (see `ItemMove`): move a row of the week to a slot or to C,
   * swap it with the occupant of a taken slot in the same column, order it among the C rows,
   * and/or mark it done or open. A drop on a taken slot in another column is refused (`slot_taken`).
   */
  moveItem(sunday: string, id: string, move: ItemMove): Promise<StoreResult<WeekView>>;
  /** The subcategory list from settings: the seeded defaults until someone changes it. Retired ones stay in the list. */
  listCategories(): Promise<CategoryDef[]>;
  /** Add a subcategory at the end of the list. Returns the new list. */
  addCategory(label: string): Promise<StoreResult<CategoryDef[]>>;
  /** Rename a subcategory (its id, which items store, does not change). Returns the new list. */
  renameCategory(id: string, label: string): Promise<StoreResult<CategoryDef[]>>;
  /** Retire or restore a subcategory. Items that have it keep it. Returns the new list. */
  setCategoryRetired(id: string, retired: boolean): Promise<StoreResult<CategoryDef[]>>;
  /** An empty or null name removes the focus area. */
  setFocusAreaName(
    sunday: string,
    position: FocusAreaPosition,
    name: string | null,
  ): Promise<StoreResult<WeekView>>;

  /** Summary's column order and minimized columns; the default until someone changes it. */
  getSummaryLayout(): Promise<SummaryLayout>;
  /** Saves it cleaned up: unknown orgs dropped, missing ones added. */
  saveSummaryLayout(layout: SummaryLayout): Promise<StoreResult<SummaryLayout>>;

  // ---------- objectives and key results (DIRECTIVES §3a) ----------

  /** Every objective, in the order Nick dragged them into; new ones last. */
  listObjectives(): Promise<Objective[]>;
  createObjective(input: NewObjective): Promise<StoreResult<Objective>>;
  updateObjective(id: string, patch: ObjectivePatch): Promise<StoreResult<Objective>>;
  /** Reorder it, or move it to another org's column with its key results. */
  moveObjective(id: string, to: ObjectiveMove): Promise<StoreResult<void>>;
  /** Deletes the objective and its key results; items linked to them are unlinked, child objectives lose their parent. */
  deleteObjective(id: string): Promise<StoreResult<void>>;
  /** Every key result, in creation order. */
  listKeyResults(): Promise<KeyResult[]>;
  createKeyResult(input: NewKeyResult): Promise<StoreResult<KeyResult>>;
  /** Edit the label, target or the hand-entered current value. */
  updateKeyResult(id: string, patch: KeyResultPatch): Promise<StoreResult<KeyResult>>;
  /** Deletes the key result; items linked to it are unlinked. */
  deleteKeyResult(id: string): Promise<StoreResult<void>>;
  /** Reorder it, or move it to another objective; linked items stay linked. */
  moveKeyResult(id: string, to: KeyResultMove): Promise<StoreResult<void>>;

  // ---------- KPIs ----------

  /** Every KPI, in dragged order; new ones last. */
  listKpis(): Promise<Kpi[]>;
  createKpi(input: NewKpi): Promise<StoreResult<Kpi>>;
  updateKpi(id: string, patch: KpiPatch): Promise<StoreResult<Kpi>>;
  deleteKpi(id: string): Promise<StoreResult<void>>;
  /** Reorder it, or move it to another org. */
  moveKpi(id: string, to: KpiMove): Promise<StoreResult<void>>;

  // ---------- snapshots (DIRECTIVES §4) ----------

  /** Every stored snapshot, oldest week first. */
  listSnapshots(): Promise<WeekSnapshot[]>;
  /**
   * Write a snapshot for every week that ended before `today` and has none, and mark
   * those weeks closed. Idempotent: a second call writes nothing. Returns what it wrote.
   */
  snapshotEndedWeeks(today: string): Promise<WeekSnapshot[]>;
  /**
   * After an explicit "Edit this week" change: recompute the week's snapshot from its
   * items and set `corrected_at`. Returns null when the week has no snapshot yet.
   */
  correctSnapshot(sunday: string): Promise<StoreResult<WeekSnapshot | null>>;
}
