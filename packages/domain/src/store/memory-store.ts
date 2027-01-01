/**
 * In-memory `PlannerStore` for tests. Every rule is delegated to `src/domain`;
 * this file only holds state, validates input and copies records in and out.
 */
import {
  addCategory,
  checkItemCategory,
  DEFAULT_CATEGORIES,
  renameCategory,
  setCategoryRetired,
  type CategoryDef,
  type CategoryError,
} from "../categories";
import { compareDates } from "../dates";
import type { DomainContext } from "../events";
import {
  createItem as domainCreateItem,
  editItem,
  setStage,
  setStatus,
  setDueDate,
} from "../items";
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
} from "../okrs";
import { DEFAULT_SUMMARY_LAYOUT, normalizeLayout, type SummaryLayout } from "../summary-layout";
import { editKpi, newKpi, type KpiPatch, type NewKpi } from "../kpis";
import { moveKeyResult, moveKpi, moveObjective, type KeyResultMove, type KpiMove, type ObjectiveMove } from "../okr-order";
import { recalculateSnapshot, snapshotsDue } from "../signal";
import { orgKind } from "../orgs";
import { err, ok, type Result } from "../result";
import { isASlot, requiredOrgKind } from "../slots";
import {
  focusAreaPositionSchema,
  isoDateSchema,
  itemStageSchema,
  itemStatusSchema,
  orgIdSchema,
  slotSchema,
  type FocusAreaPosition,
  type Item,
  type ItemEvent,
  type KeyResult,
  type Kpi,
  type Objective,
  type Slot,
  type Week,
  type WeekSnapshot,
} from "../types";
import {
  assignmentsOf,
  assignToSlot,
  clearFromSlot,
  moveItem as domainMoveItem,
  type ItemMove,
  renameFocusArea,
  startWeek as domainStartWeek,
  type PlannerState,
  type PlannerUpdate,
} from "../week";
import type {
  ItemFilter,
  ItemPatch,
  NewItemInput,
  PlannerStore,
  StartedWeek,
  StoreResult,
  WeekView,
} from "./planner-store";

export type MemoryStoreOptions = {
  /** Current time as an ISO timestamp. Defaults to the real clock. */
  now?: () => string;
  /** Id generator. Defaults to a counter. */
  newId?: () => string;
};

export type MemorySnapshot = {
  items: Item[];
  weeks: Week[];
  events: ItemEvent[];
  counter: number;
  /** The subcategory list, or null while it is still the seeded default. */
  categories: CategoryDef[] | null;
  objectives?: Objective[];
  key_results?: KeyResult[];
  kpis?: Kpi[];
  snapshots?: WeekSnapshot[];
  /** Null while it is still the default. */
  summary_layout?: SummaryLayout | null;
};

const copy = <T>(value: T): T => structuredClone(value);

const invalid = (message: string) => err({ code: "invalid" as const, message });

export class MemoryStore implements PlannerStore {
  private items: Item[] = [];
  private weeks: Week[] = [];
  private events: ItemEvent[] = [];
  private categories: CategoryDef[] | null = null;
  private objectives: Objective[] = [];
  private keyResults: KeyResult[] = [];
  private kpis: Kpi[] = [];
  private snapshots: WeekSnapshot[] = [];
  private summaryLayout: SummaryLayout | null = null;
  private counter = 0;
  private readonly clock: () => string;
  private readonly idGen: () => string;

  constructor(options: MemoryStoreOptions = {}) {
    this.clock = options.now ?? (() => new Date().toISOString());
    this.idGen = options.newId ?? (() => `id${++this.counter}`);
  }

  /** Copy of all state, for persistence (file store). */
  snapshot(): MemorySnapshot {
    return copy({
      items: this.items,
      weeks: this.weeks,
      events: this.events,
      counter: this.counter,
      categories: this.categories,
      objectives: this.objectives,
      key_results: this.keyResults,
      kpis: this.kpis,
      snapshots: this.snapshots,
      summary_layout: this.summaryLayout,
    });
  }

