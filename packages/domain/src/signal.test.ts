import { describe, expect, it } from "vitest";
import { addDays } from "./dates";
import {
  annualSignal,
  isOffFocus,
  keyResultProgress,
  objectiveProgress,
  periodSignal,
  quarterOf,
  quarterSignal,
  recalculateSnapshot,
  snapshotMatches,
  snapshotsDue,
  snapshotWeek,
  tierOf,
  weekCounts,
  weekHasEnded,
  weeklySignal,
  yearOf,
} from "./signal";
import type { Item, KeyResult, Slot, Week, WeekSnapshot } from "./types";

const TS = "2026-11-01T09:00:00.000Z";
const NOW = "2026-11-22T07:00:00.000Z";

function week(sunday: string): Week {
  return {
    id: `wk-${sunday}`,
    start_date: sunday,
    end_date: addDays(sunday, 6),
    focus_areas: [],
  };
}

let n = 0;
function row(sunday: string, code: Slot | null, done = false, extra: Partial<Item> = {}): Item {
  return {
    id: `i${++n}`,
    title: "t",
    sub: "",
    notes: "",
    org: "truda",
    priority: code === null ? "C" : code.startsWith("A") ? "A" : "B",
    due_date: null,
    status: done ? "done" : "open",
    move_count: 0,
    created_at: TS,
    updated_at: TS,
    completed_at: done ? TS : null,
    week_id: `wk-${sunday}`,
    code,
    carried_from: null,
    carried_weeks: 0,
    key_result_id: null,
    rank: null,
    lane: null,
    category: null,
    stage: "todo",
    delegated_to: null,
    ...extra,
  };
}

const W1 = "2026-11-01";
const W2 = "2026-11-08";
const W3 = "2026-11-15";

describe("tierOf and weekCounts", () => {
  it("A1–A4 are A, B1–B14 are B, no slot is C", () => {
    expect(tierOf({ code: "A1" })).toBe("A");
    expect(tierOf({ code: "A4" })).toBe("A");
    expect(tierOf({ code: "B1" })).toBe("B");
    expect(tierOf({ code: "B14" })).toBe("B");
    expect(tierOf({ code: null })).toBe("C");
  });

  it("counts done and total per tier for one week only", () => {
    const items = [
      row(W1, "A1", true),
      row(W1, "A2"),
      row(W1, "B3", true),
      row(W1, null),
      row(W1, null, true),
      row(W2, "A1", true),
    ];
    expect(weekCounts(items, `wk-${W1}`)).toEqual({
      A: { done: 1, total: 2 },
      B: { done: 1, total: 1 },
      C: { done: 1, total: 2 },
    });
  });

  it("counts dropped rows as not done", () => {
    const items = [row(W1, "A1", true), row(W1, "A2", false, { status: "dropped" })];
    expect(weekCounts(items, `wk-${W1}`).A).toEqual({ done: 1, total: 2 });
  });
});

