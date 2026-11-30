import { describe, expect, it } from "vitest";
import type { Item, Week } from "@planner/domain/types";
import { calendarItems, dayDropId, itemsOn, monthGrid, planCalendarDrop, plannedNewDate, shift } from "./calendar-model";

const now = "2026-11-12T15:00:00.000Z";
function row(id: string, extra: Partial<Item> = {}): Item {
  return {
    id, title: id, sub: "", notes: "", org: "truda", priority: "C", due_date: "2026-11-12", status: "open", move_count: 0,
    created_at: now, updated_at: now, completed_at: null, week_id: "w", code: null, lane: null, carried_from: null,
    carried_weeks: 0, key_result_id: null, rank: null, category: null, stage: "todo", delegated_to: null, ...extra,
  };
}
const weeks: Week[] = [
  { id: "w", start_date: "2026-11-08", end_date: "2026-11-14", focus_areas: [] },
  { id: "old", start_date: "2026-11-01", end_date: "2026-11-07", focus_areas: [] },
];
const TODAY = "2026-11-12";

describe("calendar model", () => {
  it("shows dated, non-dropped, current rows only", () => {
    const rows = [row("a"), row("b", { due_date: null }), row("c", { status: "dropped" }), row("old"), row("new", { carried_from: "old" })];
    expect(calendarItems(rows).map((r) => r.id)).toEqual(["a", "new"]);
  });

  it("sorts a day A, then B, then C", () => {
    const rows = [row("c"), row("b2", { code: "B2", lane: "b_conn", rank: 2 }), row("a3", { code: "A3", lane: "a_personal", rank: 1 }), row("x", { due_date: "2026-11-13" })];
    expect(itemsOn(rows, "2026-11-12").map((r) => r.id)).toEqual(["a3", "b2", "c"]);
  });

  it("builds a Sunday-start month grid and shifts by month, week and day", () => {
    const grid = monthGrid("2026-11-18");
    expect(grid[0]![0]).toBe("2026-11-01");
    expect(grid.at(-1)![6]).toBe("2026-12-05");
    expect(grid).toHaveLength(5);
    expect(shift("month", "2026-12-15", 1)).toBe("2027-01-01");
    expect(shift("month", "2026-01-15", -1)).toBe("2025-12-01");
    expect(shift("week", "2026-11-12", -1)).toBe("2026-11-05");
    expect(shift("day", "2026-11-30", 1)).toBe("2026-12-01");
  });

  it("reorders within a day through the board's rank: B9 onto B8 becomes B8", () => {
    const rows = [row("b8", { code: "B8", lane: "b_focus3", rank: 1 }), row("b9", { code: "B9", lane: "b_focus1", rank: 2 })];
    expect(planCalendarDrop(rows, weeks, "b9", "b8", TODAY)).toEqual({ ok: true, sunday: "2026-11-08", move: { to: "B8" } });
  });

  it("C items reorder by index among the week's C rows", () => {
    const rows = [row("c1", { rank: 1 }), row("c2", { rank: 2 }), row("c3", { rank: 3, due_date: "2026-11-13" })];
    expect(planCalendarDrop(rows, weeks, "c2", "c1", TODAY)).toEqual({ ok: true, sunday: "2026-11-08", move: { to: "C", index: 0 } });
  });

  it("refuses crossing tiers, other days, other weeks, unplanned items and ended weeks", () => {
    const a = row("a", { code: "A1", lane: "a_pro", rank: 1 });
    const c = row("c");
    expect(planCalendarDrop([a, c], weeks, "c", "a", TODAY)).toMatchObject({ ok: false, message: expect.stringContaining("A stays before B") });
    expect(planCalendarDrop([c, row("d", { due_date: "2026-11-13" })], weeks, "c", "d", TODAY)).toMatchObject({ ok: false });
    expect(planCalendarDrop([c, row("e", { week_id: null })], weeks, "c", "e", TODAY)).toMatchObject({ ok: false });
    const o1 = row("o1", { week_id: "old" });
    const o2 = row("o2", { week_id: "old" });
    expect(planCalendarDrop([o1, o2], weeks, "o1", "o2", TODAY)).toMatchObject({ ok: false, message: expect.stringContaining("ended") });
  });
});

describe("plannedNewDate (drag a card to another day)", () => {
  const rows = [
    { id: "a", code: null, due_date: "2026-11-11" },
    { id: "b", code: "A1", due_date: "2026-11-13" },
  ] as unknown as Item[];
  it("a drop on another day's cell or card gives that day as the new due date", () => {
    expect(plannedNewDate(rows, "a", dayDropId("2026-11-14"))).toBe("2026-11-14");
    expect(plannedNewDate(rows, "a", "b")).toBe("2026-11-13");
  });
  it("a drop on its own day, or nowhere, changes nothing", () => {
    expect(plannedNewDate(rows, "a", dayDropId("2026-11-11"))).toBeNull();
    expect(plannedNewDate(rows, "a", null)).toBeNull();
  });
});
