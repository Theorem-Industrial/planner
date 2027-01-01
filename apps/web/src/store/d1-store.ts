/**
 * Cloudflare D1 `PlannerStore` (DIRECTIVES §5). Every rule is delegated to
 * `@planner/domain`, exactly like the memory store: each write loads only the
 * rows the rule needs (the week and its items), runs the domain function, and
 * writes the changed rows plus the new item events in ONE `batch` (a D1
 * transaction), so a failed write leaves nothing half-done.
 *
 * It takes a structural `D1Like`, so it works with a real `D1Database`
 * binding on Workers and with a local Miniflare D1 in tests.
 */
import {
  addCategory,
  categoryListSchema,
  checkItemCategory,
  DEFAULT_CATEGORIES,
  renameCategory,
  setCategoryRetired,
  type CategoryDef,
  type CategoryError,
} from "@planner/domain/categories";
import type { DomainContext } from "@planner/domain/events";
import { deriveCode } from "@planner/domain/lanes";
import {
  createItem as domainCreateItem,
  editItem,
  setDueDate,
  setStage,
  setStatus,
} from "@planner/domain/items";
import {
  editKeyResult,
  editObjective,
  newKeyResult,
  newObjective,
  objectiveCascade,
  type KeyResultPatch,
  type NewKeyResult,
  type NewObjective,
  type ObjectivePatch,
} from "@planner/domain/okrs";
import { editKpi, newKpi, type KpiPatch, type NewKpi } from "@planner/domain/kpis";
import { moveKeyResult, moveKpi, moveObjective, type KeyResultMove, type KpiMove, type ObjectiveMove } from "@planner/domain/okr-order";
import { DEFAULT_SUMMARY_LAYOUT, normalizeLayout, summaryLayoutSchema, type SummaryLayout } from "@planner/domain/summary-layout";
import { recalculateSnapshot, snapshotsDue } from "@planner/domain/signal";
import { orgKind } from "@planner/domain/orgs";
import { err, ok, type Result } from "@planner/domain/result";
import { isASlot, requiredOrgKind } from "@planner/domain/slots";
import type {
  ItemFilter,
  ItemPatch,
  NewItemInput,
  PlannerStore,
  StartedWeek,
  StoreResult,
  WeekView,
} from "@planner/domain/store/planner-store";
import {
  focusAreaPositionSchema,
  isoDateSchema,
  itemStageSchema,
  itemStatusSchema,
  orgIdSchema,
  slotSchema,
  weekSchema,
  type FocusAreaPosition,
  type Item,
  type ItemEvent,
  type KeyResult,
  type Kpi,
  type Objective,
  type Slot,
  type Week,
  type WeekSnapshot,
} from "@planner/domain/types";
import {
  assignToSlot,
  clearFromSlot,
  moveItem as domainMoveItem,
  renameFocusArea,
  type ItemMove,
  type MoveError,
  startWeek as domainStartWeek,
  weekAssignments,
  type PlannerState,
  type PlannerUpdate,
} from "@planner/domain/week";

// ---------- the slice of D1 we use ----------

export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}

export interface D1Like {
  prepare(sql: string): D1StatementLike;
  batch(statements: D1StatementLike[]): Promise<unknown[]>;
}

export type D1StoreOptions = {
  /** Current time as an ISO timestamp. Defaults to the real clock. */
  now?: () => string;
  /** Stable text id generator. Defaults to `crypto.randomUUID()`. */
  newId?: () => string;
};

// ---------- row mapping ----------

/** A stored item row: `lane` and `rank` are stored, the slot label (`code`) is derived from them. */
type ItemRow = Omit<Item, "code">;
type WeekRow = {
  id: string;
  start_date: string;
  end_date: string;
  focus_areas: string;
};
type EventRow = { id: string; item_id: string; kind: string; from_value: string | null; to_value: string | null; at: string };

const ITEM_COLUMNS =
  "id, week_id, lane, title, sub, notes, org, priority, due_date, status, move_count, created_at, updated_at, completed_at, carried_from, carried_weeks, key_result_id, rank, category, stage, delegated_to";