describe("weeklySignal", () => {
  it("is done A items / total A items, as a percentage", () => {
    const items = [row(W1, "A1", true), row(W1, "A2", true), row(W1, "A3"), row(W1, "A4", true)];
    expect(weeklySignal(items, `wk-${W1}`)).toEqual({ done: 3, total: 4, pct: 75, offFocus: false });
  });

  it("ignores B and C rows and other weeks", () => {
    const items = [row(W1, "A1", true), row(W1, "B1"), row(W1, null), row(W2, "A2")];
    expect(weeklySignal(items, `wk-${W1}`).pct).toBe(100);
  });

  it("has no signal (null), not 0%, when the week has no A items", () => {
    const s = weeklySignal([row(W1, "B1", true), row(W1, null)], `wk-${W1}`);
    expect(s).toEqual({ done: 0, total: 0, pct: null, offFocus: false });
  });

  it("is 0% with A items and none done, and flagged", () => {
    const s = weeklySignal([row(W1, "A1"), row(W1, "A3")], `wk-${W1}`);
    expect(s.pct).toBe(0);
    expect(s.offFocus).toBe(true);
  });

  it("flags only strictly under 50%", () => {
    expect(weeklySignal([row(W1, "A1", true), row(W1, "A2")], `wk-${W1}`)).toMatchObject({ pct: 50, offFocus: false });
    expect(weeklySignal([row(W1, "A1", true), row(W1, "A2"), row(W1, "A3")], `wk-${W1}`)).toMatchObject({
      offFocus: true,
    });
    expect(isOffFocus(49.99)).toBe(true);
    expect(isOffFocus(50)).toBe(false);
    expect(isOffFocus(null)).toBe(false);
  });

  it("an A item cleared to C no longer counts as A", () => {
    const items = [row(W1, "A1", true), row(W1, null, false, { priority: "C" })];
    expect(weeklySignal(items, `wk-${W1}`).pct).toBe(100);
  });

  it("a carried A row counts in the new week only; the old row stays in the old week", () => {
    const old = row(W1, "A1", false);
    const carried = row(W2, "A1", true, { carried_from: old.id, carried_weeks: 1 });
    const items = [old, carried];
    expect(weeklySignal(items, `wk-${W1}`).pct).toBe(0);
    expect(weeklySignal(items, `wk-${W2}`).pct).toBe(100);
  });
});

describe("snapshots", () => {
  it("a week has ended once its Saturday has passed, not on the Saturday itself", () => {
    expect(weekHasEnded(week(W1), "2026-11-07")).toBe(false); // Saturday
    expect(weekHasEnded(week(W1), "2026-11-08")).toBe(true); // next Sunday
    expect(weekHasEnded(week(W1), "2026-11-04")).toBe(false);
  });

  it("snapshots signal, A/B/C counts, closed_at and a null corrected_at", () => {
    const items = [row(W1, "A1", true), row(W1, "A2"), row(W1, "B1", true), row(W1, null)];
    expect(snapshotWeek(week(W1), items, NOW)).toEqual({
      week_id: `wk-${W1}`,
      signal_pct: 50,
      counts: { A: { done: 1, total: 2 }, B: { done: 1, total: 1 }, C: { done: 0, total: 1 } },
      closed_at: NOW,
      corrected_at: null,
    });
  });

  it("only weeks whose end date has passed are due; the current and next weeks are not", () => {
    const weeks = [week(W1), week(W2), week(W3), week("2026-11-22")];
    // Today is Sunday 2026-11-15: W1 (ends 11-07) and W2 (ends 11-14) have ended; W3 (current) and W4 (next) have not.
    const due = snapshotsDue(weeks, [], [], "2026-11-15", NOW);
    expect(due.map((s) => s.week_id)).toEqual([`wk-${W1}`, `wk-${W2}`]);
  });

  it("viewing or planning ahead never closes the current week", () => {
    expect(snapshotsDue([week(W3), week("2026-11-22")], [], [row("2026-11-22", "A1", true)], "2026-11-20", NOW)).toEqual([]);
  });

  it("is idempotent: once stored, nothing is due again and existing snapshots are not rewritten", () => {
    const weeks = [week(W1), week(W2)];
    const items = [row(W1, "A1", true), row(W2, "A1")];
    const first = snapshotsDue(weeks, [], items, "2026-11-20", NOW);
    expect(first).toHaveLength(2);
    expect(snapshotsDue(weeks, first, items, "2026-11-20", "2026-11-25T00:00:00.000Z")).toEqual([]);
    // Items changed afterwards: still nothing due (a closed week changes only through an explicit correction).
    const changed = [...items, row(W1, "A2", true)];
    expect(snapshotsDue(weeks, first, changed, "2026-11-21", NOW)).toEqual([]);
  });

  it("only snapshots the weeks that lack one", () => {
    const weeks = [week(W1), week(W2)];
    const have = [snapshotWeek(week(W1), [], TS)];
    expect(snapshotsDue(weeks, have, [], "2026-11-20", NOW).map((s) => s.week_id)).toEqual([`wk-${W2}`]);
  });

  it("the stored snapshot matches the signal recomputed from items", () => {
    const items = [row(W1, "A1", true), row(W1, "A2"), row(W1, "B1"), row(W1, null, true)];
    const snap = snapshotWeek(week(W1), items, NOW);
    expect(snapshotMatches(snap, items)).toBe(true);
  });

  it("a snapshot stops matching when the items change, until the week is explicitly corrected", () => {
    const items = [row(W1, "A1", true), row(W1, "A2")];
    const snap = snapshotWeek(week(W1), items, NOW);
    const edited = items.map((i) => (i.code === "A2" ? { ...i, status: "done" as const } : i));
    expect(snapshotMatches(snap, edited)).toBe(false);
    const fixed = recalculateSnapshot(snap, edited, "2026-11-23T10:00:00.000Z");
    expect(fixed).toMatchObject({ signal_pct: 100, closed_at: NOW, corrected_at: "2026-11-23T10:00:00.000Z" });
    expect(snapshotMatches(fixed, edited)).toBe(true);
  });

  it("recalculating a week with no A items gives a null signal", () => {
    const snap = snapshotWeek(week(W1), [row(W1, "A1", true)], NOW);
    expect(recalculateSnapshot(snap, [], NOW).signal_pct).toBeNull();
  });

  it("does not mutate its inputs", () => {
    const items = [row(W1, "A1", true)];
    const weeks = [week(W1)];
    const before = JSON.stringify([items, weeks]);
    snapshotsDue(weeks, [], items, "2026-11-20", NOW);
    expect(JSON.stringify([items, weeks])).toBe(before);
  });
});