  /** Replace all state with a (validated) snapshot. */
  restore(snap: MemorySnapshot): void {
    const s = copy(snap);
    this.items = s.items;
    this.weeks = s.weeks;
    this.events = s.events;
    this.counter = s.counter;
    this.categories = s.categories ?? null;
    this.objectives = s.objectives ?? [];
    this.keyResults = s.key_results ?? [];
    this.kpis = s.kpis ?? [];
    this.snapshots = s.snapshots ?? [];
    this.summaryLayout = s.summary_layout ?? null;
  }

  private ctx(): DomainContext {
    return { now: this.clock(), newId: this.idGen };
  }

  private state(): PlannerState {
    return { weeks: this.weeks, items: this.items };
  }

  /** Slot assignments of every week, derived from items. */
  private get assignments() {
    return assignmentsOf(this.state());
  }

  private commit(update: PlannerUpdate): void {
    this.weeks = update.weeks;
    this.items = update.items;
    this.events.push(...update.events);
  }

  private view(sunday: string): WeekView {
    const week = this.weeks.find((w) => w.start_date === sunday)!;
    return {
      week: copy(week),
      assignments: copy(this.assignments.filter((a) => a.start_date === sunday)),
    };
  }

  // ---------- items ----------

  async createItem(input: NewItemInput): Promise<StoreResult<Item>> {
    if (!input.title?.trim()) return invalid("Title is required");
    if (!orgIdSchema.safeParse(input.org).success) return invalid("Unknown org");
    if (input.due_date != null && !isoDateSchema.safeParse(input.due_date).success) {
      return invalid("Due date must be YYYY-MM-DD");
    }
    const week = input.sunday === undefined ? null : this.weeks.find((w) => w.start_date === input.sunday);
    if (input.sunday !== undefined && !week) return err({ code: "week_not_found", start_date: input.sunday });
    const badCategory = checkItemCategory(this.categoryList(), null, input.category ?? null);
    if (badCategory) return err(badCategory);
    const created = domainCreateItem(
      { title: input.title, sub: input.sub, org: input.org, notes: input.notes, due_date: input.due_date, category: input.category },
      this.ctx(),
    );
    const { events } = created;
    const item = week ? { ...created.item, week_id: week.id } : created.item;
    this.items.push(item);
    this.events.push(...events);
    return ok(copy(item));
  }

  async getItem(id: string): Promise<Item | null> {
    const item = this.items.find((i) => i.id === id);
    return item ? copy(item) : null;
  }

