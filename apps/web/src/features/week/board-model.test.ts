import { describe, expect, it } from "vitest";
import type { OrgId } from "@planner/domain/orgs";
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
    code,
    carried_from: null,
    carried_weeks: 0,
    key_result_id: null,
    rank: null,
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
    expect(freeSlots(rows, "A")).toEqual(["A3", "A4"]);
    expect(freeSlots(rows, "A", "a1")).toEqual(["A1", "A3", "A4"]);
    expect(freeSlots(rows, "B")).toHaveLength(13);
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

describe("planDrop on a position (lane)", () => {
  const rows = [
    row("a1", "A1"),
    row("a2", "A2", {}, "theorem"),
    row("p3", "A3", {}, "personal"),
    row("b1", "B1"),
    row("b7", "B7"),
    row("c1", null),
    done("fin", "A4", undefined, "personal"),
  ];
  const slot = (s: Slot) => ({ kind: "slot", slot: s }) as const;

  it("into a free position: a plain move", () => {
    expect(planDrop(rows, "c1", slot("B2"))).toEqual({ ok: true, move: { to: "B2" } });
    expect(planDrop(rows, "b1", slot("B3"))).toEqual({ ok: true, move: { to: "B3" } });
  });

  it("onto a taken position in the same column: a swap", () => {
    expect(planDrop(rows, "a1", slot("A2"))).toEqual({ ok: true, move: { to: "A2" } });
    expect(planDrop(rows, "b1", slot("B7"))).toEqual({ ok: true, move: { to: "B7" } });
  });

  it("onto a taken position in another column, or from C: blocked, with the reason", () => {
    const a = planDrop(rows, "b1", slot("A1"));
    expect(a).toEqual({ ok: false, message: expect.stringContaining('A1 is taken by "a1"') });
    const c = planDrop(rows, "c1", slot("B1"));
    expect(c.ok).toBe(false);
  });

  it("onto a finished item's position: blocked", () => {
    const r = planDrop(rows, "p3", slot("A4"));
    expect(r).toEqual({ ok: false, message: expect.stringContaining("held by a finished item") });
  });

  it("a done card dropped on a position reopens it there; on its own position, in place", () => {
    expect(planDrop(rows, "fin", slot("A4"))).toEqual({ ok: true, move: { done: false } });
    expect(planDrop(rows, "fin", slot("B5"))).toEqual({ ok: true, move: { to: "B5", done: false } });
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

  it("A: takes the first free position that suits the item's org", () => {
    const rows = [row("a1", "A1"), row("biz", null), row("me", null, {}, "personal")];
    expect(planDrop(rows, "biz", colA)).toEqual({ ok: true, move: { to: "A2" } });
    expect(planDrop(rows, "me", colA)).toEqual({ ok: true, move: { to: "A3" } });
  });

  it("A: blocked past capacity (all four positions in use, finished ones included)", () => {
    const rows = [row("a1", "A1"), row("a2", "A2"), row("a3", "A3", {}, "personal"), done("a4", "A4", undefined, "personal"), row("x", "B1")];
    expect(planDrop(rows, "x", colA)).toEqual({ ok: false, message: expect.stringContaining("A is full (4 of 4") });
  });

  it("A: blocked when only the other org's positions are free", () => {
    const rows = [row("a1", "A1"), row("a2", "A2"), row("x", null)];
    expect(planDrop(rows, "x", colA)).toEqual({ ok: false, message: expect.stringContaining("No free business position in A (A1–A2)") });
  });

  it("B: first free position, connections first; blocked when all 14 are used", () => {
    const rows = [row("b1", "B1"), row("b2", "B2"), row("x", null)];
    expect(planDrop(rows, "x", colB)).toEqual({ ok: true, move: { to: "B3" } });
    const full = Array.from({ length: 14 }, (_, i) => row(`b${i + 1}`, `B${i + 1}` as Slot)).concat(row("x", null));
    expect(planDrop(full, "x", colB)).toEqual({ ok: false, message: expect.stringContaining("B is full (14 of 14") });
  });

  it("dropping on the column it is already in does nothing", () => {
    const rows = [row("a1", "A1"), row("b1", "B1"), row("c1", null)];
    expect(planDrop(rows, "a1", colA)).toEqual({ ok: true, move: null });
    expect(planDrop(rows, "b1", colB)).toEqual({ ok: true, move: null });
  });

  it("C: frees the slot and goes to the bottom; Done: just marks it done", () => {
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
    expect(planDrop(rows, "c1", card("c3"))).toEqual({ ok: true, move: { to: "C", index: 1 } }); // c1 removed: [c2, c3] → before c3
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
