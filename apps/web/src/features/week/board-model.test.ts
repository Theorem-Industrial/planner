import { describe, expect, it } from "vitest";
import type { OrgId } from "@planner/domain/orgs";
import { placement } from "@planner/domain/lanes";
import type { Item, Slot } from "@planner/domain/types";
import {
  cColumn,
  cardDropId,
  columnDropId,
  columnOf,
  columnUsage,
  doneColumn,
  freeSlots,
  nextDropId,
  parseDropId,
  planDrop,
  slotDropId,
} from "./board-model";

let n = 0;
function row(title: string, code: Slot | null, extra: Partial<Item> = {}, org: OrgId = "truda"): Item {
  return {
    id: title,
    title,
    sub: "",
    notes: "",
    org,
    priority: code === null ? "C" : code.startsWith("A") ? "A" : "B",
    due_date: null,
    status: "open",
    move_count: 0,
    created_at: `2026-11-0${(n++ % 9) + 1}T09:00:00.000Z`,
    updated_at: "2026-11-01T09:00:00.000Z",
    completed_at: null,
    week_id: "w1",
    ...placement(code),
    carried_from: null,
    carried_weeks: 0,
    key_result_id: null,
    category: null,
    stage: "todo",
    delegated_to: null,
    ...extra,
  };
}
const done = (title: string, code: Slot | null, at = "2026-11-10T09:00:00.000Z", org: OrgId = "truda") =>
  row(title, code, { status: "done", completed_at: at }, org);

describe("columnOf", () => {
  it("is done for done rows, A for A1–A4, B for B1–B14, C for no slot", () => {
    expect(columnOf(done("d", "A1"))).toBe("done");
    expect(columnOf(done("d", null))).toBe("done");
    expect(columnOf(row("a", "A4"))).toBe("A");
    expect(columnOf(row("b", "B1"))).toBe("B");
    expect(columnOf(row("b", "B14"))).toBe("B");
    expect(columnOf(row("c", null))).toBe("C");
  });
});

describe("drop ids", () => {
  it("round-trips slots, columns and cards, and rejects anything else", () => {
    expect(parseDropId(slotDropId("B9"))).toEqual({ kind: "slot", slot: "B9" });
    expect(parseDropId(columnDropId("done"))).toEqual({ kind: "column", column: "done" });
    expect(parseDropId(cardDropId("x"))).toEqual({ kind: "card", id: "x" });
    for (const bad of ["slot:Z9", "col:D", "nope", "", null, undefined]) expect(parseDropId(bad as string)).toBeNull();
  });

  it("steps through the keyboard order, clamped", () => {
    const order = ["a", "b", "c"];
    expect(nextDropId(order, "a", "ArrowDown")).toBe("b");
    expect(nextDropId(order, "a", "ArrowUp")).toBe("a");
    expect(nextDropId(order, "c", "ArrowRight")).toBe("c");
    expect(nextDropId(order, null, "ArrowDown")).toBe("a");
    expect(nextDropId(order, null, "ArrowUp")).toBe("c");
    expect(nextDropId(order, "a", "Enter")).toBeNull();
  });
});

describe("capacity", () => {
  const rows = [row("a1", "A1"), done("a2", "A2"), row("b1", "B1"), row("c", null)];
  it("a done row still holds its position", () => {
    expect(freeSlots(rows, "a_pro")).toEqual([]);
    expect(freeSlots(rows, "a_pro", "a1")).toEqual(["A1"]);
    expect(freeSlots(rows, "a_personal")).toEqual(["A3", "A4"]);
    expect(freeSlots(rows, "b_conn")).toEqual(["B2", "B3", "B4", "B5"]);
    for (const lane of ["b_focus1", "b_focus2", "b_focus3"] as const) expect(freeSlots(rows, lane)).toHaveLength(3);
    expect(columnUsage(rows, "A")).toEqual({ used: 2, capacity: 4 });
    expect(columnUsage(rows, "B")).toEqual({ used: 1, capacity: 14 });
  });
});

