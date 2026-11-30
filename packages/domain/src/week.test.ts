import { describe, expect, it } from "vitest";
import { addDays } from "./dates";
import type { DomainContext } from "./events";
import { editItem, setStatus } from "./items";
import type { OrgId } from "./orgs";
import { sortCRows } from "./items";
import { placement, slotAt } from "./lanes";
import type { Item, Slot, Week } from "./types";
import {
  assignmentsOf,
  assignToSlot,
  clearFromSlot,
  moveItem,
  previousWeek,
  renameFocusArea,
  startWeek,
  weekAssignments,
  type PlannerState,
} from "./week";

const W1 = "2026-11-08";
const W2 = "2026-11-15";
const W3 = "2026-11-22";
const TS = "2026-11-09T09:00:00.000Z";
const NOW = "2026-11-16T07:00:00.000Z";

let idCounter = 0; // shared so ids stay unique across several startWeek calls in one test
function ctx(): DomainContext {
  return { now: NOW, newId: () => `ev${++idCounter}` };
}

function week(sunday: string, names: string[] = []): Week {
  return {
    id: `wk-${sunday}`,
    start_date: sunday,
    end_date: addDays(sunday, 6),
    focus_areas: names.map((name, i) => ({ position: (i + 1) as 1 | 2 | 3, name })),
  };
}

/** An item row. Pass `code` to put it in a slot of week 1 (its priority follows the slot). */
function item(id: string, org: OrgId, code: Slot | null, extra: Partial<Item> = {}): Item {
  const priority = code === null ? "C" : code.startsWith("A") ? "A" : "B";
  return {
    id,
    title: id,
    sub: "",
    week_id: code === null ? null : `wk-${W1}`,
    ...placement(code),
    carried_from: null,
    carried_weeks: 0,
    key_result_id: null,
    category: null,
    stage: "todo",
    delegated_to: null,
    notes: "",
    org,
    priority,
    due_date: null,
    status: "open",
    move_count: 0,
    created_at: TS,
    updated_at: TS,
    completed_at: null,
    ...extra,
  };
}

/** Week 1 with a mix of open, done and dropped items; k1/k2 are connection items in B5/B3. */
function base(): PlannerState {
  return {
    weeks: [{ ...week(W1, ["Sales", "Hiring", "Health"]) }],
    items: [
      item("a1", "truda", "A1"),
      item("a2", "theorem", "A2", { status: "done", completed_at: TS }),
      item("a3", "personal", "A3"),
      item("b1", "arena", "B1"),
      item("b4", "truda", "B4", { status: "dropped" }),
      item("b7", "personal", "B7"),
      item("c1", "truda", null),
      item("biz", "arena", null),
      item("k1", "theorem", "B5"),
      item("k2", "theorem", "B3", { status: "done", completed_at: TS }),
    ],
  };
}

function start(state: PlannerState, sunday = W2) {
  const r = startWeek(state, sunday, ctx());
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}

function slotsOn(state: PlannerState, sunday: string) {
  return Object.fromEntries(weekAssignments(state, sunday).map((a) => [a.slot, a.item_id]));
}

/** The rows of one week by slot, as `code → source id` (the source is `carried_from`, or the row itself). */
function sourcesOn(state: PlannerState, sunday: string) {
  const w = state.weeks.find((x) => x.start_date === sunday)!;
  return Object.fromEntries(
    state.items.filter((i) => i.week_id === w.id && i.code !== null).map((i) => [i.code, i.carried_from ?? i.id]),
  );
}

function unwrap<T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}

describe("assignmentsOf", () => {
  it("derives assignments from week_id + code, with carried from carried_from", () => {
    const first = start(base());
    const a = assignmentsOf(first);
    expect(a.filter((x) => x.start_date === W1)).toHaveLength(8);
    expect(a.filter((x) => x.start_date === W2).every((x) => x.carried)).toBe(true);
    expect(a.filter((x) => x.start_date === W1).every((x) => !x.carried)).toBe(true);
  });

  it("ignores items with no week or no code", () => {
    expect(assignmentsOf({ weeks: [week(W1)], items: [item("x", "truda", null), item("y", "truda", "A1", { week_id: "gone" })] })).toEqual([]);
  });
});

