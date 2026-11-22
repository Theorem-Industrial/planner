import { describe, expect, it } from "vitest";
import { addDays } from "./dates";
import type { DomainContext } from "./events";
import { editItem, setStatus } from "./items";
import type { OrgId } from "./orgs";
import { slotOf } from "./slots";
import type { Item, Slot, SlotAssignment, Week } from "./types";
import {
  assignToSlot,
  clearFromSlot,
  previousWeek,
  renameFocusArea,
  startWeek,
  type PlannerState,
} from "./week";

const W1 = "2026-11-08";
const W2 = "2026-11-15";
const W3 = "2026-11-22";
const TS = "2026-11-09T09:00:00.000Z";
const NOW = "2026-11-16T07:00:00.000Z";

function ctx(): DomainContext {
  let n = 0;
  return { now: NOW, newId: () => `ev${++n}` };
}

function item(id: string, org: OrgId, priority: Item["priority"], extra: Partial<Item> = {}): Item {
  return {
    id,
    title: id,
    sub: "",
    notes: "",
    org,
    priority,
    target_date: null,
    status: "open",
    move_count: 0,
    created_at: TS,
    updated_at: TS,
    completed_at: null,
    ...extra,
  };
}

function at(monday: string, slot: Slot, id: string, carried = false): SlotAssignment {
  return { monday, slot, item_id: id, carried };
}

function week(sunday: string, names: string[] = []): Week {
  return {
    id: `wk-${sunday}`,
    start_date: sunday,
    end_date: addDays(sunday, 6),
    focus_areas: names.map((name, i) => ({ position: (i + 1) as 1 | 2 | 3, name })),
    board_check: null,
  };
}

/** Week 1 with a mix of open, done and dropped items; k1/k2 are connection items in B5/B3. */
function base(): PlannerState {
  return {
    weeks: [{ ...week(W1, ["Sales", "Hiring", "Health"]), board_check: { passed: true, notes: "ok", answered_at: TS } }],
    items: [
      item("a1", "truda", "A"),
      item("a2", "theorem", "A", { status: "done", completed_at: TS }),
      item("a3", "personal", "A"),
      item("b1", "arena", "B"),
      item("b4", "truda", "B", { status: "dropped" }),
      item("b7", "personal", "B"),
      item("c1", "truda", "C"),
      item("biz", "arena", "C"),
      item("k1", "theorem", "B"),
      item("k2", "theorem", "B", { status: "done", completed_at: TS }),
    ],
    assignments: [
      at(W1, "A1", "a1"),
      at(W1, "A2", "a2"),
      at(W1, "A3", "a3"),
      at(W1, "B1", "b1"),
      at(W1, "B4", "b4"),
      at(W1, "B7", "b7"),
      at(W1, "B5", "k1"),
      at(W1, "B3", "k2"),
    ],
  };
}

function start(state: PlannerState, monday = W2) {
  const r = startWeek(state, monday, ctx());
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}

function slotsOn(state: Pick<PlannerState, "assignments">, monday: string) {
  return Object.fromEntries(
    state.assignments.filter((a) => a.monday === monday).map((a) => [a.slot, a.item_id]),
  );
}

function unwrap<T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}