describe("column contents", () => {
  it("C is ranked rows first and hides done and dropped rows; Done is newest first", () => {
    const rows = [
      row("u1", null),
      row("r2", null, { rank: 2 }),
      row("r1", null, { rank: 1 }),
      row("x", null, { status: "dropped" }),
      done("old", null, "2026-11-01T00:00:00.000Z"),
      done("new", "A1", "2026-11-09T00:00:00.000Z"),
    ];
    expect(cColumn(rows).map((r) => r.title)).toEqual(["r1", "r2", "u1"]);
    expect(doneColumn(rows).map((r) => r.title)).toEqual(["new", "old"]);
  });
});

describe("planDrop on a position", () => {
  const rows = [
    row("a1", "A1"),
    row("a2", "A2", {}, "theorem"),
    row("p3", "A3", {}, "personal"),
    row("b1", "B1"),
    row("f1", "B6"),
    row("f2", "B7"),
    row("c1", null),
    done("fin", "A4", undefined, "personal"),
  ];
  const slot = (s: Slot) => ({ kind: "slot", slot: s }) as const;

  it("onto a position in a lane with room: an insert (the cards below move down)", () => {
    expect(planDrop(rows, "c1", slot("B7"))).toEqual({ ok: true, move: { to: "B7" } });
    expect(planDrop(rows, "b1", slot("B6"))).toEqual({ ok: true, move: { to: "B6" } }); // connection to the top of the grid
    expect(planDrop(rows, "f2", slot("B6"))).toEqual({ ok: true, move: { to: "B6" } }); // reorder inside the grid
  });

  it("onto a taken position in the same column: a reorder, not a block", () => {
    expect(planDrop(rows, "a1", slot("A2"))).toEqual({ ok: true, move: { to: "A2" } });
  });

  it("a full Top Priorities lane takes the drop (its last card goes to C); a full B lane blocks, with the reason", () => {
    expect(planDrop(rows, "c1", slot("A1"))).toEqual({ ok: true, move: { to: "A1" } }); // A1–A2 hold a1 and a2
    const full = [...Array.from({ length: 9 }, (_, i) => row(`g${i}`, `B${i + 6}` as Slot)), row("out", null)];
    expect(planDrop(full, "out", slot("B6"))).toEqual({ ok: false, message: expect.stringContaining("Focus Area 1: all 3 spots are taken") });
    expect(planDrop(full, "g6", slot("B6"))).toEqual({ ok: true, move: { to: "B6" } }); // B12 is in focus area 1: its own lane can still reorder
  });

  it("the business/personal rule blocks a wrong-kind drop on the lane", () => {
    expect(planDrop(rows, "p3", slot("A1"))).toEqual({ ok: false, message: "Professional Top Priorities only takes business items, and this one is personal." });
    expect(planDrop(rows, "a1", slot("A3"))).toEqual({ ok: false, message: "Personal Top Priorities only takes personal items, and this one is business." });
  });

  it("a done card dropped on a position reopens it there; on its own position, in place", () => {
    expect(planDrop(rows, "fin", slot("A4"))).toEqual({ ok: true, move: { done: false } });
    expect(planDrop(rows, "fin", slot("A3"))).toEqual({ ok: true, move: { to: "A3", done: false } });
  });

  it("dropping where it already is does nothing", () => {
    expect(planDrop(rows, "a1", slot("A1"))).toEqual({ ok: true, move: null });
    expect(planDrop(rows, "missing", slot("A1"))).toEqual({ ok: true, move: null });
    expect(planDrop(rows, "a1", null)).toEqual({ ok: true, move: null });
  });
});