describe("startWeek carry-over", () => {
  it("carries uncompleted items, connection items included, into NEW rows in the same slots", () => {
    const out = start(base());
    expect(out.created).toBe(true);
    expect(out.carriedFrom).toBe(W1);
    expect(sourcesOn(out, W2)).toEqual({ A1: "a1", A3: "a3", B1: "b1", B7: "b7", B5: "k1" });
    for (const row of out.carried) {
      expect(base().items.map((i) => i.id)).not.toContain(row.id);
      expect(row.week_id).toBe(out.weeks.find((w) => w.start_date === W2)!.id);
    }
  });

  it("links each new row to the old one with carried_from and counts weeks", () => {
    const out = start(base());
    expect(out.carried.map((r) => r.carried_from).sort()).toEqual(["a1", "a3", "b1", "b7", "k1"]);
    expect(out.carried.every((r) => r.carried_weeks === 1)).toBe(true);
  });

  it("does not carry done or dropped items, connection items included", () => {
    const out = start(base());
    const from = out.carried.map((r) => r.carried_from);
    expect(from).not.toContain("a2");
    expect(from).not.toContain("b4");
    expect(from).not.toContain("k2");
  });

  it("leaves the old week's rows byte-identical (not done, not mutated)", () => {
    const prev = base();
    const out = start(prev);
    for (const old of prev.items) {
      expect(out.items.find((i) => i.id === old.id)).toEqual(old);
    }
    expect(out.weeks.find((w) => w.start_date === W1)).toEqual(prev.weeks[0]);
  });

  it("gives the new rows the same slot, org, due date, notes and move_count, open and undone", () => {
    const prev = base();
    prev.items = prev.items.map((i) =>
      i.id === "a1" ? { ...i, due_date: "2026-11-10", notes: "n", sub: "ask", move_count: 2 } : i,
    );
    const row = start(prev).carried.find((r) => r.carried_from === "a1")!;
    expect(row).toMatchObject({
      code: "A1",
      priority: "A",
      org: "truda",
      due_date: "2026-11-10",
      notes: "n",
      sub: "ask",
      move_count: 2,
      status: "open",
      completed_at: null,
      created_at: NOW,
      updated_at: NOW,
    });
  });

  it("copies focus-area names", () => {
    const w2 = start(base()).weeks.find((w) => w.start_date === W2)!;
    expect(w2.focus_areas.map((f) => f.name)).toEqual(["Sales", "Hiring", "Health"]);
  });

  it("emits a created event for each new row and nothing for the old ones", () => {
    const out = start(base());
    expect(out.events.map((e) => [e.kind, e.from])).toEqual(out.carried.map(() => ["created", null]));
    expect(out.events.map((e) => e.item_id)).toEqual(out.carried.map((r) => r.id));
  });

  it("carries from the latest earlier week when a week was skipped", () => {
    const out = start(base(), W3);
    expect(out.carriedFrom).toBe(W1);
    expect(sourcesOn(out, W3)).toMatchObject({ A1: "a1", B5: "k1" });
  });

  it("starts an empty week when there is no earlier week", () => {
    const out = start({ weeks: [], items: [] }, W1);
    expect(out.created).toBe(true);
    expect(out.carriedFrom).toBeNull();
    expect(out.carried).toEqual([]);
    expect(out.weeks).toEqual([{ ...week(W1), id: expect.any(String) }]);
  });

  it("carries an open item whose org no longer fits its A slot as a C item; its old row is untouched", () => {
    const prev = base();
    prev.items = prev.items.map((i) => (i.id === "a1" ? { ...i, org: "personal" } : i));
    const out = start(prev);
    const row = out.carried.find((r) => r.carried_from === "a1")!;
    expect(row).toMatchObject({
      code: null,
      priority: "C",
      org: "personal",
      status: "open",
      carried_weeks: 1,
      week_id: out.weeks.find((w) => w.start_date === W2)!.id,
    });
    expect(slotsOn(out, W2).A1).toBeUndefined();
    // The old row keeps its slot and priority, byte for byte.
    expect(out.items.find((i) => i.id === "a1")).toEqual(prev.items.find((i) => i.id === "a1"));
    // Other items still carry into their slots.
    expect(sourcesOn(out, W2)).toEqual({ A3: "a3", B1: "b1", B7: "b7", B5: "k1" });
  });

  it("rejects a date that isn't a Sunday, Monday included", () => {
    expect(startWeek(base(), "2026-11-16", ctx())).toEqual({
      ok: false,
      error: { code: "not_a_sunday", date: "2026-11-16" },
    });
  });

  it("does not mutate its input", () => {
    const prev = base();
    const copy = structuredClone(prev);
    start(prev);
    expect(prev).toEqual(copy);
  });
});

