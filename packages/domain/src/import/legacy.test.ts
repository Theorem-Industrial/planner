import { describe, expect, it } from "vitest";
import { LegacyImportError, mapLegacyFile, mapLegacySlot, sundayForMonday } from "./legacy";
import type { PlanItem } from "./plan";

const NOW = "2026-11-28T12:00:00.000Z";
const T = "2026-11-02T15:00:00.000Z";

const item = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: `Item ${id}`, notes: "", org: "truda", priority: "C", target_date: null, status: "open",
  move_count: 0, created_at: T, updated_at: T, completed_at: null, ...over,
});

// Mondays 2026-11-02, 11-09, 11-16 → Sundays 11-01, 11-08, 11-15.
const sample = () => ({
  version: 1,
  items: [
    item("i1", { priority: "A", title: "Close the round", notes: "call Sam", target_date: "2026-11-13", move_count: 2, status: "done", completed_at: "2026-11-12T10:00:00.000Z" }),
    item("i2", { priority: "A", org: "personal", title: "Dentist" }),
    item("i3", { priority: "B", title: "Hire PM" }),
    item("i4", { title: "Loose idea", notes: "someday" }),
    item("i5", { status: "dropped", title: "Dropped thing" }),
    item("i6", { title: "Displaced", priority: "C" }),
  ],
  connections: [
    { id: "c1", name: "Pat Lee", org: "theorem", note: "intro to LP", done: false },
    { id: "c2", name: "Ana Ruiz", org: "arena", note: "", done: true },
    { id: "c3", name: "Spare", org: "arena", note: "n", done: false },
  ],
  weeks: [
    { monday: "2026-11-02", focus_areas: [{ position: 1, name: "Fundraise" }, { position: 2, name: "Hire" }], board_check: { passed: true, notes: "", answered_at: T } },
    { monday: "2026-11-09", focus_areas: [{ position: 1, name: "Fundraise" }] },
    { monday: "2026-11-16", focus_areas: [] },
  ],
  assignments: [
    { monday: "2026-11-02", slot: "A1", item_id: "i1", carried: false },
    { monday: "2026-11-09", slot: "A1", item_id: "i1", carried: true },
    { monday: "2026-11-02", slot: "A3", item_id: "i2", carried: false },
    { monday: "2026-11-02", slot: "B1", item_id: "i3", carried: false },
    { monday: "2026-11-09", slot: "B4", item_id: "i3", carried: true },
    { monday: "2026-11-16", slot: "B9", item_id: "i3", carried: true },
    { monday: "2026-11-02", slot: "B10", item_id: "c1", carried: false },
    { monday: "2026-11-09", slot: "B12", item_id: "c2", carried: false },
    { monday: "2026-11-02", slot: "B3", item_id: "i6", carried: false },
  ],
  events: [
    { id: "e1", item_id: "i1", kind: "created", from: null, to: "A", at: T },
    { id: "e2", item_id: "i1", kind: "target_moved", from: "2026-11-11", to: "2026-11-13", at: T },
    { id: "e3", item_id: "i3", kind: "slot_changed", from: "B1", to: "B4", at: T },
    { id: "e4", item_id: "i1", kind: "status_changed", from: "open", to: "done", at: T },
    { id: "e5", item_id: "ghost", kind: "created", from: null, to: "C", at: T },
  ],
  plans: [{ date: "2026-11-03" }],
});

const byTitle = (items: PlanItem[], title: string) => items.filter((i) => i.title === title);

describe("slot and week mapping", () => {
  it("maps old B1–B9 to B6–B14, old B10–B14 to B1–B5, A unchanged", () => {
    expect(mapLegacySlot("A1")).toBe("A1");
    expect(mapLegacySlot("A4")).toBe("A4");
    expect(mapLegacySlot("B1")).toBe("B6");
    expect(mapLegacySlot("B9")).toBe("B14");
    expect(mapLegacySlot("B10")).toBe("B1");
    expect(mapLegacySlot("B14")).toBe("B5");
    expect(mapLegacySlot("C1")).toBeNull();
  });

  it("maps a Monday week to the Sunday before it", () => {
    expect(sundayForMonday("2026-11-02")).toBe("2026-11-01");
    expect(sundayForMonday("2026-01-05")).toBe("2026-01-04");
    expect(sundayForMonday("2026-01-01".replace("01-01", "12-28"))).toBe("2026-12-27");
  });

  it("creates Sunday–Saturday weeks with their focus-area names", () => {
    const { weeks } = mapLegacyFile(sample(), NOW);
    expect(weeks.map((w) => [w.start_date, w.end_date])).toEqual([
      ["2026-11-01", "2026-11-07"],
      ["2026-11-08", "2026-11-14"],
      ["2026-11-15", "2026-11-21"],
    ]);
    expect(weeks[0]!.focus_areas).toEqual([{ position: 1, name: "Fundraise" }, { position: 2, name: "Hire" }]);
  });
});

