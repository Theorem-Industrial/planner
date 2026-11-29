import { describe, expect, it } from "vitest";
import { annualSection, quarterSection } from "./summary";
import type { Item, Week, WeekSnapshot } from "./types";

const now = "2026-11-12T15:00:00.000Z";
const week = (id: string, start: string, end: string): Week => ({ id, start_date: start, end_date: end, focus_areas: [] });
function a(id: string, weekId: string, done: boolean): Item {
  return {
    id, title: id, sub: "", notes: "", org: "truda", priority: "A", due_date: null, status: done ? "done" : "open", move_count: 0,
    created_at: now, updated_at: now, completed_at: done ? now : null, week_id: weekId, code: "A1", lane: "a_pro",
    carried_from: null, carried_weeks: 0, key_result_id: null, rank: 1, category: null, stage: "todo", delegated_to: null,
  };
}

const weeks = [week("w0", "2026-06-28", "2026-07-04"), week("w1", "2026-11-01", "2026-11-07"), week("w2", "2026-11-08", "2026-11-14")];
const snapshots: WeekSnapshot[] = [
  { week_id: "w0", signal_pct: 100, counts: { A: { done: 1, total: 1 }, B: { done: 0, total: 0 }, C: { done: 0, total: 0 } }, closed_at: now, corrected_at: null },
  { week_id: "w1", signal_pct: 40, counts: { A: { done: 2, total: 5 }, B: { done: 0, total: 0 }, C: { done: 0, total: 0 } }, closed_at: now, corrected_at: null },
];
const items = [a("x", "w2", true), a("y", "w2", false)];

describe("summary sections", () => {
  it("annual: year-to-date signal and a bar per quarter (future quarters empty)", () => {
    const s = annualSection(weeks, snapshots, items, "2026-11-12");
    expect(s.period).toBe("2026");
    expect(s.signal.pct).toBeCloseTo((100 + 40 + 50) / 3);
    expect(s.bars.map((b) => [b.label, b.pct])).toEqual([["Q1", null], ["Q2", 100], ["Q3", null], ["Q4", 45]]);
    expect(s.bars[3]!.offFocus).toBe(true);
  });

  it("quarter: quarter-to-date signal and a bar per started week, using snapshots", () => {
    const s = quarterSection(weeks, snapshots, items, "2026-11-12");
    expect(s.period).toBe("2026-Q4");
    expect(s.bars.map((b) => [b.label, b.pct, b.offFocus])).toEqual([["Nov 1", 40, true], ["Nov 8", 50, false]]);
    expect(s.signal.pct).toBe(45);
  });

  it("marks quarters after today as future", () => {
    const s = annualSection(weeks, snapshots, items, "2026-05-01");
    expect(s.bars.map((b) => b.future)).toEqual([false, false, true, true]);
  });
});