describe("carry-over chains over weeks", () => {
  it("carries the carried row again: carried_from points at the previous week's row, carried_weeks 2", () => {
    const w2 = start(base());
    const second = w2.carried.find((r) => r.carried_from === "a1")!;
    const w3 = start(w2, W3);
    expect(w3.carriedFrom).toBe(W2);
    const third = w3.carried.find((r) => r.carried_from === second.id)!;
    expect(third).toMatchObject({ code: "A1", carried_weeks: 2, status: "open" });
    // Three rows for the same task: one per week, each in its own week.
    const rows = w3.items.filter((i) => ["a1", second.id, third.id].includes(i.id));
    expect(new Set(rows.map((r) => r.week_id)).size).toBe(3);
  });

  it("a closed week's contents and signal inputs never change after carry-over", () => {
    const prev = base();
    const closedRows = (s: PlannerState) =>
      JSON.stringify(s.items.filter((i) => i.week_id === `wk-${W1}`).map((i) => [i, i.code]));
    const before = closedRows(prev);
    const w2 = start(prev);
    expect(closedRows(w2)).toBe(before);
    // Even after working on the carried rows in the new week and carrying again.
    let s: PlannerState = w2;
    const carried = w2.carried.find((r) => r.carried_from === "a1")!;
    s = { ...s, items: s.items.map((i) => (i.id === carried.id ? setStatus(i, "done", ctx()).item : i)) };
    s = unwrap(clearFromSlot(s, W2, "A3", ctx()));
    s = unwrap(assignToSlot(s, W2, "B2", "biz", ctx()));
    s = start(s, W3);
    expect(closedRows(s)).toBe(before);
    // A-slot done counts of week 1 (the weekly signal inputs) are unchanged.
    const aDone = (st: PlannerState) =>
      st.items.filter((i) => i.week_id === `wk-${W1}` && i.code?.startsWith("A") && i.status === "done").length;
    expect(aDone(s)).toBe(aDone(prev));
  });
});

