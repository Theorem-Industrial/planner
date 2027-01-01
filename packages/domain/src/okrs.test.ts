import { describe, expect, it } from "vitest";
import { checkPeriod, countHint, editKeyResult, editObjective, keyResultScore, meetsExpectation, newKeyResult, newObjective, objectiveCascade, objectiveScore, scoreBand } from "./okrs";
import type { KeyResult, Objective } from "./types";

const ctx = { now: "2026-11-12T15:00:00.000Z", newId: (() => { let n = 0; return () => `o${++n}`; })() };
const year: Objective = { id: "y", org: "truda", level: "annual", kind: "committed", parent_id: null, period: "2026", title: "Raise", updated_at: ctx.now };

describe("okrs", () => {
  it("checks periods by level", () => {
    expect(checkPeriod("annual", "2026")).toBeNull();
    expect(checkPeriod("annual", "26")).not.toBeNull();
    expect(checkPeriod("quarterly", "2026-Q4")).toBeNull();
    expect(checkPeriod("quarterly", "2026-Q5")).not.toBeNull();
  });

  it("a quarterly objective may support an annual one of the same year", () => {
    expect(newObjective({ level: "quarterly", period: "2026-Q2", title: "q", parent_id: "y" }, [year], ctx).ok).toBe(true);
    expect(newObjective({ level: "quarterly", period: "2027-Q2", title: "q", parent_id: "y" }, [year], ctx).ok).toBe(false);
  });

  it("an objective cannot support itself and edits keep the same object when nothing changes", () => {
    const q: Objective = { ...year, id: "q", level: "quarterly", period: "2026-Q4" };
    expect(editObjective(q, { parent_id: "q" }, [year, q], ctx).ok).toBe(false);
    const same = editObjective(year, { title: "Raise" }, [year], ctx);
    expect(same.ok && same.value).toBe(year);
  });

  it("key results need a positive target and a label", () => {
    expect(newKeyResult({ objective_id: "y", label: "x", target: 0 }, [year], ctx).ok).toBe(false);
    expect(newKeyResult({ objective_id: "y", label: " ", target: 1 }, [year], ctx).ok).toBe(false);
    const kr = newKeyResult({ objective_id: "y", label: "x", target: 10 }, [year], ctx);
    expect(kr.ok && kr.value.current).toBe(0);
    if (!kr.ok) return;
    const r = editKeyResult(kr.value, { current: Number.NaN }, ctx);
    expect(r.ok).toBe(false);
  });

  it("cascade lists key results to delete and children to orphan", () => {
    const krs: KeyResult[] = [{ id: "k1", objective_id: "y", label: "a", current: 0, target: 1, steps: [], updated_at: ctx.now }];
    const q: Objective = { ...year, id: "q", level: "quarterly", period: "2026-Q1", parent_id: "y" };
    expect(objectiveCascade("y", [year, q], krs)).toEqual({ keyResultIds: ["k1"], orphanIds: ["q"] });
  });

  describe("Measure What Matters scoring", () => {
    const kr = (current: number, target: number, objective_id = "y"): KeyResult => ({ id: `k${current}-${target}`, objective_id, label: "x", current, target, steps: [], updated_at: ctx.now });

    it("scores a key result 0.0–1.0 in tenths, capped", () => {
      expect(keyResultScore(kr(0, 10))).toBe(0);
      expect(keyResultScore(kr(7, 10))).toBe(0.7);
      expect(keyResultScore(kr(6.9, 10))).toBe(0.6);
      expect(keyResultScore(kr(15, 10))).toBe(1);
      expect(keyResultScore(kr(-3, 10))).toBe(0);
      expect(keyResultScore(kr(3, 0))).toBe(0);
      expect(keyResultScore(kr(1, 3))).toBe(0.3);
    });

    it("averages key result scores into the objective score", () => {
      expect(objectiveScore(year, [])).toBeNull();
      expect(objectiveScore(year, [kr(10, 10), kr(4, 10), kr(1, 10), kr(5, 5, "other")])).toBe(0.5);
    });

    it("bands scores green 0.7–1.0, yellow 0.4–0.6, red 0.0–0.3", () => {
      expect([1, 0.7, 0.6, 0.4, 0.3, 0].map(scoreBand)).toEqual(["green", "green", "yellow", "yellow", "red", "red"]);
    });

    it("expects 1.0 for committed and 0.7 for aspirational", () => {
      expect(meetsExpectation("committed", 0.9)).toBe(false);
      expect(meetsExpectation("committed", 1)).toBe(true);
      expect(meetsExpectation("aspirational", 0.7)).toBe(true);
    });

    it("nudges toward 3–5 objectives and key results", () => {
      expect(countHint(0, "key results")).toBeNull();
      expect(countHint(2, "key results")).toMatch(/Add 1 more/);
      expect(countHint(4, "key results")).toBeNull();
      expect(countHint(6, "objectives")).toMatch(/at most 5/);
      expect(countHint(1, "objectives")).toBeNull();
    });
  });

  it("validates and edits an objective's kind", () => {
    expect(newObjective({ level: "annual", period: "2026", title: "x", kind: "aspirational" }, [], ctx)).toMatchObject({ ok: true, value: { kind: "aspirational" } });
    expect(newObjective({ level: "annual", period: "2026", title: "x", kind: "nope" as never }, [], ctx).ok).toBe(false);
    expect(editObjective(year, { kind: "aspirational" }, [year], ctx)).toMatchObject({ ok: true, value: { kind: "aspirational" } });
  });
});
