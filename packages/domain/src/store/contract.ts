/**
 * Reusable contract suite for every `PlannerStore` implementation.
 * Call `runStoreContract("name", factory)` from a `*.test.ts` file. The factory
 * gets a controllable clock and must return a fresh, empty store each call.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { slotAt } from "../lanes";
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

    // ---------- subcategories (settings) ----------

    describe("subcategories", () => {
      const ids = (list: Array<{ id: string }>) => list.map((c) => c.id);

      it("starts with the seeded list, in order, none retired", async () => {
        const list = await store.listCategories();
        expect(ids(list)).toEqual(["fundraising", "executive", "finance", "sales", "product", "family", "self"]);
        expect(list.map((c) => c.label)).toEqual(["Fundraising", "Executive", "Finance", "Sales", "Product", "Family", "Self"]);
        expect(list.every((c) => !c.retired)).toBe(true);
      });

      it("adds, renames and retires, and the list persists", async () => {
        const added = value(await store.addCategory(" Partnerships "));
        expect(added.at(-1)).toEqual({ id: "partnerships", label: "Partnerships", retired: false });
        const renamed = value(await store.renameCategory("self", "Personal growth"));
        expect(renamed.find((c) => c.id === "self")).toEqual({ id: "self", label: "Personal growth", retired: false });
        const retired = value(await store.setCategoryRetired("finance", true));
        expect(retired.find((c) => c.id === "finance")!.retired).toBe(true);
        const again = await store.listCategories();
        expect(again).toEqual(retired);
        expect(ids(again)).toHaveLength(8); // retiring removes nothing
        value(await store.setCategoryRetired("finance", false));
        expect((await store.listCategories()).find((c) => c.id === "finance")!.retired).toBe(false);
      });

      it("refuses an empty or duplicate name and an unknown id", async () => {
        expect(errorOf(await store.addCategory("  ")).code).toBe("invalid");
        expect(errorOf(await store.addCategory("sales")).code).toBe("invalid");
        expect(errorOf(await store.renameCategory("self", "Sales")).code).toBe("invalid");
        expect(errorOf(await store.renameCategory("nope", "X")).code).toBe("not_found");
        expect(errorOf(await store.setCategoryRetired("nope", true)).code).toBe("not_found");
        expect(ids(await store.listCategories())).toHaveLength(7);
      });

      it("an item carries a subcategory id: set at creation, changed, cleared, and shown by id after a rename", async () => {
        const item = value(await store.createItem({ title: "raise seed", org: "truda", category: "fundraising" }));
        expect(item.category).toBe("fundraising");
        expect((await mk("plain")).category).toBeNull();
        expect(value(await store.updateItem(item.id, { category: "sales" })).category).toBe("sales");
        expect(value(await store.updateItem(item.id, { category: null })).category).toBeNull();
        value(await store.updateItem(item.id, { category: "family" }));
        value(await store.renameCategory("family", "Home"));
        expect((await store.getItem(item.id))!.category).toBe("family"); // the id is what items hold
      });

      it("refuses an unknown subcategory, and a retired one for new use", async () => {
        expect(errorOf(await store.createItem({ title: "x", org: "truda", category: "nope" })).code).toBe("invalid");
        value(await store.setCategoryRetired("finance", true));
        expect(errorOf(await store.createItem({ title: "x", org: "truda", category: "finance" })).code).toBe("invalid");
        const item = await mk("y");
        expect(errorOf(await store.updateItem(item.id, { category: "finance" })).code).toBe("invalid");
        expect(errorOf(await store.updateItem(item.id, { category: "nope" })).code).toBe("invalid");
        expect((await store.getItem(item.id))!.category).toBeNull();
      });

      it("retired subcategories stay on old items, which can keep, clear or change away from them", async () => {
        const item = value(await store.createItem({ title: "old", org: "truda", category: "finance" }));
        value(await store.setCategoryRetired("finance", true));
        expect((await store.getItem(item.id))!.category).toBe("finance");
        expect(value(await store.updateItem(item.id, { category: "finance", title: "old, edited" })).category).toBe("finance");
        expect(value(await store.updateItem(item.id, { category: "sales" })).category).toBe("sales");
        // Once changed away, the retired one can't be picked again.
        expect(errorOf(await store.updateItem(item.id, { category: "finance" })).code).toBe("invalid");
        value(await store.setCategoryRetired("finance", false));
        expect(value(await store.updateItem(item.id, { category: "finance" })).category).toBe("finance");
      });

      it("filters by subcategory, or by none", async () => {
        const a = value(await store.createItem({ title: "a", org: "truda", category: "sales" }));
        const b = value(await store.createItem({ title: "b", org: "truda", category: "family" }));
        const c = await mk("c");
        const titles = async (f: Parameters<PlannerStore["listItems"]>[0]) => (await store.listItems(f)).map((i) => i.title);
        expect(await titles({ category: "sales" })).toEqual([a.title]);
        expect(await titles({ category: "family" })).toEqual([b.title]);
        expect(await titles({ category: null })).toEqual([c.title]);
        expect(await titles({ category: "self" })).toEqual([]);
        expect(await titles({})).toHaveLength(3);
      });

      it("carries the subcategory over with the item", async () => {
        value(await store.startWeek(W1));
        const item = value(await store.createItem({ title: "carry", org: "truda", sunday: W1, category: "product" }));
        value(await store.moveItem(W1, item.id, { to: "A1" }));
        value(await store.startWeek(W2));
        const carried = (await store.listItems()).find((i) => i.carried_from === item.id)!;
        expect(carried.category).toBe("product");
      });
    });

    // ---------- the board: moveItem (rank is the truth, labels are derived) ----------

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
      /** title → label for every slotted row of the week. */
      const labels = async () => {
        const week = (await store.getWeek(W1))!.week;
        return Object.fromEntries(
          (await store.listItems({ week_id: week.id })).filter((i) => i.code !== null).map((i) => [i.title, i.code]),
        );
      };
      /** The invariant: a label is always derived from lane and rank, never independent of them. */
      const expectDerived = async () => {
        const week = (await store.getWeek(W1))!.week;
        for (const row of await store.listItems({ week_id: week.id })) {
          if (row.code === null) {
            expect(row.lane).toBeNull();
          } else {
            expect(row.code).toBe(slotAt(row.lane!, row.rank!));
          }
        }
      };

      beforeEach(async () => {
        value(await store.startWeek(W1));
      });

      it("moves a C item into a lane: lane, rank and the derived label; priority follows", async () => {
        const item = await inWeek("task");
        const view = value(await store.moveItem(W1, item.id, { to: "B2" }));
        // The connection lane was empty, so the item is its first: rank 1, label B1.
        expect(await store.getItem(item.id)).toMatchObject({ lane: "b_conn", rank: 1, code: "B1", priority: "B" });
        expect(view.assignments).toEqual([expect.objectContaining({ slot: "B1", item_id: item.id })]);
        expect((await store.listItemEvents(item.id)).map((e) => [e.kind, e.from, e.to])).toEqual([
          ["created", null, "C"],
          ["slot_changed", null, "B1"],
          ["priority_changed", "C", "B"],
        ]);
        await expectDerived();
      });

      it("moving the item labelled B3 above the one labelled B2 makes it B2 and the old B2 B3", async () => {
        for (const [i, slot] of (["B1", "B2", "B3"] as const).entries()) await inWeek(`item ${i + 1}`, "truda", slot);
        expect(await labels()).toEqual({ "item 1": "B1", "item 2": "B2", "item 3": "B3" });
        const b3 = (await store.listItems()).find((i) => i.title === "item 3")!;
        value(await store.moveItem(W1, b3.id, { to: "B2" }));
        expect(await labels()).toEqual({ "item 1": "B1", "item 3": "B2", "item 2": "B3" });
        // The shifted item got an event too, so the history shows its label changing.
        const old2 = (await store.listItems()).find((i) => i.title === "item 2")!;
        expect((await store.listItemEvents(old2.id)).filter((e) => e.kind === "slot_changed").map((e) => [e.from, e.to])).toEqual([
          [null, "B2"],
          ["B2", "B3"],
        ]);
        await expectDerived();
      });

      it("a longer move renumbers everything it passes, up and down", async () => {
        const ids: string[] = [];
        for (const [i, slot] of (["B1", "B2", "B3", "B4", "B5"] as const).entries()) ids.push((await inWeek(`n${i + 1}`, "truda", slot)).id);
        value(await store.moveItem(W1, ids[4]!, { to: "B2" })); // n5 up to the second place
        expect(await labels()).toEqual({ n1: "B1", n5: "B2", n2: "B3", n3: "B4", n4: "B5" });
        value(await store.moveItem(W1, ids[0]!, { to: "B5" })); // n1 down to the last place
        expect(await labels()).toEqual({ n5: "B1", n2: "B2", n3: "B3", n4: "B4", n1: "B5" });
        await expectDerived();
      });

      it("each focus area is its own list of three: B6 B9 B12, B7 B10 B13, B8 B11 B14", async () => {
        const a1 = await inWeek("a1", "truda", "B6");
        await inWeek("a2", "truda", "B9");
        await inWeek("b1", "truda", "B7");
        await inWeek("c1", "truda", "B8");
        const fresh = await inWeek("fresh");
        // Into the top of area 1: area 1 shifts down, areas 2 and 3 stay put.
        value(await store.moveItem(W1, fresh.id, { to: "B6" }));
        expect(await labels()).toEqual({ fresh: "B6", a1: "B9", a2: "B12", b1: "B7", c1: "B8" });
        // Area 1 is full now; area 2 still takes cards without touching area 1.
        const another = await inWeek("another");
        value(await store.moveItem(W1, another.id, { to: "B13" }));
        expect((await labels()).another).toBe("B10");
        // Reordering inside area 1 leaves the others alone.
        value(await store.moveItem(W1, a1.id, { to: "B6" }));
        expect(await labels()).toEqual({ a1: "B6", fresh: "B9", a2: "B12", b1: "B7", another: "B10", c1: "B8" });
        await expectDerived();
      });

      it("a lane closes up when an item leaves it, and the lane it joins renumbers", async () => {
        const a = await inWeek("a", "truda", "B1");
        const b = await inWeek("b", "truda", "B2");
        await inWeek("c", "truda", "B3");
        await inWeek("f", "truda", "B6");
        value(await store.moveItem(W1, b.id, { to: "B6" })); // a connection goes to the top of focus area 1
        expect(await labels()).toEqual({ a: "B1", c: "B2", b: "B6", f: "B9" });
        value(await store.moveItem(W1, a.id, { to: "C" }));
        expect(await labels()).toEqual({ c: "B1", b: "B6", f: "B9" });
        await expectDerived();
      });

      it("a full Connections list takes an outside item and pushes its last one to the top of C", async () => {
        const slots = ["B1", "B2", "B3", "B4", "B5"] as const;
        const rows: Item[] = [];
        for (const [i, slot] of slots.entries()) rows.push(await inWeek(`f${i}`, "truda", slot));
        await inWeek("old C");
        const outside = await inWeek("outside");
        value(await store.moveItem(W1, outside.id, { to: "B1" }));
        expect(await labels()).toEqual({ outside: "B1", f0: "B2", f1: "B3", f2: "B4", f3: "B5" });
        expect(await store.getItem(rows[4]!.id)).toMatchObject({ code: null, priority: "C", rank: 1 });
        // A full focus area does the same.
        const focus: Item[] = [];
        for (const [i, slot] of (["B6", "B9", "B12"] as const).entries()) focus.push(await inWeek(`a${i}`, "truda", slot));
        const late = await inWeek("late");
        value(await store.moveItem(W1, late.id, { to: "B9" }));
        expect(await labels()).toMatchObject({ a0: "B6", late: "B9", a1: "B12" });
        expect((await store.getItem(focus[2]!.id))!.code).toBeNull();
        await expectDerived();
      });

      it("A is two lanes of two: A1–A2 business, A3–A4 personal, each full at two", async () => {
        await inWeek("biz1", "truda", "A1");
        await inWeek("biz2", "theorem", "A2");
        const third = await inWeek("biz3", "arena");
        const me = await inWeek("me", "personal");
        expect(errorOf(await store.moveItem(W1, third.id, { to: "A3" })).code).toBe("wrong_org_kind");
        expect(errorOf(await store.moveItem(W1, me.id, { to: "A1" })).code).toBe("wrong_org_kind");
        value(await store.moveItem(W1, me.id, { to: "A4" })); // the personal lane's first place: A3
        expect((await labels()).me).toBe("A3");
        // Reordering the business lane swaps the two labels.
        const biz2 = (await store.listItems()).find((i) => i.title === "biz2")!;
        value(await store.moveItem(W1, biz2.id, { to: "A1" }));
        expect(await labels()).toMatchObject({ biz2: "A1", biz1: "A2", me: "A3" });
        await expectDerived();
      });

      it("keeps the business/personal rule when moving between columns", async () => {
        const personal = await inWeek("personal", "personal", "B1");
        expect(errorOf(await store.moveItem(W1, personal.id, { to: "A1" })).code).toBe("wrong_org_kind");
        expect(await store.getItem(personal.id)).toMatchObject({ code: "B1" });
        value(await store.moveItem(W1, personal.id, { to: "A3" }));
        expect(await store.getItem(personal.id)).toMatchObject({ code: "A3", priority: "A", lane: "a_personal", rank: 1 });
      });

      it("moves a slotted item to C: closes the lane and orders it among the C rows", async () => {
        await inWeek("c1");
        await inWeek("c2");
        const a = await inWeek("was A", "truda", "A1");
        await inWeek("next A", "truda", "A2");
        value(await store.moveItem(W1, a.id, { to: "C", index: 1 }));
        expect(await store.getItem(a.id)).toMatchObject({ code: null, lane: null, priority: "C" });
        expect(byRank(await cRows())).toEqual([["c1", 1], ["was A", 2], ["c2", 3]]);
        expect(await labels()).toEqual({ "next A": "A1" });
        await expectDerived();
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
        expect((await store.getItem(x.id))!.rank).toBe(3);
      });

      it("marks done and open without losing the position, so a done A item still counts as A", async () => {
        const a = await inWeek("a", "truda", "A1");
        const done = value(await store.moveItem(W1, a.id, { done: true }));
        expect(await store.getItem(a.id)).toMatchObject({ status: "done", code: "A1", priority: "A", lane: "a_pro", rank: 1 });
        expect(done.assignments).toEqual([expect.objectContaining({ slot: "A1" })]);
        expect((await store.getItem(a.id))!.completed_at).not.toBeNull();
        value(await store.moveItem(W1, a.id, { done: false }));
        expect(await store.getItem(a.id)).toMatchObject({ status: "open", completed_at: null, code: "A1" });
        const kinds = (await store.listItemEvents(a.id)).filter((e) => e.kind === "status_changed").map((e) => [e.from, e.to]);
        expect(kinds).toEqual([["open", "done"], ["done", "open"]]);
      });

      it("reopens a done item into a lane in one move, and refuses a done item in a lane", async () => {
        const item = await inWeek("finished");
        value(await store.moveItem(W1, item.id, { done: true }));
        expect(errorOf(await store.moveItem(W1, item.id, { to: "B3" })).code).toBe("item_not_open");
        value(await store.moveItem(W1, item.id, { to: "B3", done: false }));
        expect(await store.getItem(item.id)).toMatchObject({ status: "open", code: "B1", priority: "B" });
      });

      it("a move to the place an item already holds in a packed lane is a no-op", async () => {
        const a = await inWeek("a", "truda", "A1");
        const eventsBefore = (await store.listItemEvents()).length;
        value(await store.moveItem(W1, a.id, { to: "A1" }));
        expect((await store.listItemEvents()).length).toBe(eventsBefore);
      });

      it("adopts an item that has no week, and reports typed errors", async () => {
        const loose = await mk("no week");
        value(await store.moveItem(W1, loose.id, { to: "A2" }));
        expect(await store.getItem(loose.id)).toMatchObject({ code: "A1", week_id: (await store.getWeek(W1))!.week.id });
        expect(errorOf(await store.moveItem(W1, "nope", { to: "A1" })).code).toBe("not_found");
        expect(errorOf(await store.moveItem(W2, loose.id, { to: "A1" })).code).toBe("week_not_found");
        expect(errorOf(await store.moveItem(W1, loose.id, { to: "Z9" as Slot })).code).toBe("invalid");
        expect(errorOf(await store.moveItem(W1, loose.id, { to: "C", index: 1.5 })).code).toBe("invalid");
      });

      it("clearing or deleting an item leaves the other labels alone until the lane is reordered", async () => {
        const first = await inWeek("first", "truda", "B1");
        await inWeek("second", "truda", "B2");
        value(await store.clearSlot(W1, "B1"));
        expect((await store.getItem(first.id))!.code).toBeNull();
        expect((await labels()).second).toBe("B2"); // assign/clear keep positions; a drag closes gaps
        const third = await inWeek("third");
        value(await store.moveItem(W1, third.id, { to: "B5" }));
        expect(await labels()).toEqual({ second: "B1", third: "B2" });
        await expectDerived();
      });

      it("respects closed weeks: a carried row moves and renumbers without touching the old week", async () => {
        const a = await inWeek("carry me", "personal", "A3");
        const done = await inWeek("finished", "truda", "A1");
        const b1 = await inWeek("b one", "truda", "B6");
        await inWeek("b two", "truda", "B9");
        value(await store.moveItem(W1, done.id, { done: true }));
        value(await store.startWeek(W2));
        const week1 = (await store.getWeek(W1))!.week.id;
        const oldRows = async () => JSON.stringify((await store.listItems()).filter((i) => i.week_id === week1));
        const frozen = await oldRows();
        const carried = (await store.listItems()).find((i) => i.carried_from === a.id)!;
        const carriedB2 = (await store.listItems()).find((i) => i.title === "b two" && i.carried_from !== null)!;
        value(await store.moveItem(W2, carried.id, { to: "A4" }));
        value(await store.moveItem(W2, carriedB2.id, { to: "B6" })); // above "b one" in week 2
        value(await store.moveItem(W2, carried.id, { to: "C", index: 0 }));
        value(await store.moveItem(W2, carried.id, { done: true }));
        expect(await oldRows()).toBe(frozen);
        const week2Labels = Object.fromEntries(
          (await store.listItems({ week_id: (await store.getWeek(W2))!.week.id })).filter((i) => i.code).map((i) => [i.title, i.code]),
        );
        expect(week2Labels).toMatchObject({ "b two": "B6", "b one": "B9" });
        expect(errorOf(await store.moveItem(W2, a.id, { to: "A4" }))).toEqual({
          code: "item_in_other_week",
          item_id: a.id,
          week_id: week1,
        });
        expect(await oldRows()).toBe(frozen);
        void b1;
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

    // ---------- status board (P4c) ----------

    describe("status board stages (P4c)", () => {
      const inWeek = async (title: string, org: OrgId = "truda", slot?: Slot) => {
        value(await store.startWeek(W1));
        const created = value(await store.createItem({ title, org, sunday: W1 }));
        if (slot) value(await store.assignSlot(W1, slot, created.id));
        return (await store.getItem(created.id))!;
      };

      it("new items start in To do with no delegate", async () => {
        const item = await mk("fresh");
        expect(item.stage).toBe("todo");
        expect(item.delegated_to).toBeNull();
      });

      it("moves between stages and keeps the slot label and signal", async () => {
        const a = await inWeek("deck", "truda", "A1");
        value(await store.moveItem(W1, a.id, { stage: "in_progress" }));
        const moved = (await store.getItem(a.id))!;
        expect(moved.stage).toBe("in_progress");
        expect(moved.code).toBe("A1");
        expect(moved.status).toBe("open");
        const events = await store.listItemEvents(a.id);
        expect(events.at(-1)).toMatchObject({ kind: "stage_changed", from: "todo", to: "in_progress" });
      });

      it("Scheduled works without a due date; a date can come in the same move", async () => {
        const a = await inWeek("call bank");
        value(await store.moveItem(W1, a.id, { stage: "scheduled" }));
        expect(await store.getItem(a.id)).toMatchObject({ stage: "scheduled", due_date: null });
        value(await store.moveItem(W1, a.id, { stage: "scheduled", due_date: "2026-11-12" }));
        expect(await store.getItem(a.id)).toMatchObject({ stage: "scheduled", due_date: "2026-11-12" });
      });

      it("Scheduled is fine when the item already has a due date", async () => {
        const a = await inWeek("dated");
        value(await store.updateItem(a.id, { due_date: "2026-11-13" }));
        value(await store.moveItem(W1, a.id, { stage: "scheduled" }));
        expect((await store.getItem(a.id))!.stage).toBe("scheduled");
      });

      it("Delegated works without a name; a name given is trimmed and stored", async () => {
        const a = await inWeek("books");
        value(await store.moveItem(W1, a.id, { stage: "delegated" }));
        expect(await store.getItem(a.id)).toMatchObject({ stage: "delegated", delegated_to: null });
        value(await store.moveItem(W1, a.id, { stage: "delegated", delegated_to: " Sam " }));
        expect(await store.getItem(a.id)).toMatchObject({ stage: "delegated", delegated_to: "Sam" });
      });

      it("Done sets completed_at and counts for the signal; dragging back out reopens it", async () => {
        const a = await inWeek("deck", "truda", "A1");
        value(await store.moveItem(W1, a.id, { done: true }));
        const done = (await store.getItem(a.id))!;
        expect(done.status).toBe("done");
        expect(done.completed_at).toBe(T0);
        expect(done.code).toBe("A1");
        value(await store.moveItem(W1, a.id, { stage: "in_progress" }));
        expect(await store.getItem(a.id)).toMatchObject({ status: "open", completed_at: null, stage: "in_progress" });
      });

      it("a move into a full A lane inserts there and pushes the lane's last item to the top of C", async () => {
        await inWeek("a1", "truda", "A1");
        await inWeek("a2", "theorem", "A2");
        const c1 = await inWeek("old C", "truda");
        const c = await inWeek("third business");
        value(await store.moveItem(W1, c.id, { to: "A1" }));
        const all = await store.listItems();
        const by = (t: string) => all.find((i) => i.title === t)!;
        expect([by("third business").code, by("a1").code]).toEqual(["A1", "A2"]);
        expect(by("a2")).toMatchObject({ code: null, lane: null, priority: "C" });
        const cOrder = all.filter((i) => i.week_id === by("a2").week_id && i.code === null).sort((x, y) => (x.rank ?? 0) - (y.rank ?? 0));
        expect(cOrder.map((i) => i.title)).toEqual(["a2", "old C"]);
        expect(c1.id).toBe(by("old C").id);
        // The personal lane works the same way; B lanes still refuse when full.
        await inWeek("p1", "personal", "A3");
        await inWeek("p2", "personal", "A4");
        const p3 = await inWeek("p3", "personal");
        value(await store.moveItem(W1, p3.id, { to: "A4" }));
        const after = await store.listItems();
        expect(after.find((i) => i.title === "p3")!.code).toBe("A4");
        expect(after.find((i) => i.title === "p2")!.code).toBeNull();
      });

      it("updateItem changes stage and delegate with the same rules", async () => {
        const a = await mk("loose");
        value(await store.updateItem(a.id, { stage: "delegated" })); // no name needed
        value(await store.updateItem(a.id, { stage: "delegated", delegated_to: "Pat" }));
        expect(await store.getItem(a.id)).toMatchObject({ stage: "delegated", delegated_to: "Pat" });
        expect(errorOf(await store.updateItem(a.id, { stage: "nope" as never })).code).toBe("invalid");
      });

      it("carry-over keeps the stage and delegate on the new row", async () => {
        const a = await inWeek("waiting on Sam", "truda", "A1");
        value(await store.moveItem(W1, a.id, { stage: "delegated", delegated_to: "Sam" }));
        value(await store.startWeek(W2));
        const carried = (await store.listItems()).find((i) => i.carried_from === a.id)!;
        expect(carried).toMatchObject({ stage: "delegated", delegated_to: "Sam", code: "A1" });
      });
    });

    // ---------- objectives and key results (P5) ----------

    describe("objectives and key results (P5)", () => {
      const annual = async (title = "Raise seed") =>
        value(await store.createObjective({ level: "annual", period: "2026", title }));

      it("creates annual and quarterly objectives with a parent link", async () => {
        const y = await annual();
        const q = value(await store.createObjective({ level: "quarterly", period: "2026-Q4", title: "Close lead", parent_id: y.id }));
        expect(q).toMatchObject({ level: "quarterly", period: "2026-Q4", parent_id: y.id, title: "Close lead", updated_at: T0 });
        expect((await store.listObjectives()).map((o) => o.title)).toEqual(["Raise seed", "Close lead"]);
      });

      it("rejects a bad period, a missing title and a parent that is not an annual objective of that year", async () => {
        expect(errorOf(await store.createObjective({ level: "annual", period: "2026-Q1", title: "x" })).code).toBe("invalid");
        expect(errorOf(await store.createObjective({ level: "quarterly", period: "2026", title: "x" })).code).toBe("invalid");
        expect(errorOf(await store.createObjective({ level: "annual", period: "2026", title: " " })).code).toBe("invalid");
        const y = await annual();
        const q = value(await store.createObjective({ level: "quarterly", period: "2026-Q4", title: "q" }));
        expect(errorOf(await store.createObjective({ level: "quarterly", period: "2026-Q1", title: "q2", parent_id: q.id })).code).toBe("invalid");
        expect(errorOf(await store.createObjective({ level: "quarterly", period: "2027-Q1", title: "q3", parent_id: y.id })).code).toBe("invalid");
        expect(errorOf(await store.createObjective({ level: "quarterly", period: "2026-Q1", title: "q4", parent_id: "missing" })).code).toBe("not_found");
        expect(errorOf(await store.createObjective({ level: "annual", period: "2026", title: "a", parent_id: y.id })).code).toBe("invalid");
      });

      it("stores an objective's kind (committed by default) and edits it", async () => {
        const y = await annual();
        expect(y.kind).toBe("committed");
        const moon = value(await store.createObjective({ level: "annual", period: "2026", title: "Moonshot", kind: "aspirational" }));
        expect(moon.kind).toBe("aspirational");
        const edited = value(await store.updateObjective(y.id, { kind: "aspirational" }));
        expect(edited.kind).toBe("aspirational");
        expect((await store.listObjectives()).map((o) => o.kind)).toEqual(["aspirational", "aspirational"]);
        expect(errorOf(await store.createObjective({ level: "annual", period: "2026", title: "x", kind: "stretch" as never })).code).toBe("invalid");
      });

      it("edits an objective's title and parent", async () => {
        const y = await annual();
        const q = value(await store.createObjective({ level: "quarterly", period: "2026-Q4", title: "q" }));
        clock.set("2026-11-10T10:00:00.000Z");
        const edited = value(await store.updateObjective(q.id, { title: "Ship pilot", parent_id: y.id }));
        expect(edited).toMatchObject({ title: "Ship pilot", parent_id: y.id, updated_at: "2026-11-10T10:00:00.000Z" });
        expect((await store.listObjectives()).find((o) => o.id === q.id)).toEqual(edited);
        expect(errorOf(await store.updateObjective("missing", { title: "x" })).code).toBe("not_found");
      });

      it("key results: hand-edited current value, positive target, progress follows", async () => {
        const y = await annual();
        const kr = value(await store.createKeyResult({ objective_id: y.id, label: "Committed $", target: 2000000 }));
        expect(kr).toMatchObject({ objective_id: y.id, label: "Committed $", current: 0, target: 2000000 });
        const edited = value(await store.updateKeyResult(kr.id, { current: 500000 }));
        expect(edited.current).toBe(500000);
        expect((await store.listKeyResults()).map((k) => k.current)).toEqual([500000]);
        expect(errorOf(await store.updateKeyResult(kr.id, { target: 0 })).code).toBe("invalid");
        expect(errorOf(await store.createKeyResult({ objective_id: "missing", label: "x", target: 1 })).code).toBe("not_found");
      });

      it("links an item to a key result and unlinks it when the key result is deleted", async () => {
        const y = await annual();
        const kr = value(await store.createKeyResult({ objective_id: y.id, label: "Pilots", target: 3 }));
        const item = await mk("Pitch EPE");
        expect(value(await store.updateItem(item.id, { key_result_id: kr.id })).key_result_id).toBe(kr.id);
        expect(errorOf(await store.updateItem(item.id, { key_result_id: "missing" })).code).toBe("not_found");
        value(await store.deleteKeyResult(kr.id));
        expect((await store.getItem(item.id))!.key_result_id).toBeNull();
        expect(await store.listKeyResults()).toEqual([]);
      });

      it("deleting an objective removes its key results, unlinks items and orphans its quarterly children", async () => {
        const y = await annual();
        const q = value(await store.createObjective({ level: "quarterly", period: "2026-Q4", title: "q", parent_id: y.id }));
        const kr = value(await store.createKeyResult({ objective_id: y.id, label: "kr", target: 1 }));
        const item = await mk("linked");
        value(await store.updateItem(item.id, { key_result_id: kr.id }));
        value(await store.deleteObjective(y.id));
        expect((await store.listObjectives()).map((o) => [o.id, o.parent_id])).toEqual([[q.id, null]]);
        expect(await store.listKeyResults()).toEqual([]);
        expect((await store.getItem(item.id))!.key_result_id).toBeNull();
        expect(errorOf(await store.deleteObjective(y.id)).code).toBe("not_found");
      });
    });

    describe("orgs, checklist steps and KPIs", () => {
      it("gives an objective an org (Truda by default) and moves it", async () => {
        const a = value(await store.createObjective({ level: "annual", period: "2027", title: "Default" }));
        const p = value(await store.createObjective({ org: "personal", level: "annual", period: "2027", title: "Mine" }));
        expect([a.org, p.org]).toEqual(["truda", "personal"]);
        value(await store.updateObjective(a.id, { org: "arena" }));
        expect((await store.listObjectives()).map((o) => o.org)).toEqual(["arena", "personal"]);
        expect(errorOf(await store.createObjective({ org: "nope" as never, level: "annual", period: "2027", title: "x" })).code).toBe("invalid");
      });

      it("keeps a key result's steps, drops blank ones and leaves the score alone", async () => {
        const o = value(await store.createObjective({ level: "annual", period: "2027", title: "o" }));
        const k = value(await store.createKeyResult({ objective_id: o.id, label: "k", target: 1, steps: [{ text: " One ", done: false }, { text: " ", done: false }] }));
        expect(k.steps).toEqual([{ text: "One", done: false }]);
        value(await store.updateKeyResult(k.id, { steps: [{ text: "One", done: true }] }));
        const [stored] = await store.listKeyResults();
        expect(stored).toMatchObject({ steps: [{ text: "One", done: true }], current: 0 });
      });

      it("creates, reads, edits and deletes KPIs", async () => {
        const k = value(await store.createKpi({ org: "arena", label: "Active founders", target: 12 }));
        expect(await store.listKpis()).toEqual([k]);
        const e = value(await store.updateKpi(k.id, { current: 0, unit: "percent", better: "lower" }));
        expect(e).toMatchObject({ current: 0, unit: "percent", better: "lower", target: 12 });
        expect(await store.listKpis()).toEqual([e]);
        expect(value(await store.updateKpi(k.id, { current: null })).current).toBeNull();
        expect(errorOf(await store.createKpi({ org: "arena", label: " " })).code).toBe("invalid");
        expect(errorOf(await store.updateKpi("missing", {})).code).toBe("not_found");
        value(await store.deleteKpi(k.id));
        expect(await store.listKpis()).toEqual([]);
        expect(errorOf(await store.deleteKpi(k.id)).code).toBe("not_found");
      });
    });

    describe("Summary layout", () => {
      it("starts with the default, then keeps the saved order and minimized columns", async () => {
        expect((await store.getSummaryLayout()).order).toEqual(["truda", "theorem", "arena", "personal"]);
        const saved = value(await store.saveSummaryLayout({ order: ["personal", "truda"], minimized: ["arena"] }));
        expect(saved).toEqual({ order: ["personal", "truda", "theorem", "arena"], minimized: ["arena"] });
        expect(await store.getSummaryLayout()).toEqual(saved);
        value(await store.saveSummaryLayout({ ...saved, minimized: [] }));
        expect((await store.getSummaryLayout()).minimized).toEqual([]);
      });
    });

    describe("moving objectives, key results and KPIs", () => {
      const objective = async (title: string) => value(await store.createObjective({ level: "annual", period: "2027", title }));

      it("keeps a dragged order of objectives, with new ones last", async () => {
        const a = await objective("a");
        await objective("b");
        const c = await objective("c");
        value(await store.moveObjective(c.id, { org: "truda", anchor: { id: a.id, side: "before" } }));
        await objective("d");
        expect((await store.listObjectives()).map((o) => o.title)).toEqual(["c", "a", "b", "d"]);
        value(await store.moveObjective(a.id, { org: "arena", anchor: null }));
        const after = await store.listObjectives();
        expect(after.map((o) => `${o.title}:${o.org}`)).toEqual(["c:truda", "b:truda", "d:truda", "a:arena"]);
        value(await store.updateObjective(c.id, { title: "c2" }));
        expect((await store.listObjectives())[0]!.title).toBe("c2");
        expect(errorOf(await store.moveObjective("missing", { org: "truda", anchor: null })).code).toBe("not_found");
      });

      it("moves a key result to another objective and keeps its progress and linked items", async () => {
        const a = await objective("a");
        const b = await objective("b");
        const k1 = value(await store.createKeyResult({ objective_id: a.id, label: "k1", target: 4, current: 2 }));
        const k2 = value(await store.createKeyResult({ objective_id: b.id, label: "k2", target: 1 }));
        const item = value(await store.createItem({ title: "i", org: "truda" }));
        value(await store.updateItem(item.id, { key_result_id: k1.id }));
        value(await store.moveKeyResult(k1.id, { objective_id: b.id, anchor: { id: k2.id, side: "after" } }));
        expect((await store.listKeyResults()).map((k) => [k.label, k.objective_id, k.current])).toEqual([["k2", b.id, 0], ["k1", b.id, 2]]);
        expect((await store.listItems()).find((i) => i.id === item.id)!.key_result_id).toBe(k1.id);
        expect(errorOf(await store.moveKeyResult(k1.id, { objective_id: a.id, anchor: { id: k2.id, side: "before" } })).code).toBe("invalid");
      });

      it("moves KPIs within and between orgs", async () => {
        const a = value(await store.createKpi({ org: "truda", label: "a" }));
        const b = value(await store.createKpi({ org: "truda", label: "b" }));
        value(await store.moveKpi(b.id, { org: "truda", anchor: { id: a.id, side: "before" } }));
        expect((await store.listKpis()).map((k) => k.label)).toEqual(["b", "a"]);
        value(await store.moveKpi(b.id, { org: "personal", anchor: null }));
        expect((await store.listKpis()).map((k) => `${k.label}:${k.org}`)).toEqual(["a:truda", "b:personal"]);
      });
    });

    // ---------- snapshots (P6) ----------

    describe("snapshots (P6)", () => {
      const setup = async () => {
        value(await store.startWeek(W1));
        const a1 = value(await store.createItem({ title: "a1", org: "truda", sunday: W1 }));
        const a3 = value(await store.createItem({ title: "a3", org: "personal", sunday: W1 }));
        value(await store.assignSlot(W1, "A1", a1.id));
        value(await store.assignSlot(W1, "A3", a3.id));
        value(await store.updateItem(a1.id, { status: "done" }));
        return { a1, a3 };
      };

      it("snapshots only weeks that have ended, once", async () => {
        await setup();
        value(await store.startWeek(W2)); // pre-planning the next week never closes W1
        expect(await store.snapshotEndedWeeks("2026-11-14")).toEqual([]); // W1's Saturday: not over yet
        const written = await store.snapshotEndedWeeks("2026-11-15");
        expect(written).toHaveLength(1);
        expect(written[0]).toMatchObject({ signal_pct: 50, closed_at: T0, corrected_at: null });
        expect(written[0]!.counts.A).toEqual({ done: 1, total: 2 });
        expect(await store.snapshotEndedWeeks("2026-11-16")).toEqual([]);
        expect(await store.listSnapshots()).toEqual(written);
      });

      it("the stored snapshot equals the signal recomputed from items, even after carry-over", async () => {
        await setup();
        value(await store.startWeek(W2)); // carries a3 into W2 as a new row
        const [snap] = await store.snapshotEndedWeeks("2026-11-20");
        const w1 = (await store.getWeek(W1))!.week;
        const rows = await store.listItems({ week_id: w1.id });
        const aRows = rows.filter((r) => r.code?.startsWith("A"));
        expect(snap!.signal_pct).toBe((aRows.filter((r) => r.status === "done").length / aRows.length) * 100);
      });

      it("correcting a closed week recalculates it and records corrected_at", async () => {
        const { a3 } = await setup();
        await store.snapshotEndedWeeks("2026-11-15");
        value(await store.updateItem(a3.id, { status: "done" }));
        clock.set("2026-11-16T12:00:00.000Z");
        const fixed = value(await store.correctSnapshot(W1))!;
        expect(fixed).toMatchObject({ signal_pct: 100, closed_at: T0, corrected_at: "2026-11-16T12:00:00.000Z" });
        expect(await store.listSnapshots()).toEqual([fixed]);
      });

      it("correcting a week without a snapshot returns null; an unknown week is an error", async () => {
        await setup();
        expect(value(await store.correctSnapshot(W1))).toBeNull();
        expect(errorOf(await store.correctSnapshot(W3)).code).toBe("week_not_found");
      });
    });
  });
}