describe("carry-over runs once", () => {
  it("a second startWeek on the same week changes nothing", () => {
    const first = start(base());
    const second = start(first);
    expect(second.created).toBe(false);
    expect(second.carried).toEqual([]);
    expect(second.events).toEqual([]);
    expect(second.items).toEqual(first.items);
    expect(second.weeks).toEqual(first.weeks);
  });

  it("a cleared carried row stays cleared (and C) after startWeek again", () => {
    const first = start(base());
    const cleared = unwrap(clearFromSlot(first, W2, "A1", ctx()));
    const row = cleared.items.find((i) => i.carried_from === "a1")!;
    expect(row).toMatchObject({ priority: "C", code: null });
    expect(row.week_id).toBe(first.weeks.find((w) => w.start_date === W2)!.id);

    const again = start(cleared);
    expect(again.created).toBe(false);
    expect(again.items.find((i) => i.id === row.id)).toMatchObject({ priority: "C", code: null });
    // The old week's row is untouched by clearing the carried one.
    expect(again.items.find((i) => i.id === "a1")).toMatchObject({ code: "A1", priority: "A" });
  });

  it("a reassigned carried row keeps its new slot after startWeek again", () => {
    const first = start(base());
    const moved = unwrap(assignToSlot(first, W2, "A2", first.carried.find((r) => r.carried_from === "a1")!.id, ctx()));
    const again = start(moved);
    expect(sourcesOn(again, W2)).toMatchObject({ A2: "a1" });
    expect(sourcesOn(again, W2).A1).toBeUndefined();
  });

  it("a carried slot taken by another item keeps the new item after startWeek again", () => {
    const first = start(base());
    const carriedA1 = first.carried.find((r) => r.carried_from === "a1")!;
    const replaced = unwrap(assignToSlot(first, W2, "A1", "biz", ctx()));
    expect(replaced.items.find((i) => i.id === carriedA1.id)).toMatchObject({ priority: "C", code: null });
    const again = start(replaced);
    expect(slotsOn(again, W2).A1).toBe("biz");
    expect(again.items.find((i) => i.id === "biz")).toMatchObject({ week_id: first.weeks.find((w) => w.start_date === W2)!.id, priority: "A" });
  });

  it("an edited carried row keeps its edit and its slot", () => {
    const first = start(base());
    const row = first.carried.find((r) => r.carried_from === "b1")!;
    const edited = editItem(row, { title: "Renamed" }, ctx()).item;
    const state = { ...first, items: first.items.map((i) => (i.id === row.id ? edited : i)) };
    const again = start(state);
    expect(again.items.find((i) => i.id === row.id)).toMatchObject({ title: "Renamed", code: "B1", carried_from: "b1" });
    expect(again.items.find((i) => i.id === "b1")!.title).toBe("b1");
  });

  it("a renamed focus area keeps its new name after startWeek again", () => {
    const first = start(base());
    const renamed = {
      ...first,
      weeks: first.weeks.map((w) => (w.start_date === W2 ? renameFocusArea(w, 2, "Fundraise") : w)),
    };
    const again = start(renamed);
    expect(again.weeks.find((w) => w.start_date === W2)!.focus_areas.map((f) => f.name)).toEqual([
      "Sales",
      "Fundraise",
      "Health",
    ]);
    expect(again.weeks.find((w) => w.start_date === W1)!.focus_areas[1]?.name).toBe("Hiring");
  });

  it("a row completed after carry-over isn't carried into the following week", () => {
    const first = start(base());
    const row = first.carried.find((r) => r.carried_from === "a1")!;
    const done = setStatus(row, "done", ctx()).item;
    const state = { ...first, items: first.items.map((i) => (i.id === row.id ? done : i)) };
    const w3 = start(state, W3);
    expect(w3.carriedFrom).toBe(W2);
    expect(w3.carried.map((r) => r.code).sort()).toEqual(["A3", "B1", "B5", "B7"]);
  });
});

