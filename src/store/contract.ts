/**
 * Reusable contract suite for every `PlannerStore` implementation.
 * Call `runStoreContract("name", factory)` from a `*.test.ts` file. The factory
 * gets a controllable clock and must return a fresh, empty store each call.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Item } from "../domain/types";
import type { OrgId } from "../domain/orgs";
import type { PlannerStore, StoreError, StoreResult } from "./planner-store";

export type ContractClock = {
  /** The current time; pass it as the store's clock. */
  now: () => string;
  /** Set the current time. */
  set: (iso: string) => void;
};

export type StoreFactory = (clock: ContractClock) => PlannerStore | Promise<PlannerStore>;

const W1 = "2026-11-09"; // Monday
const W2 = "2026-11-16";
const T0 = "2026-11-09T09:00:00.000Z";

function value<T>(r: StoreResult<T>): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.error)}`);
  return r.value;
}

function errorOf<T>(r: StoreResult<T>): StoreError {
  if (r.ok) throw new Error("expected an error, got ok");
  return r.error;
}

export function runStoreContract(name: string, factory: StoreFactory): void {
  describe(`PlannerStore contract: ${name}`, () => {
    let store: PlannerStore;
    let clock: ContractClock;

    beforeEach(async () => {
      let t = T0;
      clock = { now: () => t, set: (iso) => (t = iso) };
      store = await factory(clock);
    });

    const mk = async (title: string, org: OrgId = "truda", extra: { target_date?: string } = {}) =>
      value(await store.createItem({ title, org, ...extra }));

    // ---------- items ----------

    describe("items", () => {
      it("creates an open C item with a created event", async () => {
        const item = await mk("  Write plan  ", "theorem");
        expect(item).toMatchObject({
          title: "Write plan",
          org: "theorem",
          priority: "C",
          status: "open",
          move_count: 0,
          notes: "",
          target_date: null,
          completed_at: null,
        });
        expect(item.id).toBeTruthy();
        expect(await store.getItem(item.id)).toEqual(item);
        const events = await store.listItemEvents(item.id);
        expect(events.map((e) => e.kind)).toEqual(["created"]);
      });

      it("rejects an empty title, unknown org and bad date", async () => {
        expect(errorOf(await store.createItem({ title: "  ", org: "truda" })).code).toBe("invalid");
        expect(
          errorOf(await store.createItem({ title: "x", org: "nope" as OrgId })).code,
        ).toBe("invalid");
        expect(
          errorOf(await store.createItem({ title: "x", org: "truda", target_date: "2026-13-40" })).code,
        ).toBe("invalid");
      });

      it("returns null for a missing item", async () => {
        expect(await store.getItem("nope")).toBeNull();
      });

      it("returns copies: mutating a result never changes the store", async () => {
        const item = await mk("A");
        item.title = "changed";
        expect((await store.getItem(item.id))!.title).toBe("A");
        const listed = await store.listItems();
        listed[0]!.title = "changed";
        expect((await store.getItem(item.id))!.title).toBe("A");
      });

      it("updates title, notes and org", async () => {
        const item = await mk("A");
        clock.set("2026-11-09T10:00:00.000Z");
        const next = value(await store.updateItem(item.id, { title: " B ", notes: "n", org: "arena" }));
        expect(next).toMatchObject({ title: "B", notes: "n", org: "arena", updated_at: "2026-11-09T10:00:00.000Z" });
        expect(await store.getItem(item.id)).toEqual(next);
      });

      it("rejects invalid updates and unknown ids", async () => {
        const item = await mk("A");
        expect(errorOf(await store.updateItem(item.id, { title: " " })).code).toBe("invalid");
        expect(errorOf(await store.updateItem("nope", { title: "x" })).code).toBe("not_found");
      });

      it("counts only later target dates as moves", async () => {
        const item = await mk("A");
        let r = value(await store.updateItem(item.id, { target_date: "2026-11-12" }));
        expect(r.move_count).toBe(0); // first date
        r = value(await store.updateItem(item.id, { target_date: "2026-11-14" }));
        expect(r.move_count).toBe(1); // later
        r = value(await store.updateItem(item.id, { target_date: "2026-11-13" }));
        expect(r.move_count).toBe(1); // earlier
        r = value(await store.updateItem(item.id, { target_date: null }));
        expect(r.move_count).toBe(1); // cleared
        const kinds = (await store.listItemEvents(item.id)).map((e) => e.kind);
        expect(kinds).toEqual([
          "created",
          "target_changed",
          "target_moved",
          "target_changed",
          "target_changed",
        ]);
      });

      it("sets and clears completed_at with status, with events", async () => {
        const item = await mk("A");
        clock.set("2026-11-10T12:00:00.000Z");
        let r = value(await store.updateItem(item.id, { status: "done" }));
        expect(r.status).toBe("done");
        expect(r.completed_at).toBe("2026-11-10T12:00:00.000Z");
        r = value(await store.updateItem(item.id, { status: "open" }));
        expect(r.completed_at).toBeNull();
        const events = (await store.listItemEvents(item.id)).filter((e) => e.kind === "status_changed");
        expect(events.map((e) => [e.from, e.to])).toEqual([
          ["open", "done"],
          ["done", "open"],
        ]);
      });

      it("refuses an org change that breaks the A slot rule", async () => {
        const item = await mk("A", "truda");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "A1", item.id));
        const e = errorOf(await store.updateItem(item.id, { org: "personal" }));
        expect(e.code).toBe("wrong_org_kind");
        expect((await store.getItem(item.id))!.org).toBe("truda");
        // Same kind is fine.
        expect(value(await store.updateItem(item.id, { org: "arena" })).org).toBe("arena");
      });

      it("deletes an item with its slot, events and top-3 entries", async () => {
        const keep = await mk("keep");
        const item = await mk("gone");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "A1", item.id));
        value(await store.swapDayPlanEntry(W1, 1, { item_id: item.id }));
        value(await store.swapDayPlanEntry(W1, 2, { item_id: keep.id }));
        value(await store.deleteItem(item.id));
        expect(await store.getItem(item.id)).toBeNull();
        expect((await store.getWeek(W1))!.assignments).toEqual([]);
        expect(await store.listItemEvents(item.id)).toEqual([]);
        const plan = await store.getDayPlan(W1);
        expect(plan.entries.map((e) => e.item_id)).toEqual([keep.id]);
        expect(errorOf(await store.deleteItem(item.id)).code).toBe("not_found");
      });

      it("lists in creation order and filters by org, priority, status and date", async () => {
        clock.set("2026-11-09T09:00:00.000Z");
        const a = await mk("a", "truda", { target_date: "2026-11-10" });
        clock.set("2026-11-09T09:01:00.000Z");
        const b = await mk("b", "personal", { target_date: "2026-11-12" });
        clock.set("2026-11-09T09:02:00.000Z");
        const c = await mk("c", "truda");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "A1", a.id));
        value(await store.updateItem(c.id, { status: "dropped" }));

        const ids = async (f?: Parameters<PlannerStore["listItems"]>[0]) =>
          (await store.listItems(f)).map((i: Item) => i.id);

        expect(await ids()).toEqual([a.id, b.id, c.id]);
        expect(await ids({ org: "truda" })).toEqual([a.id, c.id]);
        expect(await ids({ priority: "A" })).toEqual([a.id]);
        expect(await ids({ priority: "C" })).toEqual([b.id, c.id]);
        expect(await ids({ status: "dropped" })).toEqual([c.id]);
        expect(await ids({ target_from: "2026-11-11" })).toEqual([b.id]);
        expect(await ids({ target_to: "2026-11-10" })).toEqual([a.id]);
        expect(await ids({ target_from: "2026-11-10", target_to: "2026-11-12" })).toEqual([a.id, b.id]);
        expect(await ids({ no_target_date: true })).toEqual([c.id]);
        expect(await ids({ org: "truda", status: "open" })).toEqual([a.id]);
      });

      it("lists events for all items oldest first", async () => {
        const a = await mk("a");
        clock.set("2026-11-09T10:00:00.000Z");
        const b = await mk("b");
        const all = await store.listItemEvents();
        expect(all.map((e) => e.item_id)).toEqual([a.id, b.id]);
        expect(await store.listItemEvents("nope")).toEqual([]);
      });
    });

    // ---------- weeks and slots ----------

    describe("weeks and slots", () => {
      it("has no week until it is started", async () => {
        expect(await store.getWeek(W1)).toBeNull();
        expect(await store.listWeeks()).toEqual([]);
      });

      it("starts an empty week and is idempotent", async () => {
        const first = value(await store.startWeek(W1));
        expect(first).toMatchObject({ created: true, carriedFrom: null });
        expect(first.week).toEqual({ monday: W1, focus_areas: [], board_check: null });
        expect(first.assignments).toEqual([]);
        const again = value(await store.startWeek(W1));
        expect(again.created).toBe(false);
        expect((await store.listWeeks()).map((w) => w.monday)).toEqual([W1]);
      });

      it("rejects a start date that isn't a Monday", async () => {
        expect(errorOf(await store.startWeek("2026-11-10")).code).toBe("not_a_monday");
      });

      it("assigns a slot and sets priority and events", async () => {
        const item = await mk("a", "truda");
        value(await store.startWeek(W1));
        const view = value(await store.assignSlot(W1, "A1", item.id));
        expect(view.assignments).toEqual([{ monday: W1, slot: "A1", item_id: item.id, carried: false }]);
        expect((await store.getItem(item.id))!.priority).toBe("A");
        const events = await store.listItemEvents(item.id);
        expect(events.map((e) => [e.kind, e.from, e.to])).toEqual([
          ["created", null, "C"],
          ["slot_changed", null, "A1"],
          ["priority_changed", "C", "A"],
        ]);
      });

      it("fails on an unstarted week or unknown ids", async () => {
        const item = await mk("a");
        expect(errorOf(await store.assignSlot(W1, "A1", item.id)).code).toBe("week_not_found");
        expect(errorOf(await store.clearSlot(W1, "A1")).code).toBe("week_not_found");
        value(await store.startWeek(W1));
        expect(errorOf(await store.assignSlot(W1, "A1", "nope")).code).toBe("not_found");
      });

      it("enforces A1–A2 business and A3–A4 personal", async () => {
        const biz = await mk("biz", "arena");
        const per = await mk("per", "personal");
        value(await store.startWeek(W1));
        expect(errorOf(await store.assignSlot(W1, "A3", biz.id)).code).toBe("wrong_org_kind");
        expect(errorOf(await store.assignSlot(W1, "A1", per.id)).code).toBe("wrong_org_kind");
        value(await store.assignSlot(W1, "A2", biz.id));
        value(await store.assignSlot(W1, "A4", per.id));
        value(await store.assignSlot(W1, "B1", per.id)); // B takes any org
      });

      it("refuses items that aren't open", async () => {
        const item = await mk("a");
        value(await store.updateItem(item.id, { status: "done" }));
        value(await store.startWeek(W1));
        expect(errorOf(await store.assignSlot(W1, "B1", item.id)).code).toBe("item_not_open");
      });

      it("moves an item out of its old slot and demotes a displaced one to C", async () => {
        const a = await mk("a");
        const b = await mk("b");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "A1", a.id));
        value(await store.assignSlot(W1, "B1", b.id));
        const view = value(await store.assignSlot(W1, "B1", a.id)); // a moves A1 → B1, b displaced
        expect(view.assignments).toEqual([{ monday: W1, slot: "B1", item_id: a.id, carried: false }]);
        expect((await store.getItem(a.id))!.priority).toBe("B");
        expect((await store.getItem(b.id))!.priority).toBe("C");
      });

      it("clears a slot and the item becomes C; clearing an empty slot is fine", async () => {
        const a = await mk("a");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "B5", a.id));
        const view = value(await store.clearSlot(W1, "B5"));
        expect(view.assignments).toEqual([]);
        expect((await store.getItem(a.id))!.priority).toBe("C");
        value(await store.clearSlot(W1, "B5"));
      });

      it("holds connections only in B10–B14", async () => {
        const item = await mk("a");
        const conn = value(await store.createConnection({ name: "Sam", org: "truda" }));
        value(await store.startWeek(W1));
        expect(errorOf(await store.assignSlot(W1, "B10", item.id)).code).toBe(
          "connection_slot_needs_connection",
        );
        expect(errorOf(await store.assignSlot(W1, "B1", conn.id)).code).toBe("item_slot_needs_item");
        const view = value(await store.assignSlot(W1, "B10", conn.id));
        expect(view.assignments.map((x) => x.slot)).toEqual(["B10"]);
        expect(await store.listItemEvents()).not.toContainEqual(
          expect.objectContaining({ item_id: conn.id, kind: "slot_changed" }),
        );
      });

      it("sets, replaces and removes focus area names", async () => {
        value(await store.startWeek(W1));
        let view = value(await store.setFocusAreaName(W1, 2, " Sales "));
        view = value(await store.setFocusAreaName(W1, 1, "Product"));
        expect(view.week.focus_areas).toEqual([
          { position: 1, name: "Product" },
          { position: 2, name: "Sales" },
        ]);
        view = value(await store.setFocusAreaName(W1, 2, null));
        view = value(await store.setFocusAreaName(W1, 1, "  "));
        expect(view.week.focus_areas).toEqual([]);
        expect(errorOf(await store.setFocusAreaName(W2, 1, "x")).code).toBe("week_not_found");
      });

      it("stores the board check and replaces it when answered again", async () => {
        value(await store.startWeek(W1));
        clock.set("2026-11-13T17:00:00.000Z");
        const first = value(await store.setBoardCheck(W1, { passed: false, notes: "A2 is soft" }));
        expect(first).toEqual({ passed: false, notes: "A2 is soft", answered_at: "2026-11-13T17:00:00.000Z" });
        clock.set("2026-11-14T08:00:00.000Z");
        value(await store.setBoardCheck(W1, { passed: true, notes: "fixed" }));
        expect((await store.getWeek(W1))!.week.board_check).toEqual({
          passed: true,
          notes: "fixed",
          answered_at: "2026-11-14T08:00:00.000Z",
        });
        expect(errorOf(await store.setBoardCheck(W2, { passed: true, notes: "" })).code).toBe(
          "week_not_found",
        );
      });

      it("carries over uncompleted slotted items once, with focus area names", async () => {
        const open = await mk("open", "truda");
        const done = await mk("done", "truda");
        const conn = value(await store.createConnection({ name: "Sam", org: "arena" }));
        const doneConn = value(await store.createConnection({ name: "Kim", org: "arena" }));
        value(await store.startWeek(W1));
        value(await store.setFocusAreaName(W1, 1, "Launch"));
        value(await store.assignSlot(W1, "A1", open.id));
        value(await store.assignSlot(W1, "B2", done.id));
        value(await store.assignSlot(W1, "B10", conn.id));
        value(await store.assignSlot(W1, "B11", doneConn.id));
        value(await store.updateItem(done.id, { status: "done" }));
        value(await store.updateConnection(doneConn.id, { done: true }));

        const w2 = value(await store.startWeek(W2));
        expect(w2).toMatchObject({ created: true, carriedFrom: W1 });
        expect(w2.week.focus_areas).toEqual([{ position: 1, name: "Launch" }]);
        expect(w2.assignments).toEqual([
          { monday: W2, slot: "A1", item_id: open.id, carried: true },
          { monday: W2, slot: "B10", item_id: conn.id, carried: true },
        ]);
        // History stays on the old week.
        expect((await store.getWeek(W1))!.assignments).toHaveLength(4);

        // Carried items are ordinary: clearing sticks, a second start re-adds nothing.
        value(await store.clearSlot(W2, "A1"));
        const again = value(await store.startWeek(W2));
        expect(again.created).toBe(false);
        expect(again.assignments.map((a) => a.slot)).toEqual(["B10"]);
        expect((await store.getItem(open.id))!.priority).toBe("C");
      });
    });

    // ---------- connections ----------

    describe("connections", () => {
      it("creates, reads, lists, updates and deletes", async () => {
        const c = value(await store.createConnection({ name: " Sam ", org: "theorem", note: "intro" }));
        expect(c).toMatchObject({ name: "Sam", org: "theorem", note: "intro", done: false });
        expect(await store.getConnection(c.id)).toEqual(c);
        expect(await store.getConnection("nope")).toBeNull();
        const d = value(await store.createConnection({ name: "Kim", org: "personal" }));
        expect(d.note).toBe("");
        expect((await store.listConnections()).map((x) => x.id)).toEqual([c.id, d.id]);

        const u = value(await store.updateConnection(c.id, { done: true, note: "met", name: "Samuel" }));
        expect(u).toMatchObject({ done: true, note: "met", name: "Samuel" });
        expect(errorOf(await store.updateConnection(c.id, { name: " " })).code).toBe("invalid");
        expect(errorOf(await store.updateConnection("nope", {})).code).toBe("not_found");

        value(await store.deleteConnection(c.id));
        expect(await store.getConnection(c.id)).toBeNull();
        expect(errorOf(await store.deleteConnection(c.id)).code).toBe("not_found");
      });

      it("validates input and removes slot assignments on delete", async () => {
        expect(errorOf(await store.createConnection({ name: "", org: "truda" })).code).toBe("invalid");
        expect(errorOf(await store.createConnection({ name: "x", org: "nope" as OrgId })).code).toBe(
          "invalid",
        );
        const c = value(await store.createConnection({ name: "Sam", org: "truda" }));
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "B12", c.id));
        value(await store.deleteConnection(c.id));
        expect((await store.getWeek(W1))!.assignments).toEqual([]);
      });
    });

    // ---------- day plans ----------

    describe("day plans", () => {
      it("suggests a draft from the week without storing it", async () => {
        const a = await mk("a", "truda", { target_date: "2026-11-09" });
        const b = await mk("b", "personal");
        const c = await mk("c");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "B1", b.id));
        value(await store.assignSlot(W1, "A1", a.id));
        void c;
        const plan = await store.getDayPlan(W1);
        expect(plan.status).toBe("draft");
        expect(plan.entries.map((e) => [e.position, e.item_id])).toEqual([
          [1, a.id],
          [2, b.id],
        ]);
        expect(await store.listDayPlans({ from: W1, to: W1 })).toEqual([]);
      });

      it("confirms the suggested draft and stores it", async () => {
        const a = await mk("a");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "A1", a.id));
        const plan = value(await store.confirmDayPlan(W1));
        expect(plan.status).toBe("confirmed");
        expect(await store.getDayPlan(W1)).toEqual(plan);
        // Confirmed plans aren't re-suggested when the week changes.
        value(await store.clearSlot(W1, "A1"));
        expect((await store.getDayPlan(W1)).entries.map((e) => e.item_id)).toEqual([a.id]);
        expect(value(await store.confirmDayPlan(W1))).toEqual(plan);
      });

      it("can't confirm an empty plan", async () => {
        expect(errorOf(await store.confirmDayPlan(W1)).code).toBe("empty_plan");
      });

      it("saves a plan as given and rejects bad entries", async () => {
        const a = await mk("a");
        const saved = value(
          await store.saveDayPlan({
            date: W1,
            status: "draft",
            entries: [
              { position: 2, item_id: null, text: "Call bank", done: false },
              { position: 1, item_id: a.id, text: null, done: false },
            ],
          }),
        );
        expect(saved.entries.map((e) => e.position)).toEqual([1, 2]);
        expect(await store.getDayPlan(W1)).toEqual(saved);

        const bad = (entries: unknown[], status: "draft" | "confirmed" = "draft") =>
          store.saveDayPlan({ date: W1, status, entries } as never);
        expect(errorOf(await bad([{ position: 1, item_id: "nope", text: null, done: false }])).code).toBe(
          "item_not_found",
        );
        expect(
          errorOf(
            await bad([
              { position: 1, item_id: a.id, text: null, done: false },
              { position: 2, item_id: a.id, text: null, done: false },
            ]),
          ).code,
        ).toBe("duplicate_item");
        expect(errorOf(await bad([{ position: 4, item_id: a.id, text: null, done: false }])).code).toBe(
          "invalid",
        );
        expect(errorOf(await bad([], "confirmed")).code).toBe("empty_plan");
      });

      it("lists stored plans in a date range, by date", async () => {
        const entry = [{ position: 1 as const, item_id: null, text: "x", done: false }];
        for (const date of ["2026-11-11", "2026-11-09", "2026-11-20"]) {
          value(await store.saveDayPlan({ date, status: "draft", entries: entry }));
        }
        const plans = await store.listDayPlans({ from: "2026-11-09", to: "2026-11-15" });
        expect(plans.map((p) => p.date)).toEqual(["2026-11-09", "2026-11-11"]);
      });

      it("swaps a position for an item or free text, keeping status", async () => {
        const a = await mk("a");
        const b = await mk("b");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "A1", a.id));
        value(await store.confirmDayPlan(W1));
        let plan = value(await store.swapDayPlanEntry(W1, 1, { item_id: b.id }));
        expect(plan.status).toBe("confirmed");
        expect(plan.entries[0]).toMatchObject({ position: 1, item_id: b.id });
        plan = value(await store.swapDayPlanEntry(W1, 2, { text: " Call mum " }));
        expect(plan.entries.map((e) => e.position)).toEqual([1, 2]);
        expect(plan.entries[1]).toMatchObject({ item_id: null, text: "Call mum" });
        expect(errorOf(await store.swapDayPlanEntry(W1, 3, { item_id: b.id })).code).toBe("duplicate_item");
        expect(errorOf(await store.swapDayPlanEntry(W1, 3, { item_id: "nope" })).code).toBe("item_not_found");
        expect(errorOf(await store.swapDayPlanEntry(W1, 3, { text: " " })).code).toBe("empty_text");
        value(await store.updateItem(a.id, { status: "done" }));
        expect(errorOf(await store.swapDayPlanEntry(W1, 3, { item_id: a.id })).code).toBe("item_not_open");
      });

      it("ticks free-text entries only", async () => {
        const a = await mk("a");
        value(await store.swapDayPlanEntry(W1, 1, { item_id: a.id }));
        value(await store.swapDayPlanEntry(W1, 2, { text: "Call mum" }));
        const plan = value(await store.setDayPlanTextDone(W1, 2, true));
        expect(plan.entries[1]!.done).toBe(true);
        expect((await store.getDayPlan(W1)).entries[1]!.done).toBe(true);
        expect(errorOf(await store.setDayPlanTextDone(W1, 1, true)).code).toBe("not_free_text");
        expect(errorOf(await store.setDayPlanTextDone(W1, 3, true)).code).toBe("no_entry");
      });
    });
  });
}
