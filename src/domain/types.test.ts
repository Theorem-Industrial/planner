import { describe, expect, it } from "vitest";
import {
  keyResultSchema,
  objectiveSchema,
  weekSnapshotSchema,
  SLOTS,
  dayPlanSchema,
  itemEventSchema,
  itemSchema,
  slotAssignmentSchema,
  weekSchema,
  type Item,
} from "./types";

const ts = "2026-11-12T15:20:00.000Z";

const item: Item = {
  id: "i1",
  title: "Ship board deck",
  sub: "",
  week_id: null,
  code: null,
  carried_from: null,
  carried_weeks: 0,
  key_result_id: null,
  notes: "",
  org: "truda",
  priority: "A",
  due_date: "2026-11-13",
  status: "open",
  move_count: 0,
  created_at: ts,
  updated_at: ts,
  completed_at: null,
};

describe("itemSchema", () => {
  it("accepts a valid item", () => {
    expect(itemSchema.parse(item)).toEqual(item);
  });
  it("accepts a null due date and an offset timestamp", () => {
    expect(itemSchema.safeParse({ ...item, due_date: null, created_at: "2026-11-12T10:20:00-05:00" }).success).toBe(
      true,
    );
  });
  it.each([
    ["empty title", { title: "   " }],
    ["unknown org", { org: "work" }],
    ["bad priority", { priority: "D" }],
    ["bad status", { status: "archived" }],
    ["impossible date", { due_date: "2026-02-30" }],
    ["negative move_count", { move_count: -1 }],
    ["fractional move_count", { move_count: 1.5 }],
    ["bad timestamp", { updated_at: "yesterday" }],
  ])("rejects %s", (_, patch) => {
    expect(itemSchema.safeParse({ ...item, ...patch }).success).toBe(false);
  });
});

describe("weekSchema", () => {
  const week = {
    id: "wk1",
    start_date: "2026-11-08",
    end_date: "2026-11-14",
    focus_areas: [
      { position: 1, name: "Fundraise" },
      { position: 2, name: "Hiring" },
    ],
    board_check: { passed: true, notes: "", answered_at: ts },
  };
  it("accepts a valid week", () => {
    expect(weekSchema.safeParse(week).success).toBe(true);
    expect(weekSchema.safeParse({ ...week, focus_areas: [], board_check: null }).success).toBe(true);
  });
  it("rejects a non-Sunday start (Monday included) and a wrong end date", () => {
    expect(weekSchema.safeParse({ ...week, start_date: "2026-11-09", end_date: "2026-11-15" }).success).toBe(false);
    expect(weekSchema.safeParse({ ...week, end_date: "2026-11-15" }).success).toBe(false);
  });
  it("rejects duplicate or out-of-range focus positions", () => {
    expect(
      weekSchema.safeParse({ ...week, focus_areas: [{ position: 1, name: "a" }, { position: 1, name: "b" }] }).success,
    ).toBe(false);
    expect(weekSchema.safeParse({ ...week, focus_areas: [{ position: 4, name: "a" }] }).success).toBe(false);
  });
});

describe("slotAssignmentSchema", () => {
  it("has 18 slots A1–A4, B1–B14", () => {
    expect(SLOTS).toHaveLength(18);
    expect(SLOTS[0]).toBe("A1");
    expect(SLOTS[17]).toBe("B14");
  });
  it("accepts a valid assignment and rejects a bad slot", () => {
    const a = { start_date: "2026-11-08", slot: "B10", item_id: "c1", carried: false };
    expect(slotAssignmentSchema.safeParse(a).success).toBe(true);
    expect(slotAssignmentSchema.safeParse({ ...a, slot: "A5" }).success).toBe(false);
    expect(slotAssignmentSchema.safeParse({ ...a, slot: "B15" }).success).toBe(false);
  });
});

describe("objectiveSchema, keyResultSchema, weekSnapshotSchema", () => {
  it("validates an objective with an optional parent", () => {
    const o = { id: "o1", level: "quarterly", parent_id: null, period: "2026-Q4", title: "Ship v1", updated_at: ts };
    expect(objectiveSchema.safeParse(o).success).toBe(true);
    expect(objectiveSchema.safeParse({ ...o, level: "monthly" }).success).toBe(false);
    expect(objectiveSchema.safeParse({ ...o, title: " " }).success).toBe(false);
  });

  it("validates a key result with numeric current and target", () => {
    const k = { id: "k1", objective_id: "o1", label: "Revenue", current: 5, target: 10, updated_at: ts };
    expect(keyResultSchema.safeParse(k).success).toBe(true);
    expect(keyResultSchema.safeParse({ ...k, current: "5" }).success).toBe(false);
    expect(keyResultSchema.safeParse({ ...k, target: Infinity }).success).toBe(false);
  });

  it("validates a snapshot, with a null signal allowed and a percentage bound", () => {
    const counts = { A: { done: 1, total: 2 }, B: { done: 0, total: 0 }, C: { done: 0, total: 3 } };
    const w = { week_id: "wk1", signal_pct: 50, counts, closed_at: ts, corrected_at: null };
    expect(weekSnapshotSchema.safeParse(w).success).toBe(true);
    expect(weekSnapshotSchema.safeParse({ ...w, signal_pct: null }).success).toBe(true);
    expect(weekSnapshotSchema.safeParse({ ...w, signal_pct: 101 }).success).toBe(false);
    expect(weekSnapshotSchema.safeParse({ ...w, counts: { ...counts, A: { done: -1, total: 2 } } }).success).toBe(false);
  });
});

describe("dayPlanSchema", () => {
  const plan = {
    date: "2026-11-12",
    status: "draft",
    entries: [
      { position: 1, item_id: "i1", text: null, done: false },
      { position: 2, item_id: null, text: "Call bank", done: true },
    ],
  };
  it("accepts item and free-text entries", () => {
    expect(dayPlanSchema.safeParse(plan).success).toBe(true);
  });
  it("rejects an entry with both or neither of item and text", () => {
    const both = { position: 3, item_id: "i2", text: "x", done: false };
    const neither = { position: 3, item_id: null, text: null, done: false };
    expect(dayPlanSchema.safeParse({ ...plan, entries: [both] }).success).toBe(false);
    expect(dayPlanSchema.safeParse({ ...plan, entries: [neither] }).success).toBe(false);
  });
  it("rejects duplicate positions and a bad status", () => {
    expect(dayPlanSchema.safeParse({ ...plan, entries: [plan.entries[0], plan.entries[0]] }).success).toBe(false);
    expect(dayPlanSchema.safeParse({ ...plan, status: "done" }).success).toBe(false);
  });
});

describe("itemEventSchema", () => {
  it("validates kinds", () => {
    const e = { id: "e1", item_id: "i1", kind: "due_moved", from: "2026-11-12", to: "2026-11-14", at: ts };
    expect(itemEventSchema.safeParse(e).success).toBe(true);
    expect(itemEventSchema.safeParse({ ...e, kind: "created", from: null, to: null }).success).toBe(true);
    expect(itemEventSchema.safeParse({ ...e, kind: "deleted" }).success).toBe(false);
  });
});