describe("quarterOf and yearOf", () => {
  it("returns the calendar quarter around a date", () => {
    expect(quarterOf("2026-11-22")).toEqual({ start: "2026-10-01", end: "2026-12-31", label: "2026-Q4" });
    expect(quarterOf("2026-01-01")).toEqual({ start: "2026-01-01", end: "2026-03-31", label: "2026-Q1" });
    expect(quarterOf("2026-03-31")).toMatchObject({ label: "2026-Q1" });
    expect(quarterOf("2026-04-01")).toEqual({ start: "2026-04-01", end: "2026-06-30", label: "2026-Q2" });
    expect(quarterOf("2028-08-15")).toEqual({ start: "2028-07-01", end: "2028-09-30", label: "2028-Q3" });
  });

  it("returns the calendar year", () => {
    expect(yearOf("2026-11-22")).toEqual({ start: "2026-01-01", end: "2026-12-31", label: "2026" });
  });
});

describe("quarter and annual signal", () => {
  // Weeks 2026-10-04 … 2026-11-15; the current week is 2026-11-15 (today Wed 2026-11-18).
  const weeks = [week("2026-09-27"), week("2026-10-04"), week("2026-10-11"), week("2026-11-08"), week("2026-11-15"), week("2026-11-22")];
  const items = [
    row("2026-10-04", "A1", true), // 100 (but snapshotted as 100)
    row("2026-10-11", "A1"), // 0, snapshotted as 0
    row("2026-11-08", "A1", true),
    row("2026-11-08", "A2"), // 50, no snapshot yet (ended, not snapshotted)
    row("2026-11-15", "A1", true),
    row("2026-11-15", "A2", true),
    row("2026-11-15", "A3"),
    row("2026-11-15", "A4"), // live current week: 50
    row("2026-11-22", "A1", true), // next week: pre-planning, excluded
    row("2026-09-27", "A1", true), // previous quarter
  ];
  const snaps: WeekSnapshot[] = [
    snapshotWeek(weeks[1]!, items, NOW),
    snapshotWeek(weeks[2]!, items, NOW),
    snapshotWeek(weeks[0]!, items, NOW),
  ];
  const today = "2026-11-18";

  it("averages closed weeks from snapshots plus the live current week", () => {
    const q = quarterSignal(weeks, snaps, items, today);
    // Q4 weeks that have started: 10-04 (100), 10-11 (0), 11-08 (50 live), 11-15 (50 live).
    expect(q.weeks).toBe(4);
    expect(q.pct).toBeCloseTo((100 + 0 + 50 + 50) / 4);
    expect(q.offFocus).toBe(false);
  });

  it("uses the snapshot, not the items, for a closed week", () => {
    const drifted = items.map((i) => (i.week_id === "wk-2026-10-11" ? { ...i, status: "done" as const } : i));
    const q = quarterSignal(weeks, snaps, drifted, today);
    expect(q.pct).toBeCloseTo((100 + 0 + 50 + 50) / 4);
  });

  it("annual signal covers the whole year to date, previous quarters included", () => {
    const a = annualSignal(weeks, snaps, items, today);
    expect(a.weeks).toBe(5);
    expect(a.pct).toBeCloseTo((100 + 100 + 0 + 50 + 50) / 5);
  });

  it("leaves out weeks that have not started and weeks with no A items", () => {
    const noA = [...items, row("2026-10-18", "B1", true)];
    const withEmpty = [...weeks, week("2026-10-18")];
    expect(quarterSignal(withEmpty, snaps, noA, today).weeks).toBe(4);
  });

  it("is null, not 0%, when no week has a signal", () => {
    expect(quarterSignal([week("2026-11-15")], [], [row("2026-11-15", "B1")], today)).toEqual({
      pct: null,
      weeks: 0,
      offFocus: false,
    });
    expect(quarterSignal([], [], [], today).pct).toBeNull();
  });

  it("flags a quarter under 50%", () => {
    const low = [row("2026-11-15", "A1"), row("2026-11-15", "A2", true), row("2026-11-15", "A3")];
    expect(quarterSignal([week("2026-11-15")], [], low, today)).toMatchObject({ weeks: 1, offFocus: true });
  });

  it("assigns a week to the period its start date falls in", () => {
    const p = periodSignal([week("2026-09-27")], [], [row("2026-09-27", "A1", true)], quarterOf("2026-10-15"), "2026-10-15");
    expect(p.weeks).toBe(0); // starts Sep 27 (Q3) although it ends Oct 3 (Q4)
  });
});

