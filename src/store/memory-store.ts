/**
 * In-memory `PlannerStore` for tests. Every rule is delegated to `src/domain`;
 * this file only holds state, validates input and copies records in and out.
 */
import { compareDates } from "../domain/dates";
import {
  confirmDayPlan as domainConfirm,
  draftDayPlan,
  setFreeTextDone,
  swapEntry,
  type SwapChoice,
} from "../domain/day";
import type { DomainContext } from "../domain/events";
import {
  createItem as domainCreateItem,
  editItem,
  setStatus,
  setTargetDate,
} from "../domain/items";
import { orgKind, type OrgId } from "../domain/orgs";
import { err, ok } from "../domain/result";
import { isASlot, requiredOrgKind } from "../domain/slots";
import {
  boardCheckSchema,
  dayPlanSchema,
  focusAreaPositionSchema,
  isoDateSchema,
  itemStatusSchema,
  sundaySchema,
  orgIdSchema,
  slotSchema,
  topPositionSchema,
  type BoardCheck,
  type Connection,
  type DayPlan,
  type FocusAreaPosition,
  type Item,
  type ItemEvent,
  type Slot,
  type SlotAssignment,
  type TopPosition,
  type Week,
} from "../domain/types";
import {
  assignToSlot,
  clearFromSlot,
  renameFocusArea,
  startWeek as domainStartWeek,
  type PlannerState,
  type PlannerUpdate,
} from "../domain/week";
import type {
  ConnectionPatch,
  DayPlanRange,
  ItemFilter,
  ItemPatch,
  NewConnectionInput,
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
  connections: Connection[];
  weeks: Week[];
  assignments: SlotAssignment[];
  events: ItemEvent[];
  plans: DayPlan[];
  counter: number;
};

const copy = <T>(value: T): T => structuredClone(value);

const invalid = (message: string) => err({ code: "invalid" as const, message });