describe("slot writes", () => {
  it("assigning an item with no week puts it in the week and emits slot_changed and priority_changed", () => {
    const state = base();
    const out = unwrap(assignToSlot(state, W1, "B2", "c1", ctx()));
    expect(out.events.map((e) => [e.item_id, e.kind, e.from, e.to])).toEqual([
      ["c1", "slot_changed", null, "B2"],
      ["c1", "priority_changed", "C", "B"],
    ]);
    expect(out.events.every((e) => e.at === NOW)).toBe(true);
    expect(out.items.find((i) => i.id === "c1")).toMatchObject({ week_id: `wk-${W1}`, code: "B2", priority: "B" });
  });

  it("refuses an item that belongs to another week", () => {
    const first = start(base());
    const r = assignToSlot(first, W2, "A2", "a1", ctx());
    expect(r).toEqual({ ok: false, error: { code: "item_in_other_week", item_id: "a1", week_id: `wk-${W1}` } });
  });

  it("fails on an unknown week", () => {
    expect(assignToSlot(base(), W2, "A1", "a1", ctx())).toEqual({
      ok: false,
      error: { code: "week_not_found", start_date: W2 },
    });
    expect(clearFromSlot(base(), W2, "A1", ctx()).ok).toBe(false);
  });

  it("displacing emits events for both items", () => {
    const out = unwrap(assignToSlot(base(), W1, "A1", "biz", ctx()));
    expect(out.events.map((e) => [e.item_id, e.kind, e.from, e.to])).toEqual([
      ["a1", "slot_changed", "A1", null],
      ["biz", "slot_changed", null, "A1"],
      ["a1", "priority_changed", "A", "C"],
      ["biz", "priority_changed", "C", "A"],
    ]);
    expect(out.items.find((i) => i.id === "a1")).toMatchObject({ code: null, priority: "C" });
  });

  it("moving within the week emits slot_changed from the old slot", () => {
    const out = unwrap(assignToSlot(base(), W1, "B2", "b1", ctx()));
    expect(out.events.map((e) => [e.item_id, e.kind, e.from, e.to])).toEqual([
      ["b1", "slot_changed", "B1", "B2"],
    ]);
  });

  it("re-assigning to the same slot emits nothing", () => {
    expect(unwrap(assignToSlot(base(), W1, "A1", "a1", ctx())).events).toEqual([]);
  });

  it("clearing emits slot_changed to null and priority_changed to C", () => {
    const out = unwrap(clearFromSlot(base(), W1, "B7", ctx()));
    expect(out.events.map((e) => [e.item_id, e.kind, e.from, e.to])).toEqual([
      ["b7", "slot_changed", "B7", null],
      ["b7", "priority_changed", "B", "C"],
    ]);
  });

  it("clearing a B1–B5 connection item emits events like any other item", () => {
    const out = unwrap(clearFromSlot(base(), W1, "B5", ctx()));
    expect(out.events.map((e) => [e.item_id, e.kind, e.from, e.to])).toEqual([
      ["k1", "slot_changed", "B5", null],
      ["k1", "priority_changed", "B", "C"],
    ]);
  });

  it("never touches items of other weeks", () => {
    const first = start(base());
    const out = unwrap(clearFromSlot(first, W2, "A1", ctx()));
    for (const old of first.items.filter((i) => i.week_id === `wk-${W1}`)) {
      expect(out.items.find((i) => i.id === old.id)).toEqual(old);
    }
  });

  it("rule violations come back as errors", () => {
    const r = assignToSlot(base(), W1, "A3", "biz", ctx());
    expect(r.ok).toBe(false);
  });
});

describe("renameFocusArea", () => {
  it("renames, adds and removes, keeping position order", () => {
    let w = week(W1, ["Sales"]);
    w = renameFocusArea(w, 3, "  Health ");
    w = renameFocusArea(w, 2, "Hiring");
    expect(w.focus_areas).toEqual([
      { position: 1, name: "Sales" },
      { position: 2, name: "Hiring" },
      { position: 3, name: "Health" },
    ]);
    expect(renameFocusArea(w, 1, "").focus_areas.map((f) => f.position)).toEqual([2, 3]);
    expect(renameFocusArea(w, 2, null).focus_areas.map((f) => f.position)).toEqual([1, 3]);
  });
});

describe("previousWeek", () => {
  it("finds the latest week strictly before the date", () => {
    const weeks = [week(W3), week(W1), week(W2)];
    expect(previousWeek(weeks, W3)!.start_date).toBe(W2);
    expect(previousWeek(weeks, W1)).toBeNull();
  });
});