const UPSERT_ITEM = `INSERT INTO items (${ITEM_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET week_id = excluded.week_id, lane = excluded.lane, title = excluded.title,
  sub = excluded.sub, notes = excluded.notes, org = excluded.org, priority = excluded.priority,
  due_date = excluded.due_date, status = excluded.status, move_count = excluded.move_count,
  updated_at = excluded.updated_at, completed_at = excluded.completed_at,
  carried_from = excluded.carried_from, carried_weeks = excluded.carried_weeks,
  key_result_id = excluded.key_result_id, rank = excluded.rank, category = excluded.category,
  stage = excluded.stage, delegated_to = excluded.delegated_to`;

const itemFromRow = (r: ItemRow): Item => ({ ...r, code: deriveCode(r) });

const itemParams = (i: Item): unknown[] => [
  i.id, i.week_id, i.lane, i.title, i.sub, i.notes, i.org, i.priority, i.due_date, i.status,
  i.move_count, i.created_at, i.updated_at, i.completed_at, i.carried_from, i.carried_weeks, i.key_result_id, i.rank, i.category,
  i.stage, i.delegated_to,
];

function weekFromRow(r: WeekRow): Week {
  return weekSchema.parse({
    id: r.id,
    start_date: r.start_date,
    end_date: r.end_date,
    focus_areas: JSON.parse(r.focus_areas) as unknown,
  });
}

const eventFromRow = (r: EventRow): ItemEvent => ({
  id: r.id,
  item_id: r.item_id,
  kind: r.kind as ItemEvent["kind"],
  from: r.from_value,
  to: r.to_value,
  at: r.at,
});

type SnapshotRow = { week_id: string; signal_pct: number | null; counts: string; closed_at: string; corrected_at: string | null };

const snapshotFromRow = (r: SnapshotRow): WeekSnapshot => ({
  week_id: r.week_id,
  signal_pct: r.signal_pct,
  counts: JSON.parse(r.counts) as WeekSnapshot["counts"],
  closed_at: r.closed_at,
  corrected_at: r.corrected_at,
});

const OBJECTIVE_COLUMNS = "id, org, level, kind, parent_id, period, title, updated_at";
const KEY_RESULT_COLUMNS = "id, objective_id, label, current, target, steps, updated_at";
const KPI_COLUMNS = "id, org, label, unit, better, current, target, updated_at";

type KeyResultRow = Omit<KeyResult, "steps"> & { steps: string };

const invalid = (message: string) => err({ code: "invalid" as const, message });

// ---------- the store ----------

export class D1Store implements PlannerStore {
  private readonly clock: () => string;
  private readonly idGen: () => string;

  constructor(
    private readonly db: D1Like,
    options: D1StoreOptions = {},
  ) {
    this.clock = options.now ?? (() => new Date().toISOString());
    this.idGen = options.newId ?? (() => crypto.randomUUID());
  }

  private ctx(): DomainContext {
    return { now: this.clock(), newId: this.idGen };
  }

  // ----- statements -----

  private upsertItem(item: Item) {
    return this.db.prepare(UPSERT_ITEM).bind(...itemParams(item));
  }

