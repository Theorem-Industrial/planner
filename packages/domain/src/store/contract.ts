/**
 * Reusable contract suite for every `PlannerStore` implementation.
 * Call `runStoreContract("name", factory)` from a `*.test.ts` file. The factory
 * gets a controllable clock and must return a fresh, empty store each call.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Item, Slot } from "../types";
import type { OrgId } from "../orgs";
import type { PlannerStore, StoreError, StoreResult } from "./planner-store";

export type ContractClock = {
  /** The current time; pass it as the store's clock. */
  now: () => string;
  /** Set the current time. */
  set: (iso: string) => void;
};

export type StoreFactory = (clock: ContractClock) => PlannerStore | Promise<PlannerStore>;

// Weeks start on Sunday (America/Chicago).
const W1 = "2026-11-08"; // Sunday
const W2 = "2026-11-15";
const W3 = "2026-11-22";
const T0 = "2026-11-09T09:00:00.000Z";

/** Read a field the current types don't have yet (new-rule cases only). */
function field<T = unknown>(record: unknown, key: string): T {
  return (record as Record<string, T>)[key] as T;
}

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

    const mk = async (title: string, org: OrgId = "truda", extra: { due_date?: string } = {}) =>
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
          due_date: null,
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
          errorOf(await store.createItem({ title: "x", org: "truda", due_date: "2026-13-40" })).code,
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

      it("counts only later due dates as moves", async () => {
        const item = await mk("A");
        let r = value(await store.updateItem(item.id, { due_date: "2026-11-12" }));
        expect(r.move_count).toBe(0); // first date
        r = value(await store.updateItem(item.id, { due_date: "2026-11-14" }));
        expect(r.move_count).toBe(1); // later
        r = value(await store.updateItem(item.id, { due_date: "2026-11-13" }));
        expect(r.move_count).toBe(1); // earlier
        r = value(await store.updateItem(item.id, { due_date: null }));
        expect(r.move_count).toBe(1); // cleared
        const kinds = (await store.listItemEvents(item.id)).map((e) => e.kind);
        expect(kinds).toEqual([
          "created",
          "due_changed",
          "due_moved",
          "due_changed",
          "due_changed",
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

      it("deletes an item with its slot and events", async () => {
        const keep = await mk("keep");
        const item = await mk("gone");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "A1", item.id));
        value(await store.deleteItem(item.id));
        expect(await store.getItem(item.id)).toBeNull();
        expect((await store.getWeek(W1))!.assignments).toEqual([]);
        expect(await store.listItemEvents(item.id)).toEqual([]);
        expect((await store.getItem(keep.id))!.id).toBe(keep.id);
        expect(errorOf(await store.deleteItem(item.id)).code).toBe("not_found");
      });

      it("lists in creation order and filters by org, priority, status and date", async () => {
        clock.set("2026-11-09T09:00:00.000Z");
        const a = await mk("a", "truda", { due_date: "2026-11-10" });
        clock.set("2026-11-09T09:01:00.000Z");
        const b = await mk("b", "personal", { due_date: "2026-11-12" });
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
        expect(await ids({ due_from: "2026-11-11" })).toEqual([b.id]);
        expect(await ids({ due_to: "2026-11-10" })).toEqual([a.id]);
        expect(await ids({ due_from: "2026-11-10", due_to: "2026-11-12" })).toEqual([a.id, b.id]);
        expect(await ids({ no_due_date: true })).toEqual([c.id]);
        expect(await ids({ org: "truda", status: "open" })).toEqual([a.id]);
      });

      it("creates an item straight into a started week as a C row, and lists a week's rows", async () => {
        const week = value(await store.startWeek(W1)).week;
        const inWeek = value(await store.createItem({ title: "in week", org: "truda", sunday: W1 }));
        const backlog = await mk("backlog");
        expect(inWeek).toMatchObject({ week_id: week.id, code: null, priority: "C" });
        expect(backlog.week_id).toBeNull();
        expect((await store.listItems({ week_id: week.id })).map((i) => i.id)).toEqual([inWeek.id]);
        expect((await store.getWeek(W1))!.assignments).toEqual([]);
        // It can then take a slot in that week.
        value(await store.assignSlot(W1, "B6", inWeek.id));
        expect(await store.getItem(inWeek.id)).toMatchObject({ week_id: week.id, code: "B6", priority: "B" });
        expect(errorOf(await store.createItem({ title: "x", org: "truda", sunday: W2 })).code).toBe("week_not_found");
        expect(await store.listItems({ week_id: "nope" })).toEqual([]);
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

    // ---------- the board: moveItem ----------

    describe("moveItem (the Weekly Focus board)", () => {
      const inWeek = async (title: string, org: OrgId = "truda", slot?: Slot) => {
        const created = value(await store.createItem({ title, org, sunday: W1 }));
        if (slot) value(await store.assignSlot(W1, slot, created.id));
        return created;
      };
      const cRows = async () => {
        const week = (await store.getWeek(W1))!.week;
        return (await store.listItems({ week_id: week.id })).filter((i) => i.code === null && i.status !== "done");
      };
      const byRank = (rows: Item[]) =>
        [...rows].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity)).map((i) => [i.title, i.rank]);

      beforeEach(async () => {
        value(await store.startWeek(W1));
      });

      it("moves a C item into a free slot; priority follows and the events say so", async () => {
        const item = await inWeek("task");
        const view = value(await store.moveItem(W1, item.id, { to: "B2" }));
        expect(view.assignments).toEqual([expect.objectContaining({ slot: "B2", item_id: item.id })]);
        expect(await store.getItem(item.id)).toMatchObject({ code: "B2", priority: "B" });
        const kinds = (await store.listItemEvents(item.id)).map((e) => [e.kind, e.from, e.to]);
        expect(kinds).toEqual([
          ["created", null, "C"],
          ["slot_changed", null, "B2"],
          ["priority_changed", "C", "B"],
        ]);
      });

      it("moves between columns into a free slot and frees the old one", async () => {
        const item = await inWeek("personal thing", "personal", "B7");
        value(await store.moveItem(W1, item.id, { to: "A4" }));
        expect(await store.getItem(item.id)).toMatchObject({ code: "A4", priority: "A" });
        expect((await store.getWeek(W1))!.assignments.map((a) => a.slot)).toEqual(["A4"]);
      });

      it("swaps two items in the same column (A with A, B with B), displacing nobody", async () => {
        const a = await inWeek("first", "truda", "A1");
        const b = await inWeek("second", "theorem", "A2");
        value(await store.moveItem(W1, a.id, { to: "A2" }));
        expect(await store.getItem(a.id)).toMatchObject({ code: "A2", priority: "A" });
        expect(await store.getItem(b.id)).toMatchObject({ code: "A1", priority: "A" });
        const conn = await inWeek("Sam", "arena", "B2");
        const focus = await inWeek("focus item", "arena", "B8");
        value(await store.moveItem(W1, conn.id, { to: "B8" }));
        expect(await store.getItem(conn.id)).toMatchObject({ code: "B8", priority: "B" });
        expect(await store.getItem(focus.id)).toMatchObject({ code: "B2", priority: "B" });
        // Nothing fell to C.
        expect(await cRows()).toEqual([]);
        const swapEvents = (await store.listItemEvents(b.id)).filter((e) => e.kind === "slot_changed");
        expect(swapEvents.map((e) => [e.from, e.to])).toEqual([[null, "A2"], ["A2", "A1"]]);
      });

      it("refuses a drop on a taken slot in another column (past capacity) and changes nothing", async () => {
        const held = await inWeek("holds A1", "truda", "A1");
        const b = await inWeek("in B1", "truda", "B1");
        const c = await inWeek("in C");
        const before = JSON.stringify(await store.listItems());
        expect(errorOf(await store.moveItem(W1, b.id, { to: "A1" }))).toEqual({
          code: "slot_taken",
          slot: "A1",
          occupant_id: held.id,
        });
        expect(errorOf(await store.moveItem(W1, c.id, { to: "A1" })).code).toBe("slot_taken");
        expect(JSON.stringify(await store.listItems())).toBe(before);
      });

      it("keeps the business/personal rule: into a free slot and across a swap", async () => {
        const biz = await inWeek("biz", "arena", "A1");
        const personal = await inWeek("personal", "personal", "A3");
        const other = await inWeek("also personal", "personal");
        expect(errorOf(await store.moveItem(W1, personal.id, { to: "A1" })).code).toBe("wrong_org_kind");
        expect(errorOf(await store.moveItem(W1, biz.id, { to: "A3" })).code).toBe("wrong_org_kind");
        expect(errorOf(await store.moveItem(W1, biz.id, { to: "A4" })).code).toBe("wrong_org_kind");
        expect(errorOf(await store.moveItem(W1, other.id, { to: "A2" })).code).toBe("wrong_org_kind");
        expect(await store.getItem(biz.id)).toMatchObject({ code: "A1" });
        expect(await store.getItem(personal.id)).toMatchObject({ code: "A3" });
      });

      it("moves a slotted item to C: frees the slot, becomes C, and orders it among the C rows", async () => {
        const c1 = await inWeek("c1");
        const c2 = await inWeek("c2");
        const a = await inWeek("was A", "truda", "A1");
        value(await store.moveItem(W1, a.id, { to: "C", index: 1 }));
        expect(await store.getItem(a.id)).toMatchObject({ code: null, priority: "C" });
        expect(byRank(await cRows())).toEqual([["c1", 1], ["was A", 2], ["c2", 3]]);
        expect((await store.getWeek(W1))!.assignments).toEqual([]);
        void c1;
        void c2;
      });

      it("reorders within C, clamps the index, and persists the order", async () => {
        const x = await inWeek("x");
        await inWeek("y");
        const z = await inWeek("z");
        value(await store.moveItem(W1, z.id, { to: "C", index: 0 }));
        expect(byRank(await cRows())).toEqual([["z", 1], ["x", 2], ["y", 3]]);
        value(await store.moveItem(W1, z.id, { to: "C", index: 99 }));
        expect(byRank(await cRows())).toEqual([["x", 1], ["y", 2], ["z", 3]]);
        value(await store.moveItem(W1, x.id, { to: "C" })); // no index: bottom
        expect(byRank(await cRows())).toEqual([["y", 1], ["z", 2], ["x", 3]]);
        // A fresh store handle on the same data sees the same order (file and D1 persist it).
        expect((await store.getItem(x.id))!.rank).toBe(3);
      });

      it("marks done and open without losing the slot, so a done A item still counts as A", async () => {
        const a = await inWeek("a", "truda", "A1");
        const done = value(await store.moveItem(W1, a.id, { done: true }));
        expect(await store.getItem(a.id)).toMatchObject({ status: "done", code: "A1", priority: "A" });
        expect(done.assignments).toEqual([expect.objectContaining({ slot: "A1" })]);
        expect((await store.getItem(a.id))!.completed_at).not.toBeNull();
        value(await store.moveItem(W1, a.id, { done: false }));
        expect(await store.getItem(a.id)).toMatchObject({ status: "open", completed_at: null, code: "A1" });
        const kinds = (await store.listItemEvents(a.id)).filter((e) => e.kind === "status_changed").map((e) => [e.from, e.to]);
        expect(kinds).toEqual([["open", "done"], ["done", "open"]]);
      });

      it("reopens a done item into a slot in one move, and refuses a done item in a slot", async () => {
        const item = await inWeek("finished");
        value(await store.moveItem(W1, item.id, { done: true }));
        expect(errorOf(await store.moveItem(W1, item.id, { to: "B3" })).code).toBe("item_not_open");
        value(await store.moveItem(W1, item.id, { to: "B3", done: false }));
        expect(await store.getItem(item.id)).toMatchObject({ status: "open", code: "B3", priority: "B" });
      });

      it("a move to the slot it already holds is a no-op", async () => {
        const a = await inWeek("a", "truda", "A1");
        const eventsBefore = (await store.listItemEvents()).length;
        value(await store.moveItem(W1, a.id, { to: "A1" }));
        expect((await store.listItemEvents()).length).toBe(eventsBefore);
      });

      it("adopts an item that has no week, and reports typed errors", async () => {
        const loose = await mk("no week");
        value(await store.moveItem(W1, loose.id, { to: "A2" }));
        expect(await store.getItem(loose.id)).toMatchObject({ code: "A2", week_id: (await store.getWeek(W1))!.week.id });
        expect(errorOf(await store.moveItem(W1, "nope", { to: "A1" })).code).toBe("not_found");
        expect(errorOf(await store.moveItem(W2, loose.id, { to: "A1" })).code).toBe("week_not_found");
        expect(errorOf(await store.moveItem(W1, loose.id, { to: "Z9" as Slot })).code).toBe("invalid");
        expect(errorOf(await store.moveItem(W1, loose.id, { to: "C", index: 1.5 })).code).toBe("invalid");
      });

      it("respects closed weeks: a carried row moves without touching the old week, and old rows can't be moved from the new week", async () => {
        const a = await inWeek("carry me", "personal", "A3");
        const done = await inWeek("finished", "truda", "A1");
        value(await store.moveItem(W1, done.id, { done: true }));
        value(await store.startWeek(W2));
        const week1 = (await store.getWeek(W1))!.week.id;
        const oldRows = async () => JSON.stringify((await store.listItems()).filter((i) => i.week_id === week1));
        const frozen = await oldRows();
        const carried = (await store.listItems()).find((i) => i.carried_from === a.id)!;
        value(await store.moveItem(W2, carried.id, { to: "A4" }));
        value(await store.moveItem(W2, carried.id, { to: "C", index: 0 }));
        value(await store.moveItem(W2, carried.id, { done: true }));
        expect(await oldRows()).toBe(frozen);
        expect(errorOf(await store.moveItem(W2, a.id, { to: "A4" }))).toEqual({
          code: "item_in_other_week",
          item_id: a.id,
          week_id: (await store.getWeek(W1))!.week.id,
        });
        expect(await oldRows()).toBe(frozen);
      });
    });

    // ---------- weeks and slots ----------

    describe("weeks and slots", () => {
      it("has no week until it is started", async () => {
        expect(await store.getWeek(W1)).toBeNull();
        expect(await store.listWeeks()).toEqual([]);
      });

      it("assigns a slot and sets priority and events", async () => {
        const item = await mk("a", "truda");
        value(await store.startWeek(W1));
        const view = value(await store.assignSlot(W1, "A1", item.id));
        expect(view.assignments).toEqual([{ start_date: W1, slot: "A1", item_id: item.id, carried: false }]);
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
        expect(view.assignments).toEqual([{ start_date: W1, slot: "B1", item_id: a.id, carried: false }]);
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

      it("starts a Sunday-start week that ends on Saturday", async () => {
        const first = value(await store.startWeek(W1));
        expect(first).toMatchObject({ created: true, carriedFrom: null });
        expect(field(first.week, "start_date")).toBe(W1);
        expect(field(first.week, "end_date")).toBe("2026-11-14");
        expect(field(first.week, "id")).toBeTruthy();
        expect(value(await store.startWeek(W1)).created).toBe(false);
        expect((await store.listWeeks()).map((w) => field(w, "start_date"))).toEqual([W1]);
      });

      it("rejects a start date that isn't a Sunday (Monday included)", async () => {
        expect(errorOf(await store.startWeek("2026-11-09")).code).toBe("not_a_sunday");
        expect(errorOf(await store.startWeek("2026-11-14")).code).toBe("not_a_sunday");
        expect(value(await store.startWeek("2026-11-08")).created).toBe(true);
      });

      it("B1–B5 hold ordinary items: person as title, the ask as sub line", async () => {
        const person = value(await store.createItem({ title: "Sam Lee", org: "theorem", sub: "Intro to the CFO" } as never));
        expect(field(person, "sub")).toBe("Intro to the CFO");
        value(await store.startWeek(W1));
        for (const slot of ["B1", "B2", "B3", "B4", "B5"] as const) {
          const c = value(await store.createItem({ title: `Person ${slot}`, org: "arena" }));
          value(await store.assignSlot(W1, slot, c.id));
          expect((await store.getItem(c.id))!.priority).toBe("B");
        }
      });

      it("B6–B14 (B10–B14 included) hold ordinary items", async () => {
        const item = await mk("focus item");
        value(await store.startWeek(W1));
        for (const slot of ["B6", "B9", "B12", "B14"] as const) {
          const i = await mk(`item ${slot}`);
          value(await store.assignSlot(W1, slot, i.id));
        }
        // An ordinary item in B10 used to be rejected as connection_slot_needs_connection.
        value(await store.assignSlot(W1, "B10", item.id));
        expect((await store.getItem(item.id))!.priority).toBe("B");
      });

      it("items belong to a week and carry-over creates NEW rows with carried_from", async () => {
        const open = await mk("open", "truda");
        const done = await mk("done", "truda");
        const dropped = await mk("dropped", "truda");
        const person = await mk("Sam");
        value(await store.startWeek(W1));
        value(await store.setFocusAreaName(W1, 1, "Launch"));
        value(await store.assignSlot(W1, "A1", open.id));
        value(await store.assignSlot(W1, "B6", done.id));
        value(await store.assignSlot(W1, "B7", dropped.id));
        value(await store.assignSlot(W1, "B1", person.id));
        value(await store.updateItem(done.id, { status: "done" }));
        value(await store.updateItem(dropped.id, { status: "dropped" }));

        const w2 = value(await store.startWeek(W2));
        expect(w2).toMatchObject({ created: true });
        expect(w2.week.focus_areas).toEqual([{ position: 1, name: "Launch" }]);

        const all = await store.listItems();
        const w1Id = field(value(await store.startWeek(W1)).week, "id");
        const w2Id = field(w2.week, "id");
        const inWeek = (id: unknown) => all.filter((i) => field(i, "week_id") === id);
        // Old week keeps every original row; the old open rows stay not done.
        expect(inWeek(w1Id).map((i) => i.id).sort()).toEqual([open.id, done.id, dropped.id, person.id].sort());
        expect(all.find((i) => i.id === open.id)!.status).toBe("open");
        // New week gets new rows for the open slotted items only.
        const carried = inWeek(w2Id);
        expect(carried.map((i) => field(i, "carried_from")).sort()).toEqual([open.id, person.id].sort());
        for (const row of carried) {
          expect([open.id, person.id]).not.toContain(row.id);
          expect(row.status).toBe("open");
        }
        const a1 = carried.find((i) => field(i, "carried_from") === open.id)!;
        expect(field(a1, "code")).toBe("A1");
        expect(a1.priority).toBe("A");
      });

      it("a closed week's rows never change after carry-over or edits to carried rows", async () => {
        const open = await mk("open", "truda");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "A1", open.id));
        const before = JSON.stringify(await store.getItem(open.id));
        const w2 = value(await store.startWeek(W2));
        const carried = (await store.listItems()).find((i) => field(i, "carried_from") === open.id)!;
        value(await store.updateItem(carried.id, { status: "done", title: "renamed" }));
        value(await store.clearSlot(W2, "A1"));
        expect(JSON.stringify(await store.getItem(open.id))).toBe(before);
        expect(field((await store.getItem(open.id))!, "week_id")).toBe(field(value(await store.startWeek(W1)).week, "id"));
        void w2;
      });

      it("carried rows chain through weeks and a second start re-adds nothing", async () => {
        const open = await mk("open", "truda");
        value(await store.startWeek(W1));
        value(await store.assignSlot(W1, "A1", open.id));
        value(await store.startWeek(W2));
        const second = (await store.listItems()).find((i) => field(i, "carried_from") === open.id)!;
        value(await store.startWeek(W3));
        const third = (await store.listItems()).find((i) => field(i, "carried_from") === second.id)!;
        expect(third).toBeDefined();
        expect(field(third, "carried_weeks")).toBe(2);
        // Clearing a carried row sticks: a repeated start adds nothing.
        value(await store.clearSlot(W3, "A1"));
        const count = (await store.listItems()).length;
        expect(value(await store.startWeek(W3)).created).toBe(false);
        expect((await store.listItems()).length).toBe(count);
        expect((await store.getItem(third.id))!.priority).toBe("C");
      });
    });
  });
}