describe("item rows", () => {
  it("makes one row per week, with lane, rank and priority from the new slot", () => {
    const { items } = mapLegacyFile(sample(), NOW);
    const pm = byTitle(items, "Hire PM");
    expect(pm.map((r) => [r.week_start, r.lane, r.rank, r.priority])).toEqual([
      ["2026-11-01", "b_focus1", 1, "B"], // old B1 → B6, top of focus area 1
      ["2026-11-08", "b_focus1", 2, "B"], // old B4 → B9, focus area 1 second spot
      ["2026-11-15", "b_focus3", 3, "B"], // old B9 → B14, focus area 3 last spot
    ]);
    const a = byTitle(items, "Dentist")[0]!;
    expect([a.lane, a.rank, a.priority]).toEqual(["a_personal", 1, "A"]);
  });

  it("turns connections (old B10–B14) into B1–B5 items: person is the title, ask is sub", () => {
    const { items } = mapLegacyFile(sample(), NOW);
    const pat = byTitle(items, "Pat Lee")[0]!;
    expect([pat.lane, pat.rank, pat.priority, pat.sub, pat.org, pat.status]).toEqual(["b_conn", 1, "B", "intro to LP", "theorem", "open"]);
    const ana = byTitle(items, "Ana Ruiz")[0]!;
    expect([ana.lane, ana.rank, ana.status, ana.completed_at]).toEqual(["b_conn", 3, "done", NOW]);
  });

  it("chains carried weeks with carried_from and carried_weeks; earlier rows stay open", () => {
    const rows = byTitle(mapLegacyFile(sample(), NOW).items, "Hire PM");
    expect(rows.map((r) => [r.carried_weeks, r.carried_from])).toEqual([[0, null], [1, rows[0]!.id], [2, rows[1]!.id]]);
    const done = byTitle(mapLegacyFile(sample(), NOW).items, "Close the round");
    expect(done.map((r) => r.status)).toEqual(["open", "done"]);
    expect(done.map((r) => r.completed_at)).toEqual([null, "2026-11-12T10:00:00.000Z"]);
  });

  it("keeps notes, due date, move_count (on the last row) and dropped status", () => {
    const { items } = mapLegacyFile(sample(), NOW);
    const [first, last] = byTitle(items, "Close the round");
    expect([first!.notes, first!.due_date, first!.move_count]).toEqual(["call Sam", "2026-11-13", 0]);
    expect([last!.notes, last!.due_date, last!.move_count]).toEqual(["call Sam", "2026-11-13", 2]);
    const dropped = byTitle(items, "Dropped thing")[0]!;
    expect([dropped.status, dropped.week_start]).toEqual(["dropped", null]);
  });

  it("imports never-slotted items as backlog C rows and keeps a displaced open item's C state", () => {
    const { items } = mapLegacyFile(sample(), NOW);
    const loose = byTitle(items, "Loose idea")[0]!;
    expect([loose.week_start, loose.lane, loose.rank, loose.priority, loose.notes]).toEqual([null, null, null, "C", "someday"]);
    const displaced = byTitle(items, "Displaced");
    expect(displaced.map((r) => r.week_start)).toEqual(["2026-11-01", null]);
    expect(displaced.map((r) => r.status)).toEqual(["open", "open"]);
  });

  it("imports an unassigned connection as a backlog C item", () => {
    const spare = byTitle(mapLegacyFile(sample(), NOW).items, "Spare")[0]!;
    expect([spare.week_start, spare.priority, spare.sub]).toEqual([null, "C", "n"]);
  });
});

describe("events", () => {
  it("keeps events on the item's current row, with kinds and slot values mapped", () => {
    const plan = mapLegacyFile(sample(), NOW);
    const lastClose = byTitle(plan.items, "Close the round")[1]!;
    const lastPm = byTitle(plan.items, "Hire PM")[2]!;
    const kinds = plan.events.filter((e) => e.item_id === lastClose.id).map((e) => e.kind);
    expect(kinds).toEqual(["created", "due_moved", "status_changed"]);
    const slotEv = plan.events.find((e) => e.item_id === lastPm.id)!;
    expect([slotEv.kind, slotEv.from_value, slotEv.to_value]).toEqual(["slot_changed", "B6", "B9"]);
    expect(plan.events).toHaveLength(4);
  });

  it("warns about orphan events, day plans and (nothing else is dropped silently)", () => {
    const { warnings } = mapLegacyFile(sample(), NOW);
    expect(warnings.some((w) => w.includes("ghost"))).toBe(true);
    expect(warnings.some((w) => w.includes("day plan"))).toBe(true);
  });
});

describe("ids and refusals", () => {
  it("is deterministic: the same file gives the same ids", () => {
    const a = mapLegacyFile(sample(), NOW);
    const b = mapLegacyFile(sample(), "2030-01-01T00:00:00.000Z");
    expect(a.items.map((i) => i.id)).toEqual(b.items.map((i) => i.id));
    expect(a.events.map((e) => e.id)).toEqual(b.events.map((e) => e.id));
    expect(new Set(a.items.map((i) => i.id)).size).toBe(a.items.length);
  });

  it("refuses a file that is not the old version-1 format, naming the version", () => {
    expect(() => mapLegacyFile({ version: 4, items: [] }, NOW)).toThrow(LegacyImportError);
    expect(() => mapLegacyFile({ version: 4, items: [] }, NOW)).toThrow(/version 4/);
  });

  it("refuses a non-Monday week", () => {
    const f = sample();
    f.weeks[0]!.monday = "2026-11-03";
    expect(() => mapLegacyFile(f, NOW)).toThrow(/not a Monday/);
  });
});