  private insertEvent(e: ItemEvent) {
    return this.db
      .prepare(
        "INSERT INTO item_events (id, item_id, kind, from_value, to_value, at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(e.id, e.item_id, e.kind, e.from, e.to, e.at, e.at);
  }

  private insertWeek(w: Week, now: string) {
    return this.db
      .prepare(
        "INSERT INTO weeks (id, start_date, end_date, status, closed_at, focus_areas, updated_at) VALUES (?, ?, ?, 'open', NULL, ?, ?)",
      )
      .bind(w.id, w.start_date, w.end_date, JSON.stringify(w.focus_areas), now);
  }

  // ----- reads -----

  private async weekByStart(sunday: string): Promise<Week | null> {
    const row = await this.db
      .prepare("SELECT id, start_date, end_date, focus_areas FROM weeks WHERE start_date = ?")
      .bind(sunday)
      .first<WeekRow>();
    return row ? weekFromRow(row) : null;
  }

  private async itemsOfWeek(weekId: string): Promise<Item[]> {
    const { results } = await this.db
      .prepare(`SELECT ${ITEM_COLUMNS} FROM items WHERE week_id = ? ORDER BY rowid`)
      .bind(weekId)
      .all<ItemRow>();
    return results.map(itemFromRow);
  }

  private async view(week: Week): Promise<WeekView> {
    const items = await this.itemsOfWeek(week.id);
    return { week, assignments: weekAssignments({ weeks: [week], items }, week.start_date) };
  }

  /** Changed rows (by id) between two item lists, as upserts. */
  private changedItems(before: readonly Item[], after: readonly Item[]) {
    const was = new Map(before.map((i) => [i.id, JSON.stringify(i)]));
    return after.filter((i) => was.get(i.id) !== JSON.stringify(i)).map((i) => this.upsertItem(i));
  }

  // ---------- items ----------

  async createItem(input: NewItemInput): Promise<StoreResult<Item>> {
    if (!input.title?.trim()) return invalid("Title is required");
    if (!orgIdSchema.safeParse(input.org).success) return invalid("Unknown org");
    if (input.due_date != null && !isoDateSchema.safeParse(input.due_date).success) {
      return invalid("Due date must be YYYY-MM-DD");
    }
    const week = input.sunday === undefined ? null : await this.weekByStart(input.sunday);
    if (input.sunday !== undefined && !week) return err({ code: "week_not_found", start_date: input.sunday });
    if (input.category != null) {
      const badCategory = checkItemCategory(await this.categoryList(), null, input.category);
      if (badCategory) return err(badCategory);
    }
    const created = domainCreateItem(
      { title: input.title, sub: input.sub, org: input.org, notes: input.notes, due_date: input.due_date, category: input.category },
      this.ctx(),
    );
    const { events } = created;
    const item = week ? { ...created.item, week_id: week.id } : created.item;
    await this.db.batch([this.upsertItem(item), ...events.map((e) => this.insertEvent(e))]);
    return ok(item);
  }

  async getItem(id: string): Promise<Item | null> {
    const row = await this.db.prepare(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = ?`).bind(id).first<ItemRow>();
    return row ? itemFromRow(row) : null;
  }

  async updateItem(id: string, patch: ItemPatch): Promise<StoreResult<Item>> {
    const current = await this.getItem(id);
    if (!current) return err({ code: "not_found", id });
    if (patch.title !== undefined && !patch.title.trim()) return invalid("Title is required");
    if (patch.org !== undefined && !orgIdSchema.safeParse(patch.org).success) return invalid("Unknown org");
    if (patch.due_date != null && !isoDateSchema.safeParse(patch.due_date).success) {
      return invalid("Due date must be YYYY-MM-DD");
    }
    if (patch.status !== undefined && !itemStatusSchema.safeParse(patch.status).success) {
      return invalid("Unknown status");
    }
    if (patch.stage !== undefined && !itemStageSchema.safeParse(patch.stage).success) return invalid("Unknown stage");
    if (patch.category !== undefined) {
      const badCategory = checkItemCategory(await this.categoryList(), current.category, patch.category);
      if (badCategory) return err(badCategory);
    }
    if (patch.key_result_id != null) {
      const kr = await this.db.prepare("SELECT id FROM key_results WHERE id = ?").bind(patch.key_result_id).first();
      if (!kr) return err({ code: "not_found" as const, id: patch.key_result_id });
    }

    // An org change must still fit the A slot the item holds in its week.
    if (patch.org !== undefined && patch.org !== current.org) {
      const heldInA = current.code !== null && isASlot(current.code) ? current.code : null;
      const required = heldInA ? requiredOrgKind(heldInA) : null;
      if (heldInA && required && required !== orgKind(patch.org)) {
        return err({
          code: "wrong_org_kind",
          slot: heldInA,
          item_id: id,
          required,
          actual: orgKind(patch.org),
        });
      }
    }

    const ctx = this.ctx();
    const events: ItemEvent[] = [];
    let item = current;
    const step = (u: { item: Item; events: ItemEvent[] }) => {
      item = u.item;
      events.push(...u.events);
    };
    step(editItem(item, { title: patch.title, sub: patch.sub, notes: patch.notes, org: patch.org, category: patch.category }, ctx));
    if (patch.due_date !== undefined) step(setDueDate(item, patch.due_date, ctx));
    if (patch.stage !== undefined || patch.delegated_to !== undefined) {
      const staged = setStage(item, { stage: patch.stage ?? item.stage, delegated_to: patch.delegated_to }, ctx);
      if (!staged.ok) return staged;
      step(staged.value);
    }
    if (patch.status !== undefined) step(setStatus(item, patch.status, ctx));
    if (patch.key_result_id !== undefined && patch.key_result_id !== item.key_result_id) {
      item = { ...item, key_result_id: patch.key_result_id, updated_at: ctx.now };
    }

    await this.db.batch([this.upsertItem(item), ...events.map((e) => this.insertEvent(e))]);
    return ok(item);
  }

  async deleteItem(id: string): Promise<StoreResult<void>> {
    if (!(await this.getItem(id))) return err({ code: "not_found", id });
    await this.db.batch([
      this.db.prepare("DELETE FROM item_events WHERE item_id = ?").bind(id),
      this.db.prepare("DELETE FROM items WHERE id = ?").bind(id),
    ]);
    return ok(undefined);
  }

  async listItems(filter: ItemFilter = {}): Promise<Item[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (clause: string, ...values: unknown[]) => {
      where.push(clause);
      params.push(...values);
    };
    if (filter.org) add("org = ?", filter.org);
    if (filter.priority) add("priority = ?", filter.priority);
    if (filter.status) add("status = ?", filter.status);
    if (filter.week_id !== undefined) add("week_id = ?", filter.week_id);
    if (filter.category === null) add("category IS NULL");
    else if (filter.category !== undefined) add("category = ?", filter.category);
    if (filter.no_due_date) add("due_date IS NULL");
    if (filter.due_from !== undefined) add("due_date IS NOT NULL AND due_date >= ?", filter.due_from);
    if (filter.due_to !== undefined) add("due_date IS NOT NULL AND due_date <= ?", filter.due_to);
    const sql = `SELECT ${ITEM_COLUMNS} FROM items${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at, rowid`;
    const { results } = await this.db.prepare(sql).bind(...params).all<ItemRow>();
    return results.map(itemFromRow);
  }

  async listItemEvents(item_id?: string): Promise<ItemEvent[]> {
    const stmt = item_id
      ? this.db.prepare("SELECT id, item_id, kind, from_value, to_value, at FROM item_events WHERE item_id = ? ORDER BY at, rowid").bind(item_id)
      : this.db.prepare("SELECT id, item_id, kind, from_value, to_value, at FROM item_events ORDER BY at, rowid");
    const { results } = await stmt.all<EventRow>();
    return results.map(eventFromRow);
  }

  // ---------- weeks and slots ----------

  async getWeek(sunday: string): Promise<WeekView | null> {
    const week = await this.weekByStart(sunday);
    return week ? this.view(week) : null;
  }

  async listWeeks(): Promise<Week[]> {
    const { results } = await this.db
      .prepare("SELECT id, start_date, end_date, focus_areas FROM weeks ORDER BY start_date")
      .all<WeekRow>();
    return results.map(weekFromRow);
  }

  async startWeek(sunday: string): Promise<StoreResult<StartedWeek>> {
    const existing = await this.weekByStart(sunday);
    if (existing) return ok({ ...(await this.view(existing)), created: false, carriedFrom: null });

    // Carry-over only needs the latest earlier week and its items.
    const prevRow = await this.db
      .prepare("SELECT id, start_date, end_date, focus_areas FROM weeks WHERE start_date < ? ORDER BY start_date DESC LIMIT 1")
      .bind(sunday)
      .first<WeekRow>();
    const prev = prevRow ? weekFromRow(prevRow) : null;
    const state: PlannerState = { weeks: prev ? [prev] : [], items: prev ? await this.itemsOfWeek(prev.id) : [] };

    const ctx = this.ctx();
    const result = domainStartWeek(state, sunday, ctx);
    if (!result.ok) return result;
    const week = result.value.weeks.find((w) => w.start_date === sunday)!;
    await this.db.batch([
      this.insertWeek(week, ctx.now),
      ...result.value.carried.map((row) => this.upsertItem(row)),
      ...result.value.events.map((e) => this.insertEvent(e)),
    ]);
    return ok({
      ...(await this.view(week)),
      created: true,
      carriedFrom: result.value.carriedFrom,
    });
  }

  /** Run a slot write: load the week and its items (plus the item being assigned), apply, persist the diff. */
  private async writeSlot(
    sunday: string,
    run: (state: PlannerState, ctx: DomainContext) => Result<PlannerUpdate, MoveError>,
    extraItemId: string | null,
  ): Promise<StoreResult<WeekView>> {
    const week = await this.weekByStart(sunday);
    if (!week) return err({ code: "week_not_found", start_date: sunday });
    const weekItems = await this.itemsOfWeek(week.id);
    const items = [...weekItems];
    if (extraItemId !== null && !items.some((i) => i.id === extraItemId)) {
      const extra = await this.getItem(extraItemId);
      if (extra) items.push(extra);
    }
    const ctx = this.ctx();
    const result = run({ weeks: [week], items }, ctx);
    if (!result.ok) return result;
    const writes = [
      ...this.changedItems(items, result.value.items),
      ...result.value.events.map((e) => this.insertEvent(e)),
    ];
    if (writes.length > 0) await this.db.batch(writes); // D1 rejects an empty batch
    return ok(await this.view(week));
  }

  async assignSlot(sunday: string, slot: Slot, id: string): Promise<StoreResult<WeekView>> {
    if (!slotSchema.safeParse(slot).success) return invalid("Unknown slot");
    return this.writeSlot(sunday, (state, ctx) => assignToSlot(state, sunday, slot, id, ctx), id);
  }

  async clearSlot(sunday: string, slot: Slot): Promise<StoreResult<WeekView>> {
    if (!slotSchema.safeParse(slot).success) return invalid("Unknown slot");
    return this.writeSlot(sunday, (state, ctx) => clearFromSlot(state, sunday, slot, ctx), null);
  }

  // ---------- subcategories (settings) ----------

  /** The list from the `categories` setting; a missing row reads as the seeded default. */
  private async categoryList(): Promise<CategoryDef[]> {
    const row = await this.db.prepare("SELECT value FROM settings WHERE key = 'categories'").first<{ value: string }>();
    if (!row) return DEFAULT_CATEGORIES.map((c) => ({ ...c }));
    return categoryListSchema.parse(JSON.parse(row.value));
  }

  async listCategories(): Promise<CategoryDef[]> {
    return this.categoryList();
  }

  private async saveCategories(
    compute: (list: CategoryDef[]) => Result<CategoryDef[], CategoryError>,
  ): Promise<StoreResult<CategoryDef[]>> {
    const result = compute(await this.categoryList());
    if (!result.ok) return result.error.code === "not_found" ? err(result.error) : invalid(result.error.message);
    await this.db.batch([
      this.db
        .prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES ('categories', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind(JSON.stringify(result.value), this.clock()),
    ]);
    return ok(result.value);
  }

  async addCategory(label: string): Promise<StoreResult<CategoryDef[]>> {
    return this.saveCategories((list) => addCategory(list, label));
  }

  async renameCategory(id: string, label: string): Promise<StoreResult<CategoryDef[]>> {
    return this.saveCategories((list) => renameCategory(list, id, label));
  }

  async setCategoryRetired(id: string, retired: boolean): Promise<StoreResult<CategoryDef[]>> {
    return this.saveCategories((list) => setCategoryRetired(list, id, retired));
  }

  async moveItem(sunday: string, id: string, move: ItemMove): Promise<StoreResult<WeekView>> {
    if (move.to !== undefined && move.to !== "C" && !slotSchema.safeParse(move.to).success) return invalid("Unknown slot");
    if (move.stage !== undefined && !itemStageSchema.safeParse(move.stage).success) return invalid("Unknown stage");
    if (move.due_date != null && !isoDateSchema.safeParse(move.due_date).success) return invalid("Due date must be YYYY-MM-DD");
    if (move.index !== undefined && !Number.isInteger(move.index)) return invalid("Index must be a whole number");
    return this.writeSlot(sunday, (state, ctx) => domainMoveItem(state, sunday, id, move, ctx), id);
  }

  async setFocusAreaName(
    sunday: string,
    position: FocusAreaPosition,
    name: string | null,
  ): Promise<StoreResult<WeekView>> {
    if (!focusAreaPositionSchema.safeParse(position).success) return invalid("Position must be 1–3");
    const week = await this.weekByStart(sunday);
    if (!week) return err({ code: "week_not_found", start_date: sunday });
    const next = renameFocusArea(week, position, name);
    await this.db.batch([
      this.db
        .prepare("UPDATE weeks SET focus_areas = ?, updated_at = ? WHERE id = ?")
        .bind(JSON.stringify(next.focus_areas), this.clock(), week.id),
    ]);
    return ok(await this.view(next));
  }

  async getSummaryLayout(): Promise<SummaryLayout> {
    const row = await this.db.prepare("SELECT value FROM settings WHERE key = 'summary_layout'").first<{ value: string }>();
    return normalizeLayout(row ? summaryLayoutSchema.parse(JSON.parse(row.value)) : DEFAULT_SUMMARY_LAYOUT);
  }

  async saveSummaryLayout(layout: SummaryLayout): Promise<StoreResult<SummaryLayout>> {
    const value = normalizeLayout(layout);
    await this.db.batch([
      this.db
        .prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES ('summary_layout', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind(JSON.stringify(value), this.clock()),
    ]);
    return ok(value);
  }

  // ---------- objectives and key results ----------

  async listObjectives(): Promise<Objective[]> {
    const { results } = await this.db.prepare(`SELECT ${OBJECTIVE_COLUMNS} FROM objectives ORDER BY sort IS NULL, sort, rowid`).all<Objective>();
    return results;
  }

  /** Save a whole list's order in one statement. Rows added since have no `sort` and stay last. */
  private saveOrder(table: "objectives" | "key_results" | "kpis", rows: readonly { id: string }[]) {
    return this.db
      .prepare(`UPDATE ${table} SET sort = (SELECT CAST(j.key AS INTEGER) FROM json_each(?) j WHERE j.value = ${table}.id)`)
      .bind(JSON.stringify(rows.map((r) => r.id)));
  }

  private upsertObjective(o: Objective) {
    return this.db
      .prepare(
        `INSERT INTO objectives (${OBJECTIVE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET org = excluded.org, kind = excluded.kind, parent_id = excluded.parent_id, title = excluded.title, updated_at = excluded.updated_at`,
      )
      .bind(o.id, o.org, o.level, o.kind, o.parent_id, o.period, o.title, o.updated_at);
  }

  private upsertKeyResult(k: KeyResult) {
    return this.db
      .prepare(
        `INSERT INTO key_results (${KEY_RESULT_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET label = excluded.label, current = excluded.current, target = excluded.target, steps = excluded.steps, updated_at = excluded.updated_at`,
      )
      .bind(k.id, k.objective_id, k.label, k.current, k.target, JSON.stringify(k.steps), k.updated_at);
  }

  async createObjective(input: NewObjective): Promise<StoreResult<Objective>> {
    const r = newObjective(input, await this.listObjectives(), this.ctx());
    if (!r.ok) return r;
    await this.db.batch([this.upsertObjective(r.value)]);
    return ok(r.value);
  }

  async updateObjective(id: string, patch: ObjectivePatch): Promise<StoreResult<Objective>> {
    const all = await this.listObjectives();
    const current = all.find((o) => o.id === id);
    if (!current) return err({ code: "not_found" as const, id });
    const r = editObjective(current, patch, all, this.ctx());
    if (!r.ok) return r;
    if (r.value !== current) await this.db.batch([this.upsertObjective(r.value)]);
    return ok(r.value);
  }

  async moveObjective(id: string, to: ObjectiveMove): Promise<StoreResult<void>> {
    const r = moveObjective(await this.listObjectives(), id, to, this.ctx());
    if (!r.ok) return r;
    const moved = r.value.find((x) => x.id === id)!;
    await this.db.batch([
      this.db.prepare("UPDATE objectives SET org = ?, updated_at = ? WHERE id = ?").bind(moved.org, moved.updated_at, id),
      this.saveOrder("objectives", r.value),
    ]);
    return ok(undefined);
  }

  async deleteObjective(id: string): Promise<StoreResult<void>> {
    const all = await this.listObjectives();
    if (!all.some((o) => o.id === id)) return err({ code: "not_found" as const, id });
    const { keyResultIds, orphanIds } = objectiveCascade(id, all, await this.listKeyResults());
    const now = this.clock();
    await this.db.batch([
      ...keyResultIds.map((k) =>
        this.db.prepare("UPDATE items SET key_result_id = NULL, updated_at = ? WHERE key_result_id = ?").bind(now, k),
      ),
      ...keyResultIds.map((k) => this.db.prepare("DELETE FROM key_results WHERE id = ?").bind(k)),
      ...orphanIds.map((o) => this.db.prepare("UPDATE objectives SET parent_id = NULL, updated_at = ? WHERE id = ?").bind(now, o)),
      this.db.prepare("DELETE FROM objectives WHERE id = ?").bind(id),
    ]);
    return ok(undefined);
  }

  async listKeyResults(): Promise<KeyResult[]> {
    const { results } = await this.db.prepare(`SELECT ${KEY_RESULT_COLUMNS} FROM key_results ORDER BY sort IS NULL, sort, rowid`).all<KeyResultRow>();
    return results.map((r) => ({ ...r, steps: JSON.parse(r.steps) as KeyResult["steps"] }));
  }

  async createKeyResult(input: NewKeyResult): Promise<StoreResult<KeyResult>> {
    const r = newKeyResult(input, await this.listObjectives(), this.ctx());
    if (!r.ok) return r;
    await this.db.batch([this.upsertKeyResult(r.value)]);
    return ok(r.value);
  }

  async updateKeyResult(id: string, patch: KeyResultPatch): Promise<StoreResult<KeyResult>> {
    const current = (await this.listKeyResults()).find((k) => k.id === id);
    if (!current) return err({ code: "not_found" as const, id });
    const r = editKeyResult(current, patch, this.ctx());
    if (!r.ok) return r;
    if (r.value !== current) await this.db.batch([this.upsertKeyResult(r.value)]);
    return ok(r.value);
  }

  async moveKeyResult(id: string, to: KeyResultMove): Promise<StoreResult<void>> {
    const r = moveKeyResult(await this.listKeyResults(), await this.listObjectives(), id, to, this.ctx());
    if (!r.ok) return r;
    const moved = r.value.find((x) => x.id === id)!;
    await this.db.batch([
      this.db.prepare("UPDATE key_results SET objective_id = ?, updated_at = ? WHERE id = ?").bind(moved.objective_id, moved.updated_at, id),
      this.saveOrder("key_results", r.value),
    ]);
    return ok(undefined);
  }

  async deleteKeyResult(id: string): Promise<StoreResult<void>> {
    const found = await this.db.prepare("SELECT id FROM key_results WHERE id = ?").bind(id).first();
    if (!found) return err({ code: "not_found" as const, id });
    await this.db.batch([
      this.db.prepare("UPDATE items SET key_result_id = NULL, updated_at = ? WHERE key_result_id = ?").bind(this.clock(), id),
      this.db.prepare("DELETE FROM key_results WHERE id = ?").bind(id),
    ]);
    return ok(undefined);
  }

  // ---------- KPIs ----------

  async listKpis(): Promise<Kpi[]> {
    const { results } = await this.db.prepare(`SELECT ${KPI_COLUMNS} FROM kpis ORDER BY sort IS NULL, sort, rowid`).all<Kpi>();
    return results;
  }

  private upsertKpi(k: Kpi) {
    return this.db
      .prepare(
        `INSERT INTO kpis (${KPI_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET label = excluded.label, unit = excluded.unit, better = excluded.better, current = excluded.current, target = excluded.target, updated_at = excluded.updated_at`,
      )
      .bind(k.id, k.org, k.label, k.unit, k.better, k.current, k.target, k.updated_at);
  }

  async createKpi(input: NewKpi): Promise<StoreResult<Kpi>> {
    const r = newKpi(input, this.ctx());
    if (!r.ok) return r;
    await this.db.batch([this.upsertKpi(r.value)]);
    return ok(r.value);
  }

  async updateKpi(id: string, patch: KpiPatch): Promise<StoreResult<Kpi>> {
    const current = (await this.listKpis()).find((k) => k.id === id);
    if (!current) return err({ code: "not_found" as const, id });
    const r = editKpi(current, patch, this.ctx());
    if (!r.ok) return r;
    await this.db.batch([this.upsertKpi(r.value)]);
    return ok(r.value);
  }

  async moveKpi(id: string, to: KpiMove): Promise<StoreResult<void>> {
    const r = moveKpi(await this.listKpis(), id, to, this.ctx());
    if (!r.ok) return r;
    const moved = r.value.find((x) => x.id === id)!;
    await this.db.batch([
      this.db.prepare("UPDATE kpis SET org = ?, updated_at = ? WHERE id = ?").bind(moved.org, moved.updated_at, id),
      this.saveOrder("kpis", r.value),
    ]);
    return ok(undefined);
  }

  async deleteKpi(id: string): Promise<StoreResult<void>> {
    const found = await this.db.prepare("SELECT id FROM kpis WHERE id = ?").bind(id).first();
    if (!found) return err({ code: "not_found" as const, id });
    await this.db.batch([this.db.prepare("DELETE FROM kpis WHERE id = ?").bind(id)]);
    return ok(undefined);
  }

  // ---------- snapshots ----------

  async listSnapshots(): Promise<WeekSnapshot[]> {
    const { results } = await this.db
      .prepare(
        "SELECT s.week_id, s.signal_pct, s.counts, s.closed_at, s.corrected_at FROM week_snapshots s JOIN weeks w ON w.id = s.week_id ORDER BY w.start_date",
      )
      .all<SnapshotRow>();
    return results.map(snapshotFromRow);
  }

  private upsertSnapshot(s: WeekSnapshot, now: string) {
    return this.db
      .prepare(
        "INSERT INTO week_snapshots (week_id, signal_pct, counts, closed_at, corrected_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(week_id) DO UPDATE SET signal_pct = excluded.signal_pct, counts = excluded.counts, corrected_at = excluded.corrected_at, updated_at = excluded.updated_at",
      )
      .bind(s.week_id, s.signal_pct, JSON.stringify(s.counts), s.closed_at, s.corrected_at, now);
  }

  async snapshotEndedWeeks(today: string): Promise<WeekSnapshot[]> {
    if (!isoDateSchema.safeParse(today).success) return [];
    // Only ended weeks with no snapshot need their items loaded; on most loads that is none.
    const { results } = await this.db
      .prepare(
        "SELECT id, start_date, end_date, focus_areas FROM weeks WHERE end_date < ? AND id NOT IN (SELECT week_id FROM week_snapshots) ORDER BY start_date",
      )
      .bind(today)
      .all<WeekRow>();
    if (results.length === 0) return [];
    const weeks = results.map(weekFromRow);
    const items = (await Promise.all(weeks.map((w) => this.itemsOfWeek(w.id)))).flat();
    const now = this.clock();
    const due = snapshotsDue(weeks, [], items, today, now);
    if (due.length === 0) return [];
    await this.db.batch([
      // INSERT OR IGNORE keeps two loads at once from writing a week twice.
      ...due.map((s) =>
        this.db
          .prepare(
            "INSERT OR IGNORE INTO week_snapshots (week_id, signal_pct, counts, closed_at, corrected_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?)",
          )
          .bind(s.week_id, s.signal_pct, JSON.stringify(s.counts), s.closed_at, now),
      ),
      ...due.map((s) =>
        this.db.prepare("UPDATE weeks SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ?").bind(now, now, s.week_id),
      ),
    ]);
    return due;
  }

  async correctSnapshot(sunday: string): Promise<StoreResult<WeekSnapshot | null>> {
    const week = await this.weekByStart(sunday);
    if (!week) return err({ code: "week_not_found" as const, start_date: sunday });
    const row = await this.db
      .prepare("SELECT week_id, signal_pct, counts, closed_at, corrected_at FROM week_snapshots WHERE week_id = ?")
      .bind(week.id)
      .first<SnapshotRow>();
    if (!row) return ok(null);
    const now = this.clock();
    const next = recalculateSnapshot(snapshotFromRow(row), await this.itemsOfWeek(week.id), now);
    await this.db.batch([this.upsertSnapshot(next, now)]);
    return ok(next);
  }
}

export function createD1Store(db: D1Like, options?: D1StoreOptions): PlannerStore {
  return new D1Store(db, options);
}