describe("moveItem (the board)", () => {
  const move = (state: PlannerState, id: string, m: Parameters<typeof moveItem>[3], sunday = W1) =>
    moveItem(state, sunday, id, m, ctx());
  const codes = (state: PlannerState) =>
    Object.fromEntries(state.items.filter((i) => i.week_id === `wk-${W1}`).map((i) => [i.id, i.code]));
  /** A state with only the given slotted rows in week 1 (all open, all truda unless said). */
  const lane = (specs: Array<[string, Slot, OrgId?]>): PlannerState => ({
    weeks: [week(W1)],
    items: specs.map(([id, slot, org]) => item(id, org ?? "truda", slot)),
  });

  it("moves an item into a lane: the label is derived from the lane and rank, priority follows", () => {
    const out = unwrap(move(base(), "c1", { to: "B2" }));
    // base() has connection items in B1 (b1), B3 (k2 done), B4 (b4 dropped), B5 (k1): the lane is renumbered 1..n with c1 at position 2.
    const row = out.items.find((i) => i.id === "c1")!;
    expect(row).toMatchObject({ lane: "b_conn", priority: "B", week_id: `wk-${W1}` });
    expect(row.code).toBe(slotAtFor(row.lane!, row.rank!));
    expect(row.rank).toBe(2);
    expect(out.events[0]).toMatchObject({ item_id: "c1", kind: "slot_changed", from: null, to: "B2" });
    expect(out.events.map((e) => e.kind)).toContain("priority_changed");
  });

  it("derives the label from the rank: code is slotAt(lane, rank), always", () => {
    const out = unwrap(move(base(), "c1", { to: "B7" }));
    for (const row of out.items.filter((i) => i.week_id === `wk-${W1}` && i.code !== null)) {
      expect(row.code).toBe(slotAtFor(row.lane!, row.rank!));
    }
  });

  it("an empty lane starts at its first position whatever position you drop on", () => {
    const s: PlannerState = { weeks: [week(W1)], items: [item("x", "truda", null, { week_id: `wk-${W1}` })] };
    const out = unwrap(move(s, "x", { to: "B12" }));
    expect(out.items[0]).toMatchObject({ code: "B6", lane: "b_focus", rank: 1 });
  });

  it("moving the item labelled B9 above the item labelled B8 makes it B8, and the old B8 becomes B9", () => {
    const s = lane([["a", "B6"], ["b", "B7"], ["c", "B8"], ["d", "B9"]]);
    const out = unwrap(move(s, "d", { to: "B8" }));
    expect(codes(out)).toEqual({ a: "B6", b: "B7", d: "B8", c: "B9" });
    expect(out.events.map((e) => [e.item_id, e.kind, e.from, e.to])).toEqual([
      ["d", "slot_changed", "B9", "B8"],
      ["c", "slot_changed", "B8", "B9"],
    ]);
  });

  it("a longer move renumbers everything it passes: B12 up to B7 pushes B7..B11 down one", () => {
    const s = lane([["p6", "B6"], ["p7", "B7"], ["p8", "B8"], ["p9", "B9"], ["p10", "B10"], ["p11", "B11"], ["p12", "B12"]]);
    const out = unwrap(move(s, "p12", { to: "B7" }));
    expect(codes(out)).toEqual({ p6: "B6", p12: "B7", p7: "B8", p8: "B9", p9: "B10", p10: "B11", p11: "B12" });
  });

  it("moving down: B8 dropped on B10 lands at B10 and the ones it passed move up", () => {
    const s = lane([["a", "B6"], ["b", "B7"], ["c", "B8"], ["d", "B9"], ["e", "B10"]]);
    const out = unwrap(move(s, "c", { to: "B10" }));
    expect(codes(out)).toEqual({ a: "B6", b: "B7", d: "B8", e: "B9", c: "B10" });
  });

  it("the focus grid ranks row-major: positions 1–9 are B6 B7 B8 / B9 B10 B11 / B12 B13 B14", () => {
    const s = lane([]);
    let state = { ...s, items: ["i1", "i2", "i3", "i4", "i5", "i6", "i7", "i8", "i9"].map((id) => item(id, "truda", null, { week_id: `wk-${W1}` })) };
    for (const id of ["i1", "i2", "i3", "i4", "i5", "i6", "i7", "i8", "i9"]) {
      state = unwrap(move(state, id, { to: "B14" })) as unknown as typeof state; // always append to the lane
    }
    expect(Object.values(codes(state))).toEqual(["B6", "B7", "B8", "B9", "B10", "B11", "B12", "B13", "B14"]);
  });

  it("a full lane refuses an outside item (nothing is pushed to C) but still reorders its own", () => {
    const full = lane(["B6", "B7", "B8", "B9", "B10", "B11", "B12", "B13", "B14"].map((s, i) => [`f${i}`, s as Slot]));
    full.items = [...full.items, item("out", "truda", null, { week_id: `wk-${W1}` })];
    const r = move(full, "out", { to: "B6" });
    expect(r).toEqual({ ok: false, error: { code: "lane_full", slot: "B6", lane: "b_focus" } });
    const reorder = unwrap(move(full, "f8", { to: "B6" }));
    expect(codes(reorder).f8).toBe("B6");
    expect(codes(reorder).f0).toBe("B7");
    expect(Object.values(codes(reorder)).filter((c) => c === null)).toEqual([null]); // only "out" is unslotted
  });

  it("moves between lanes: the lane it leaves closes up, the lane it joins renumbers", () => {
    const s = lane([["c1", "B1"], ["c2", "B2"], ["c3", "B3"], ["f1", "B6"], ["f2", "B7"]]);
    const out = unwrap(move(s, "c2", { to: "B6" })); // connection → top of the focus grid
    expect(codes(out)).toEqual({ c1: "B1", c3: "B2", c2: "B6", f1: "B7", f2: "B8" });
  });

  it("closing a lane when an item leaves it renumbers the rest", () => {
    const s = lane([["a", "A1"], ["b", "A2"]]);
    const out = unwrap(move(s, "a", { to: "B6" }));
    expect(codes(out)).toEqual({ a: "B6", b: "A1" });
  });

  it("keeps the business/personal rule: a personal item cannot enter A1–A2, nor a business one A3–A4", () => {
    const s = lane([["biz", "A1"], ["me", "A3", "personal"], ["loose", "B1", "personal"]]);
    const r = move(s, "loose", { to: "A1" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("wrong_org_kind");
    const r2 = move(s, "biz", { to: "A3" });
    expect(r2.ok).toBe(false);
    const ok = unwrap(move(s, "loose", { to: "A3" })); // personal into the personal lane, before "me"
    expect(codes(ok)).toMatchObject({ loose: "A3", me: "A4" });
  });

  it("a third business item into full A1–A2 takes its spot and pushes the last one to the top of C (A3–A4 untouched)", () => {
    const s = lane([["a", "A1"], ["b", "A2"], ["c", "B1"]]);
    s.items = [...s.items, item("c1", "truda", null, { week_id: `wk-${W1}`, rank: 1 })];
    const out = unwrap(move(s, "c", { to: "A1" }));
    expect(codes(out)).toMatchObject({ c: "A1", a: "A2", b: null });
    const cRows = sortCRows(out.items.filter((i) => i.week_id === `wk-${W1}` && i.code === null));
    expect(cRows.map((i) => [i.id, i.rank])).toEqual([["b", 1], ["c1", 2]]);
    expect(out.items.find((i) => i.id === "b")).toMatchObject({ priority: "C", lane: null });
    expect(out.events.some((e) => e.item_id === "b" && e.kind === "priority_changed")).toBe(true);
  });

  it("a full B lane still refuses", () => {
    const s = lane([["a", "B1"], ["b", "B2"], ["c", "B3"], ["d", "B4"], ["e", "B5"], ["x", "B6"]]);
    expect(move(s, "x", { to: "B1" })).toEqual({ ok: false, error: { code: "lane_full", slot: "B1", lane: "b_conn" } });
  });

  it("moves to C: frees the position, closes the lane, ranks it among the C rows", () => {
    const prev = lane([["a", "A1"], ["b", "A2"]]);
    prev.items = [...prev.items, item("c1", "truda", null, { week_id: `wk-${W1}`, rank: 1 }), item("c2", "truda", null, { week_id: `wk-${W1}`, rank: 2 })];
    const out = unwrap(move(prev, "a", { to: "C", index: 1 }));
    expect(codes(out)).toMatchObject({ a: null, b: "A1" });
    const c = out.items.filter((i) => i.week_id === `wk-${W1}` && i.code === null);
    expect(sortCRows(c).map((i) => [i.id, i.rank])).toEqual([["c1", 1], ["a", 2], ["c2", 3]]);
    expect(out.items.find((i) => i.id === "a")).toMatchObject({ code: null, lane: null, priority: "C" });
  });

  it("reorders within C and clamps the index", () => {
    const prev = base();
    prev.items = prev.items.map((i) => (["c1", "biz"].includes(i.id) ? { ...i, week_id: `wk-${W1}` } : i));
    const top = unwrap(move(prev, "biz", { to: "C", index: 0 }));
    expect(sortCRows(top.items.filter((i) => i.code === null && i.week_id === `wk-${W1}`)).map((i) => i.id)).toEqual(["biz", "c1"]);
    const bottom = unwrap(move(top, "biz", { to: "C", index: 99 }));
    expect(sortCRows(bottom.items.filter((i) => i.code === null && i.week_id === `wk-${W1}`)).map((i) => i.id)).toEqual(["c1", "biz"]);
    expect(unwrap(move(top, "biz", { to: "C", index: -5 })).items.find((i) => i.id === "biz")!.rank).toBe(1);
  });

  it("done keeps the position and the A count; reopening restores the open state", () => {
    const done = unwrap(move(base(), "a1", { done: true }));
    expect(done.items.find((i) => i.id === "a1")).toMatchObject({ status: "done", code: "A1", priority: "A", completed_at: NOW });
    expect(done.events.map((e) => [e.kind, e.from, e.to])).toEqual([["status_changed", "open", "done"]]);
    const reopened = unwrap(move(done, "a1", { done: false }));
    expect(reopened.items.find((i) => i.id === "a1")).toMatchObject({ status: "open", completed_at: null });
  });

  it("a done item can be reopened into a position in one move; a done result cannot take one", () => {
    const prev = lane([]);
    prev.items = [item("c1", "truda", null, { status: "done", completed_at: TS, week_id: `wk-${W1}` })];
    const out = unwrap(move(prev, "c1", { to: "B9", done: false }));
    expect(out.items[0]).toMatchObject({ status: "open", code: "B6", priority: "B", lane: "b_focus", rank: 1 });
    const refused = move(prev, "c1", { to: "B9" });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.code).toBe("item_not_open");
  });

  it("a move to where the item already is, in a packed lane, changes nothing and emits nothing", () => {
    const s = lane([["a", "A1"], ["b", "A2"]]);
    const out = unwrap(move(s, "a", { to: "A1" }));
    expect(out.items).toEqual(s.items);
    expect(out.events).toEqual([]);
  });

  it("adopts an item that has no week into this week", () => {
    const out = unwrap(move(base(), "c1", { to: "C", index: 0 }));
    expect(out.items.find((i) => i.id === "c1")).toMatchObject({ week_id: `wk-${W1}`, code: null, rank: 1 });
  });

  it("returns typed errors for an unknown week, item or another week's item", () => {
    expect(move(base(), "a1", { to: "A2" }, W2)).toEqual({ ok: false, error: { code: "week_not_found", start_date: W2 } });
    expect(move(base(), "nope", { to: "A2" })).toEqual({ ok: false, error: { code: "not_found", id: "nope" } });
    const first = start(base());
    const r = move(first, "a1", { to: "A2" }, W2); // a1 belongs to week 1
    expect(r).toEqual({ ok: false, error: { code: "item_in_other_week", item_id: "a1", week_id: `wk-${W1}` } });
  });

  it("never touches rows of other weeks, and does not mutate its input", () => {
    const first = start(base());
    const carried = first.carried.find((r) => r.carried_from === "b7")!; // personal, B7
    const before = structuredClone(first);
    const out = unwrap(moveItem(first, W2, carried.id, { to: "A4" }, ctx()));
    for (const old of first.items.filter((i) => i.week_id === `wk-${W1}`)) {
      expect(out.items.find((i) => i.id === old.id)).toEqual(old);
    }
    expect(first).toEqual(before);
  });
});

describe("lane placement (rank is the truth, the label is derived)", () => {
  it("startWeek carries lane and rank, and the carried rows' labels derive from them", () => {
    const out = start(base());
    for (const row of out.carried) expect(row.code).toBe(row.lane ? slotAtFor(row.lane, row.rank!) : null);
  });
});

function slotAtFor(lane: NonNullable<Item["lane"]>, rank: number): Slot | null {
  return slotAt(lane, rank);
}