describe("planDrop on a column", () => {
  const colA = { kind: "column", column: "A" } as const;
  const colB = { kind: "column", column: "B" } as const;
  const colC = { kind: "column", column: "C" } as const;
  const colDone = { kind: "column", column: "done" } as const;

  it("A: the lane that suits the card's org, first free position", () => {
    const rows = [row("a1", "A1"), row("biz", null), row("me", null, {}, "personal")];
    expect(planDrop(rows, "biz", colA)).toEqual({ ok: true, move: { to: "A2" } });
    expect(planDrop(rows, "me", colA)).toEqual({ ok: true, move: { to: "A3" } });
  });

  it("A: a full lane gives the card its last spot (that spot's card drops to the top of C), even if the other lane has room", () => {
    const rows = [row("a1", "A1"), row("a2", "A2"), row("x", null)];
    expect(planDrop(rows, "x", colA)).toEqual({ ok: true, move: { to: "A2" } });
  });

  it("B: connections first, then the grid row-major; blocked when all 14 are used", () => {
    const rows = [row("b1", "B1"), row("b2", "B2"), row("x", null)];
    expect(planDrop(rows, "x", colB)).toEqual({ ok: true, move: { to: "B3" } });
    const conn = Array.from({ length: 5 }, (_, i) => row(`c${i}`, `B${i + 1}` as Slot));
    const grid = [...conn, row("g1", "B6"), row("g2", "B7"), row("x", null)];
    expect(planDrop(grid, "x", colB)).toEqual({ ok: true, move: { to: "B8" } }); // the next cell of the top row
    const full = [...conn, ...Array.from({ length: 9 }, (_, i) => row(`g${i}`, `B${i + 6}` as Slot)), row("x", null)];
    expect(planDrop(full, "x", colB)).toEqual({ ok: false, message: expect.stringContaining("B is full (14 of 14") });
  });

  it("dropping on the column it is already in does nothing", () => {
    const rows = [row("a1", "A1"), row("b1", "B1"), row("c1", null)];
    expect(planDrop(rows, "a1", colA)).toEqual({ ok: true, move: null });
    expect(planDrop(rows, "b1", colB)).toEqual({ ok: true, move: null });
  });

  it("C: frees the position and goes to the bottom; Done: just marks it done", () => {
    const rows = [row("a1", "A1"), row("c1", null)];
    expect(planDrop(rows, "a1", colC)).toEqual({ ok: true, move: { to: "C" } });
    expect(planDrop(rows, "a1", colDone)).toEqual({ ok: true, move: { done: true } });
    expect(planDrop(rows, "c1", colDone)).toEqual({ ok: true, move: { done: true } });
  });

  it("a done card dropped on a column reopens it: in place for its own column, else into a free position or C", () => {
    const rows = [done("d1", "A1"), done("d2", null), done("d3", "B2"), row("a2", "A2")];
    expect(planDrop(rows, "d1", colA)).toEqual({ ok: true, move: { done: false } });
    expect(planDrop(rows, "d3", colB)).toEqual({ ok: true, move: { done: false } });
    expect(planDrop(rows, "d2", colC)).toEqual({ ok: true, move: { to: "C", done: false } });
    expect(planDrop(rows, "d2", colB)).toEqual({ ok: true, move: { to: "B1", done: false } });
    expect(planDrop(rows, "d1", colB)).toEqual({ ok: true, move: { to: "B1", done: false } });
    expect(planDrop(rows, "d1", colDone)).toEqual({ ok: true, move: null });
  });
});

describe("planDrop on a C card", () => {
  const rows = [row("c1", null, { rank: 1 }), row("c2", null, { rank: 2 }), row("c3", null, { rank: 3 }), row("a1", "A1")];
  const card = (id: string) => ({ kind: "card", id }) as const;

  it("inserts before the card it lands on, counting without the dragged card", () => {
    expect(planDrop(rows, "c3", card("c1"))).toEqual({ ok: true, move: { to: "C", index: 0 } });
    expect(planDrop(rows, "c1", card("c3"))).toEqual({ ok: true, move: { to: "C", index: 1 } });
    expect(planDrop(rows, "a1", card("c2"))).toEqual({ ok: true, move: { to: "C", index: 1 } });
  });

  it("dropping a card back where it is does nothing", () => {
    expect(planDrop(rows, "c2", card("c3"))).toEqual({ ok: true, move: null });
  });

  it("a done card dropped on a C card reopens into C", () => {
    const withDone = [...rows, done("d", null)];
    expect(planDrop(withDone, "d", card("c1"))).toEqual({ ok: true, move: { to: "C", index: 0, done: false } });
  });
});