  async updateItem(id: string, patch: ItemPatch): Promise<StoreResult<Item>> {
    const current = this.items.find((i) => i.id === id);
    if (!current) return err({ code: "not_found", id });
    if (patch.title !== undefined && !patch.title.trim()) return invalid("Title is required");
    if (patch.org !== undefined && !orgIdSchema.safeParse(patch.org).success) {
      return invalid("Unknown org");
    }
    if (patch.due_date != null && !isoDateSchema.safeParse(patch.due_date).success) {
      return invalid("Due date must be YYYY-MM-DD");
    }
    if (patch.status !== undefined && !itemStatusSchema.safeParse(patch.status).success) {
      return invalid("Unknown status");
    }
    if (patch.stage !== undefined && !itemStageSchema.safeParse(patch.stage).success) return invalid("Unknown stage");
    if (patch.category !== undefined) {
      const badCategory = checkItemCategory(this.categoryList(), current.category, patch.category);
      if (badCategory) return err(badCategory);
    }
    if (patch.key_result_id != null && !this.keyResults.some((k) => k.id === patch.key_result_id)) {
      return err({ code: "not_found" as const, id: patch.key_result_id });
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

    this.items = this.items.map((i) => (i.id === id ? item : i));
    this.events.push(...events);
    return ok(copy(item));
  }

  async deleteItem(id: string): Promise<StoreResult<void>> {
    if (!this.items.some((i) => i.id === id)) return err({ code: "not_found", id });
    this.items = this.items.filter((i) => i.id !== id);
    this.events = this.events.filter((e) => e.item_id !== id);
    return ok(undefined);
  }

  async listItems(filter: ItemFilter = {}): Promise<Item[]> {
    const matches = (i: Item): boolean => {
      if (filter.org && i.org !== filter.org) return false;
      if (filter.priority && i.priority !== filter.priority) return false;
      if (filter.status && i.status !== filter.status) return false;
      if (filter.week_id !== undefined && i.week_id !== filter.week_id) return false;
      if (filter.category !== undefined && i.category !== filter.category) return false;
      if (filter.no_due_date && i.due_date !== null) return false;
      if (filter.due_from !== undefined) {
        if (i.due_date === null || compareDates(i.due_date, filter.due_from) < 0) return false;
      }
      if (filter.due_to !== undefined) {
        if (i.due_date === null || compareDates(i.due_date, filter.due_to) > 0) return false;
      }
      return true;
    };
    // Array.prototype.sort is stable, so equal timestamps keep creation order.
    return copy(
      this.items
        .filter(matches)
        .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0)),
    );
  }

  async listItemEvents(item_id?: string): Promise<ItemEvent[]> {
    const events = item_id ? this.events.filter((e) => e.item_id === item_id) : this.events;
    return copy([...events].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)));
  }

  // ---------- weeks and slots ----------

  async getWeek(sunday: string): Promise<WeekView | null> {
    return this.weeks.some((w) => w.start_date === sunday) ? this.view(sunday) : null;
  }

  async listWeeks(): Promise<Week[]> {
    return copy([...this.weeks].sort((a, b) => compareDates(a.start_date, b.start_date)));
  }

  async startWeek(sunday: string): Promise<StoreResult<StartedWeek>> {
    const result = domainStartWeek(this.state(), sunday, this.ctx());
    if (!result.ok) return result;
    this.commit(result.value);
    return ok({
      ...this.view(sunday),
      created: result.value.created,
      carriedFrom: result.value.carriedFrom,
    });
  }

  async assignSlot(sunday: string, slot: Slot, id: string): Promise<StoreResult<WeekView>> {
    if (!slotSchema.safeParse(slot).success) return invalid("Unknown slot");
    if (!this.weeks.some((w) => w.start_date === sunday)) return err({ code: "week_not_found", start_date: sunday });
    const result = assignToSlot(this.state(), sunday, slot, id, this.ctx());
    if (!result.ok) return result;
    this.commit(result.value);
    return ok(this.view(sunday));
  }

  async clearSlot(sunday: string, slot: Slot): Promise<StoreResult<WeekView>> {
    if (!slotSchema.safeParse(slot).success) return invalid("Unknown slot");
    if (!this.weeks.some((w) => w.start_date === sunday)) return err({ code: "week_not_found", start_date: sunday });
    const result = clearFromSlot(this.state(), sunday, slot, this.ctx());
    if (!result.ok) return result;
    this.commit(result.value);
    return ok(this.view(sunday));
  }

  // ---------- subcategories (settings) ----------

  private categoryList(): CategoryDef[] {
    return this.categories ?? DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  }

  async listCategories(): Promise<CategoryDef[]> {
    return copy(this.categoryList());
  }

  private saveCategories(result: Result<CategoryDef[], CategoryError>): StoreResult<CategoryDef[]> {
    if (!result.ok) return result.error.code === "not_found" ? err(result.error) : invalid(result.error.message);
    this.categories = result.value;
    return ok(copy(result.value));
  }

  async addCategory(label: string): Promise<StoreResult<CategoryDef[]>> {
    return this.saveCategories(addCategory(this.categoryList(), label));
  }

  async renameCategory(id: string, label: string): Promise<StoreResult<CategoryDef[]>> {
    return this.saveCategories(renameCategory(this.categoryList(), id, label));
  }

  async setCategoryRetired(id: string, retired: boolean): Promise<StoreResult<CategoryDef[]>> {
    return this.saveCategories(setCategoryRetired(this.categoryList(), id, retired));
  }

  async moveItem(sunday: string, id: string, move: ItemMove): Promise<StoreResult<WeekView>> {
    if (move.to !== undefined && move.to !== "C" && !slotSchema.safeParse(move.to).success) return invalid("Unknown slot");
    if (move.stage !== undefined && !itemStageSchema.safeParse(move.stage).success) return invalid("Unknown stage");
    if (move.due_date != null && !isoDateSchema.safeParse(move.due_date).success) return invalid("Due date must be YYYY-MM-DD");
    if (move.index !== undefined && !Number.isInteger(move.index)) return invalid("Index must be a whole number");
    const result = domainMoveItem(this.state(), sunday, id, move, this.ctx());
    if (!result.ok) return result;
    this.commit(result.value);
    return ok(this.view(sunday));
  }

  async setFocusAreaName(
    sunday: string,
    position: FocusAreaPosition,
    name: string | null,
  ): Promise<StoreResult<WeekView>> {
    if (!focusAreaPositionSchema.safeParse(position).success) return invalid("Position must be 1–3");
    const week = this.weeks.find((w) => w.start_date === sunday);
    if (!week) return err({ code: "week_not_found", start_date: sunday });
    this.weeks = this.weeks.map((w) => (w === week ? renameFocusArea(w, position, name) : w));
    return ok(this.view(sunday));
  }

  async getSummaryLayout(): Promise<SummaryLayout> {
    return copy(this.summaryLayout ?? DEFAULT_SUMMARY_LAYOUT);
  }

  async saveSummaryLayout(layout: SummaryLayout): Promise<StoreResult<SummaryLayout>> {
    this.summaryLayout = normalizeLayout(layout);
    return ok(copy(this.summaryLayout));
  }

  // ---------- objectives and key results ----------

  async listObjectives(): Promise<Objective[]> {
    return copy(this.objectives);
  }

  async createObjective(input: NewObjective): Promise<StoreResult<Objective>> {
    const r = newObjective(input, this.objectives, this.ctx());
    if (!r.ok) return r;
    this.objectives.push(r.value);
    return ok(copy(r.value));
  }

  async updateObjective(id: string, patch: ObjectivePatch): Promise<StoreResult<Objective>> {
    const current = this.objectives.find((o) => o.id === id);
    if (!current) return err({ code: "not_found" as const, id });
    const r = editObjective(current, patch, this.objectives, this.ctx());
    if (!r.ok) return r;
    this.objectives = this.objectives.map((o) => (o.id === id ? r.value : o));
    return ok(copy(r.value));
  }

  async moveObjective(id: string, to: ObjectiveMove): Promise<StoreResult<void>> {
    const r = moveObjective(this.objectives, id, to, this.ctx());
    if (!r.ok) return r;
    this.objectives = r.value;
    return ok(undefined);
  }

  async deleteObjective(id: string): Promise<StoreResult<void>> {
    if (!this.objectives.some((o) => o.id === id)) return err({ code: "not_found" as const, id });
    const { keyResultIds, orphanIds } = objectiveCascade(id, this.objectives, this.keyResults);
    const now = this.clock();
    this.unlinkItems(new Set(keyResultIds), now);
    this.keyResults = this.keyResults.filter((k) => !keyResultIds.includes(k.id));
    this.objectives = this.objectives
      .filter((o) => o.id !== id)
      .map((o) => (orphanIds.includes(o.id) ? { ...o, parent_id: null, updated_at: now } : o));
    return ok(undefined);
  }

  async listKeyResults(): Promise<KeyResult[]> {
    return copy(this.keyResults);
  }

  async createKeyResult(input: NewKeyResult): Promise<StoreResult<KeyResult>> {
    const r = newKeyResult(input, this.objectives, this.ctx());
    if (!r.ok) return r;
    this.keyResults.push(r.value);
    return ok(copy(r.value));
  }

  async updateKeyResult(id: string, patch: KeyResultPatch): Promise<StoreResult<KeyResult>> {
    const current = this.keyResults.find((k) => k.id === id);
    if (!current) return err({ code: "not_found" as const, id });
    const r = editKeyResult(current, patch, this.ctx());
    if (!r.ok) return r;
    this.keyResults = this.keyResults.map((k) => (k.id === id ? r.value : k));
    return ok(copy(r.value));
  }

  async moveKeyResult(id: string, to: KeyResultMove): Promise<StoreResult<void>> {
    const r = moveKeyResult(this.keyResults, this.objectives, id, to, this.ctx());
    if (!r.ok) return r;
    this.keyResults = r.value;
    return ok(undefined);
  }

  async deleteKeyResult(id: string): Promise<StoreResult<void>> {
    if (!this.keyResults.some((k) => k.id === id)) return err({ code: "not_found" as const, id });
    this.unlinkItems(new Set([id]), this.clock());
    this.keyResults = this.keyResults.filter((k) => k.id !== id);
    return ok(undefined);
  }

  private unlinkItems(keyResultIds: Set<string>, now: string): void {
    this.items = this.items.map((i) =>
      i.key_result_id !== null && keyResultIds.has(i.key_result_id) ? { ...i, key_result_id: null, updated_at: now } : i,
    );
  }

  // ---------- KPIs ----------

  async listKpis(): Promise<Kpi[]> {
    return copy(this.kpis);
  }

  async createKpi(input: NewKpi): Promise<StoreResult<Kpi>> {
    const r = newKpi(input, this.ctx());
    if (!r.ok) return r;
    this.kpis.push(r.value);
    return ok(copy(r.value));
  }

  async updateKpi(id: string, patch: KpiPatch): Promise<StoreResult<Kpi>> {
    const current = this.kpis.find((k) => k.id === id);
    if (!current) return err({ code: "not_found" as const, id });
    const r = editKpi(current, patch, this.ctx());
    if (!r.ok) return r;
    this.kpis = this.kpis.map((k) => (k.id === id ? r.value : k));
    return ok(copy(r.value));
  }

  async moveKpi(id: string, to: KpiMove): Promise<StoreResult<void>> {
    const r = moveKpi(this.kpis, id, to, this.ctx());
    if (!r.ok) return r;
    this.kpis = r.value;
    return ok(undefined);
  }

  async deleteKpi(id: string): Promise<StoreResult<void>> {
    if (!this.kpis.some((k) => k.id === id)) return err({ code: "not_found" as const, id });
    this.kpis = this.kpis.filter((k) => k.id !== id);
    return ok(undefined);
  }

  // ---------- snapshots ----------

  async listSnapshots(): Promise<WeekSnapshot[]> {
    const start = new Map(this.weeks.map((w) => [w.id, w.start_date]));
    return copy([...this.snapshots].sort((a, b) => compareDates(start.get(a.week_id) ?? "", start.get(b.week_id) ?? "")));
  }

  async snapshotEndedWeeks(today: string): Promise<WeekSnapshot[]> {
    if (!isoDateSchema.safeParse(today).success) return [];
    const due = snapshotsDue(this.weeks, this.snapshots, this.items, today, this.clock());
    this.snapshots.push(...due);
    return copy(due);
  }

  async correctSnapshot(sunday: string): Promise<StoreResult<WeekSnapshot | null>> {
    const week = this.weeks.find((w) => w.start_date === sunday);
    if (!week) return err({ code: "week_not_found" as const, start_date: sunday });
    const current = this.snapshots.find((s) => s.week_id === week.id);
    if (!current) return ok(null);
    const next = recalculateSnapshot(current, this.items, this.clock());
    this.snapshots = this.snapshots.map((s) => (s === current ? next : s));
    return ok(copy(next));
  }
}

export function createMemoryStore(options?: MemoryStoreOptions): MemoryStore {
  return new MemoryStore(options);
}
