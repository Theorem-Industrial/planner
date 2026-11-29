import { describe, expect, it } from "vitest";
import { checkPeriod, editKeyResult, editObjective, newKeyResult, newObjective, objectiveCascade } from "./okrs";
import type { KeyResult, Objective } from "./types";

const ctx = { now: "2026-11-12T15:00:00.000Z", newId: (() => { let n = 0; return () => `o${++n}`; })() };
const year: Objective = { id: "y", level: "annual", parent_id: null, period: "2026", title: "Raise", updated_at: ctx.now };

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
    const krs: KeyResult[] = [{ id: "k1", objective_id: "y", label: "a", current: 0, target: 1, updated_at: ctx.now }];
    const q: Objective = { ...year, id: "q", level: "quarterly", period: "2026-Q1", parent_id: "y" };
    expect(objectiveCascade("y", [year, q], krs)).toEqual({ keyResultIds: ["k1"], orphanIds: ["q"] });
  });
});