export class MemoryStore implements PlannerStore {
  private items: Item[] = [];
  private connections: Connection[] = [];
  private weeks: Week[] = [];
  private assignments: SlotAssignment[] = [];
  private events: ItemEvent[] = [];
  private plans: DayPlan[] = [];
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
      connections: this.connections,
      weeks: this.weeks,
      assignments: this.assignments,
      events: this.events,
      plans: this.plans,
      counter: this.counter,
    });
  }

  /** Replace all state with a (validated) snapshot. */
  restore(snap: MemorySnapshot): void {
    const s = copy(snap);
    this.items = s.items;
    this.connections = s.connections;
    this.weeks = s.weeks;
    this.assignments = s.assignments;
    this.events = s.events;
    this.plans = s.plans;
    this.counter = s.counter;
  }

  private ctx(): DomainContext {
    return { now: this.clock(), newId: this.idGen };
  }

  private state(): PlannerState {
    return {
      weeks: this.weeks,
      assignments: this.assignments,
      items: this.items,
      connections: this.connections,
    };
  }

  private commit(update: PlannerUpdate): void {
    this.weeks = update.weeks;
    this.assignments = update.assignments;
    this.items = update.items;
    this.connections = update.connections;
    this.events.push(...update.events);
  }

  private view(monday: string): WeekView {
    const week = this.weeks.find((w) => w.start_date === monday)!;
    return {
      week: copy(week),
      assignments: copy(this.assignments.filter((a) => a.monday === monday)),
    };
  }

  // ---------- items ----------

  async createItem(input: NewItemInput): Promise<StoreResult<Item>> {
    if (!input.title?.trim()) return invalid("Title is required");
    if (!orgIdSchema.safeParse(input.org).success) return invalid("Unknown org");
    if (input.target_date != null && !isoDateSchema.safeParse(input.target_date).success) {
      return invalid("Target date must be YYYY-MM-DD");
    }
    const { item, events } = domainCreateItem(
      { title: input.title, org: input.org, notes: input.notes, target_date: input.target_date },
      this.ctx(),
    );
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
    if (patch.target_date != null && !isoDateSchema.safeParse(patch.target_date).success) {
      return invalid("Target date must be YYYY-MM-DD");
    }
    if (patch.status !== undefined && !itemStatusSchema.safeParse(patch.status).success) {
      return invalid("Unknown status");
    }

    // An org change must still fit the A slot the item holds on its latest week.
    if (patch.org !== undefined && patch.org !== current.org) {
      const heldInA = this.assignments
        .filter((a) => a.item_id === id && isASlot(a.slot))
        .sort((a, b) => compareDates(b.monday, a.monday))[0];
      const required = heldInA ? requiredOrgKind(heldInA.slot) : null;
      if (heldInA && required && required !== orgKind(patch.org)) {
        return err({
          code: "wrong_org_kind",
          slot: heldInA.slot,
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
    step(editItem(item, { title: patch.title, notes: patch.notes, org: patch.org }, ctx));
    if (patch.target_date !== undefined) step(setTargetDate(item, patch.target_date, ctx));
    if (patch.status !== undefined) step(setStatus(item, patch.status, ctx));

    this.items = this.items.map((i) => (i.id === id ? item : i));
    this.events.push(...events);
    return ok(copy(item));
  }

  async deleteItem(id: string): Promise<StoreResult<void>> {
    if (!this.items.some((i) => i.id === id)) return err({ code: "not_found", id });
    this.items = this.items.filter((i) => i.id !== id);
    this.assignments = this.assignments.filter((a) => a.item_id !== id);
    this.events = this.events.filter((e) => e.item_id !== id);
    this.plans = this.plans.map((p) => ({
      ...p,
      entries: p.entries.filter((e) => e.item_id !== id),
    }));
    return ok(undefined);
  }

  async listItems(filter: ItemFilter = {}): Promise<Item[]> {
    const matches = (i: Item): boolean => {
      if (filter.org && i.org !== filter.org) return false;
      if (filter.priority && i.priority !== filter.priority) return false;
      if (filter.status && i.status !== filter.status) return false;
      if (filter.no_target_date && i.target_date !== null) return false;
      if (filter.target_from !== undefined) {
        if (i.target_date === null || compareDates(i.target_date, filter.target_from) < 0) return false;
      }
      if (filter.target_to !== undefined) {
        if (i.target_date === null || compareDates(i.target_date, filter.target_to) > 0) return false;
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

  async getWeek(monday: string): Promise<WeekView | null> {
    return this.weeks.some((w) => w.start_date === monday) ? this.view(monday) : null;
  }

  async listWeeks(): Promise<Week[]> {
    return copy([...this.weeks].sort((a, b) => compareDates(a.start_date, b.start_date)));
  }

  async startWeek(monday: string): Promise<StoreResult<StartedWeek>> {
    const result = domainStartWeek(this.state(), monday, this.ctx());
    if (!result.ok) return result;
    this.commit(result.value);
    return ok({
      ...this.view(monday),
      created: result.value.created,
      carriedFrom: result.value.carriedFrom,
    });
  }

  async assignSlot(monday: string, slot: Slot, id: string): Promise<StoreResult<WeekView>> {
    if (!slotSchema.safeParse(slot).success) return invalid("Unknown slot");
    if (!this.weeks.some((w) => w.start_date === monday)) return err({ code: "week_not_found", monday });
    const result = assignToSlot(this.state(), monday, slot, id, this.ctx());
    if (!result.ok) return result;
    this.commit(result.value);
    return ok(this.view(monday));
  }

  async clearSlot(monday: string, slot: Slot): Promise<StoreResult<WeekView>> {
    if (!slotSchema.safeParse(slot).success) return invalid("Unknown slot");
    if (!this.weeks.some((w) => w.start_date === monday)) return err({ code: "week_not_found", monday });
    const result = clearFromSlot(this.state(), monday, slot, this.ctx());
    if (!result.ok) return result;
    this.commit(result.value);
    return ok(this.view(monday));
  }

  async setFocusAreaName(
    monday: string,
    position: FocusAreaPosition,
    name: string | null,
  ): Promise<StoreResult<WeekView>> {
    if (!focusAreaPositionSchema.safeParse(position).success) return invalid("Position must be 1–3");
    const week = this.weeks.find((w) => w.start_date === monday);
    if (!week) return err({ code: "week_not_found", monday });
    this.weeks = this.weeks.map((w) => (w === week ? renameFocusArea(w, position, name) : w));
    return ok(this.view(monday));
  }

  async setBoardCheck(
    monday: string,
    answer: { passed: boolean; notes: string },
  ): Promise<StoreResult<BoardCheck>> {
    if (!sundaySchema.safeParse(monday).success) return invalid("Expected a Sunday");
    const week = this.weeks.find((w) => w.start_date === monday);
    if (!week) return err({ code: "week_not_found", monday });
    const check: BoardCheck = { passed: answer.passed, notes: answer.notes, answered_at: this.clock() };
    if (!boardCheckSchema.safeParse(check).success) return invalid("Invalid board check");
    this.weeks = this.weeks.map((w) => (w === week ? { ...w, board_check: check } : w));
    return ok(copy(check));
  }

  // ---------- connections ----------

  async createConnection(input: NewConnectionInput): Promise<StoreResult<Connection>> {
    if (!input.name?.trim()) return invalid("Name is required");
    if (!orgIdSchema.safeParse(input.org).success) return invalid("Unknown org");
    const connection: Connection = {
      id: this.idGen(),
      name: input.name.trim(),
      org: input.org as OrgId,
      note: input.note ?? "",
      done: false,
    };
    this.connections.push(connection);
    return ok(copy(connection));
  }

  async getConnection(id: string): Promise<Connection | null> {
    const c = this.connections.find((x) => x.id === id);
    return c ? copy(c) : null;
  }

  async listConnections(): Promise<Connection[]> {
    return copy(this.connections);
  }

  async updateConnection(id: string, patch: ConnectionPatch): Promise<StoreResult<Connection>> {
    const current = this.connections.find((c) => c.id === id);
    if (!current) return err({ code: "not_found", id });
    if (patch.name !== undefined && !patch.name.trim()) return invalid("Name is required");
    if (patch.org !== undefined && !orgIdSchema.safeParse(patch.org).success) {
      return invalid("Unknown org");
    }
    const next: Connection = {
      ...current,
      name: patch.name !== undefined ? patch.name.trim() : current.name,
      org: patch.org ?? current.org,
      note: patch.note ?? current.note,
      done: patch.done ?? current.done,
    };
    this.connections = this.connections.map((c) => (c.id === id ? next : c));
    return ok(copy(next));
  }

  async deleteConnection(id: string): Promise<StoreResult<void>> {
    if (!this.connections.some((c) => c.id === id)) return err({ code: "not_found", id });
    this.connections = this.connections.filter((c) => c.id !== id);
    this.assignments = this.assignments.filter((a) => a.item_id !== id);
    return ok(undefined);
  }

  // ---------- day plans ----------

  private stored(date: string): DayPlan | undefined {
    return this.plans.find((p) => p.date === date);
  }

  private currentPlan(date: string): DayPlan {
    return copy(this.stored(date) ?? draftDayPlan(this.items, this.assignments, date));
  }

  private put(plan: DayPlan): DayPlan {
    this.plans = [...this.plans.filter((p) => p.date !== plan.date), copy(plan)];
    return copy(plan);
  }

  async getDayPlan(date: string): Promise<DayPlan> {
    return this.currentPlan(date);
  }

  async listDayPlans(range: DayPlanRange): Promise<DayPlan[]> {
    return copy(
      this.plans
        .filter((p) => compareDates(p.date, range.from) >= 0 && compareDates(p.date, range.to) <= 0)
        .sort((a, b) => compareDates(a.date, b.date)),
    );
  }

  async saveDayPlan(plan: DayPlan): Promise<StoreResult<DayPlan>> {
    const parsed = dayPlanSchema.safeParse(plan);
    if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? "Invalid day plan");
    const seen = new Set<string>();
    for (const e of parsed.data.entries) {
      if (e.item_id === null) continue;
      if (!this.items.some((i) => i.id === e.item_id)) {
        return err({ code: "item_not_found", item_id: e.item_id });
      }
      if (seen.has(e.item_id)) {
        return err({ code: "duplicate_item", item_id: e.item_id, position: e.position });
      }
      seen.add(e.item_id);
    }
    if (parsed.data.status === "confirmed" && parsed.data.entries.length === 0) {
      return err({ code: "empty_plan", date: parsed.data.date });
    }
    return ok(this.put({ ...parsed.data, entries: [...parsed.data.entries].sort((a, b) => a.position - b.position) }));
  }

  async swapDayPlanEntry(
    date: string,
    position: TopPosition,
    choice: SwapChoice,
  ): Promise<StoreResult<DayPlan>> {
    if (!isoDateSchema.safeParse(date).success) return invalid("Date must be YYYY-MM-DD");
    if (!topPositionSchema.safeParse(position).success) return invalid("Position must be 1–3");
    const result = swapEntry(this.currentPlan(date), position, choice, this.items);
    if (!result.ok) return result;
    return ok(this.put(result.value));
  }

  async setDayPlanTextDone(
    date: string,
    position: TopPosition,
    done: boolean,
  ): Promise<StoreResult<DayPlan>> {
    if (!isoDateSchema.safeParse(date).success) return invalid("Date must be YYYY-MM-DD");
    const result = setFreeTextDone(this.currentPlan(date), position, done);
    if (!result.ok) return result;
    return ok(this.put(result.value));
  }

  async confirmDayPlan(date: string): Promise<StoreResult<DayPlan>> {
    if (!isoDateSchema.safeParse(date).success) return invalid("Date must be YYYY-MM-DD");
    const result = domainConfirm(this.currentPlan(date));
    if (!result.ok) return result;
    return ok(this.put(result.value));
  }
}

export function createMemoryStore(options?: MemoryStoreOptions): MemoryStore {
  return new MemoryStore(options);
}