describe("startWeek carry-over", () => {
  it("carries uncompleted items, connection items included, into the same slots", () => {
    const out = start(base());
    expect(out.created).toBe(true);
    expect(out.carriedFrom).toBe(W1);
    expect(slotsOn(out, W2)).toEqual({ A1: "a1", A3: "a3", B1: "b1", B7: "b7", B5: "k1" });
  });

  it("does not carry done or dropped items, connection items included", () => {
    const out = start(base());
    const ids = out.carried.map((a) => a.item_id);
    expect(ids).not.toContain("a2");
    expect(ids).not.toContain("b4");
    expect(ids).not.toContain("k2");
  });

  it("leaves the old week untouched as history", () => {
    const prev = base();
    const out = start(prev);
    expect(slotsOn(out, W1)).toEqual(slotsOn(prev, W1));
    expect(out.weeks.find((w) => w.start_date === W1)).toEqual(prev.weeks[0]);
  });

  it("marks every carried assignment carried: true", () => {
    const out = start(base());
    expect(out.carried).toHaveLength(5);
    expect(out.assignments.filter((a) => a.monday === W2).every((a) => a.carried)).toBe(true);
  });

  it("copies focus-area names but not the board check", () => {
    const w2 = start(base()).weeks.find((w) => w.start_date === W2)!;
    expect(w2.focus_areas.map((f) => f.name)).toEqual(["Sales", "Hiring", "Health"]);
    expect(w2.board_check).toBeNull();
  });

  it("keeps priorities and emits no events for a clean carry", () => {
    const prev = base();
    const out = start(prev);
    expect(out.items).toEqual(prev.items);
    expect(out.events).toEqual([]);
  });

  it("carries from the latest earlier week when a week was skipped", () => {
    const out = start(base(), W3);
    expect(out.carriedFrom).toBe(W1);
    expect(slotsOn(out, W3)).toMatchObject({ A1: "a1", B5: "k1" });
  });

  it("starts an empty week when there is no earlier week", () => {
    const out = start({ weeks: [], assignments: [], items: [] }, W1);
    expect(out.created).toBe(true);
    expect(out.carriedFrom).toBeNull();
    expect(out.weeks).toEqual([{ ...week(W1), id: expect.any(String) }]);
  });

  it("drops an open item to C when its org no longer fits its A slot", () => {
    const prev = base();
    prev.items = prev.items.map((i) => (i.id === "a1" ? { ...i, org: "personal" } : i));
    const out = start(prev);
    expect(slotsOn(out, W2).A1).toBeUndefined();
    expect(out.items.find((i) => i.id === "a1")!.priority).toBe("C");
    expect(out.events.map((e) => [e.item_id, e.kind, e.from, e.to])).toEqual([
      ["a1", "slot_changed", "A1", null],
      ["a1", "priority_changed", "A", "C"],
    ]);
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

describe("carry-over runs once", () => {
  it("a second startWeek on the same week changes nothing", () => {
    const first = start(base());
    const second = start(first);
    expect(second.created).toBe(false);
    expect(second.carried).toEqual([]);
    expect(second.events).toEqual([]);
    expect(second.assignments).toEqual(first.assignments);
    expect(second.weeks).toEqual(first.weeks);
  });

  it("a cleared carried item stays cleared (and C) after startWeek again", () => {
    const first = start(base());
    const cleared = unwrap(clearFromSlot(first, W2, "A1", ctx()));
    expect(cleared.items.find((i) => i.id === "a1")!.priority).toBe("C");

    const again = start(cleared);
    expect(slotOf({ monday: W2, assignments: again.assignments }, "a1")).toBeNull();
    expect(again.items.find((i) => i.id === "a1")!.priority).toBe("C");
  });

  it("a reassigned carried item keeps its new slot after startWeek again", () => {
    const first = start(base());
    const moved = unwrap(assignToSlot(first, W2, "A2", "a1", ctx()));
    const again = start(moved);
    expect(slotsOn(again, W2)).toMatchObject({ A2: "a1" });
    expect(slotsOn(again, W2).A1).toBeUndefined();
    expect(again.assignments.find((a) => a.monday === W2 && a.slot === "A2")!.carried).toBe(false);
  });

  it("a carried slot taken by another item keeps the new item after startWeek again", () => {
    const first = start(base());
    const replaced = unwrap(assignToSlot(first, W2, "A1", "biz", ctx()));
    expect(replaced.items.find((i) => i.id === "a1")!.priority).toBe("C");
    const again = start(replaced);
    expect(slotsOn(again, W2).A1).toBe("biz");
    expect(slotOf({ monday: W2, assignments: again.assignments }, "a1")).toBeNull();
  });

  it("an edited carried item keeps its edit and its carried assignment", () => {
    const first = start(base());
    const edited = editItem(first.items.find((i) => i.id === "b1")!, { title: "Renamed" }, ctx()).item;
    const state = { ...first, items: first.items.map((i) => (i.id === "b1" ? edited : i)) };
    const again = start(state);
    expect(again.items.find((i) => i.id === "b1")!.title).toBe("Renamed");
    expect(again.assignments.find((a) => a.monday === W2 && a.slot === "B1")).toEqual(
      at(W2, "B1", "b1", true),
    );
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

  it("an item completed after carry-over isn't carried into the following week", () => {
    const first = start(base());
    const done = setStatus(first.items.find((i) => i.id === "a1")!, "done", ctx()).item;
    const state = { ...first, items: first.items.map((i) => (i.id === "a1" ? done : i)) };
    const w3 = start(state, W3);
    expect(w3.carriedFrom).toBe(W2);
    expect(slotsOn(w3, W3)).toEqual({ A3: "a3", B1: "b1", B7: "b7", B5: "k1" });
  });

  it("treats a week with assignments but no Week record as existing", () => {
    const prev = base();
    prev.assignments = [...prev.assignments, at(W2, "A4", "a3")];
    const out = start(prev);
    expect(out.created).toBe(false);
    expect(out.assignments).toEqual(prev.assignments);
  });
});

describe("slot writes emit events", () => {
  it("assigning an unslotted item emits slot_changed and priority_changed", () => {
    const out = unwrap(assignToSlot(base(), W1, "B2", "c1", ctx()));
    expect(out.events.map((e) => [e.item_id, e.kind, e.from, e.to])).toEqual([
      ["c1", "slot_changed", null, "B2"],
      ["c1", "priority_changed", "C", "B"],
    ]);
    expect(out.events.every((e) => e.at === NOW)).toBe(true);
  });

  it("displacing emits events for both items", () => {
    const out = unwrap(assignToSlot(base(), W1, "A1", "biz", ctx()));
    expect(out.events.map((e) => [e.item_id, e.kind, e.from, e.to])).toEqual([
      ["a1", "slot_changed", "A1", null],
      ["biz", "slot_changed", null, "A1"],
      ["a1", "priority_changed", "A", "C"],
      ["biz", "priority_changed", "C", "A"],
    ]);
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