describe("objective progress", () => {
  const kr = (id: string, objective_id: string, current: number, target: number): KeyResult => ({
    id,
    objective_id,
    label: id,
    current,
    target,
    steps: [],
    updated_at: NOW,
  });

  it("is current / target in percent for one key result", () => {
    expect(keyResultProgress({ current: 3, target: 12 })).toBe(25);
    expect(keyResultProgress({ current: 0, target: 10 })).toBe(0);
  });

  it("caps at 100% and floors at 0%", () => {
    expect(keyResultProgress({ current: 25, target: 10 })).toBe(100);
    expect(keyResultProgress({ current: -5, target: 10 })).toBe(0);
  });

  it("treats a target of 0 or less as 0%", () => {
    expect(keyResultProgress({ current: 5, target: 0 })).toBe(0);
    expect(keyResultProgress({ current: 5, target: -1 })).toBe(0);
  });

  it("averages an objective's key results, each capped", () => {
    const krs = [kr("k1", "o1", 50, 100), kr("k2", "o1", 300, 100), kr("k3", "o1", 0, 4), kr("x", "o2", 1, 1)];
    // (50 + 100 + 0) / 3
    expect(objectiveProgress({ id: "o1" }, krs)).toBeCloseTo(50);
    expect(objectiveProgress({ id: "o2" }, krs)).toBe(100);
  });

  it("is null for an objective with no key results", () => {
    expect(objectiveProgress({ id: "o3" }, [kr("k1", "o1", 1, 2)])).toBeNull();
  });
});
