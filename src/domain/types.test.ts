import { describe, expect, it } from "vitest";
import {
  SLOTS,
  connectionSchema,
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
  notes: "",
  org: "truda",
  priority: "A",
  target_date: "2026-11-13",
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
  it("accepts a null target date and an offset timestamp", () => {
    expect(itemSchema.safeParse({ ...item, target_date: null, created_at: "2026-11-12T10:20:00-05:00" }).success).toBe(
      true,
    );
  });
  it.each([
    ["empty title", { title: "   " }],
    ["unknown org", { org: "work" }],
    ["bad priority", { priority: "D" }],
    ["bad status", { status: "archived" }],
    ["impossible date", { target_date: "2026-02-30" }],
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
    const a = { monday: "2026-11-08", slot: "B10", item_id: "c1", carried: false };
    expect(slotAssignmentSchema.safeParse(a).success).toBe(true);
    expect(slotAssignmentSchema.safeParse({ ...a, slot: "A5" }).success).toBe(false);
    expect(slotAssignmentSchema.safeParse({ ...a, slot: "B15" }).success).toBe(false);
  });
});

describe("connectionSchema", () => {
  it("validates", () => {
    const c = { id: "c1", name: "Sam", org: "arena", note: "", done: false };
    expect(connectionSchema.safeParse(c).success).toBe(true);
    expect(connectionSchema.safeParse({ ...c, name: "" }).success).toBe(false);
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
    const e = { id: "e1", item_id: "i1", kind: "target_moved", from: "2026-11-12", to: "2026-11-14", at: ts };
    expect(itemEventSchema.safeParse(e).success).toBe(true);
    expect(itemEventSchema.safeParse({ ...e, kind: "created", from: null, to: null }).success).toBe(true);
    expect(itemEventSchema.safeParse({ ...e, kind: "deleted" }).success).toBe(false);
  });
});
