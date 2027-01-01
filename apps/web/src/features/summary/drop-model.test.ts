import type { KeyResult, Kpi, Objective } from "@planner/domain/types";
import { planDrop, type Lists } from "./drop-model";

const at = "2027-01-01T00:00:00.000Z";
const obj = (id: string, org: Objective["org"], period = "2027"): Objective => ({ id, org, level: "annual", kind: "committed", parent_id: null, period, title: id, updated_at: at });
const kr = (id: string, objective_id: string): KeyResult => ({ id, objective_id, label: id, current: 0, target: 1, steps: [], updated_at: at });
const kpi = (id: string, org: Kpi["org"]): Kpi => ({ id, org, label: id, unit: "number", better: "higher", current: null, target: null, updated_at: at });
const lists: Lists = {
  objectives: [obj("a", "truda"), obj("b", "truda"), obj("c", "arena"), obj("old", "truda", "2026")],
  keyResults: [kr("1", "a"), kr("2", "a"), kr("3", "b")],
  kpis: [kpi("x", "truda"), kpi("y", "arena")],
  layout: { order: ["truda", "arena", "personal", "theorem"], minimized: ["theorem"] },
};

describe("planDrop", () => {
  it("lands after a row below and before a row above in the same list", () => {
    expect(planDrop(lists, "kr:1", "kr:2")).toMatchObject({ move: { objective_id: "a", anchor: { id: "2", side: "after" } } });
    expect(planDrop(lists, "kr:2", "kr:1")).toMatchObject({ move: { anchor: { id: "1", side: "before" } } });
    expect(planDrop(lists, "kr:1", "kr:3")).toMatchObject({ move: { objective_id: "b", anchor: { id: "3", side: "before" } } });
  });
  it("adds to the end of another objective or column, and ignores its own", () => {
    expect(planDrop(lists, "kr:1", "obj:b")).toMatchObject({ move: { objective_id: "b", anchor: null } });
    expect(planDrop(lists, "obj:a", "col:personal")).toMatchObject({ move: { org: "personal", anchor: null } });
    expect(planDrop(lists, "kpi:x", "col:arena")).toMatchObject({ move: { org: "arena", anchor: null } });
    for (const [from, to] of [["kr:1", "obj:a"], ["obj:a", "col:truda"], ["kpi:x", "col:truda"], ["kr:1", "col:truda"], ["obj:a", "obj:a"]] as const)
      expect(planDrop(lists, from, to)).toBeNull();
  });
  it("moves a whole column beside another", () => {
    expect(planDrop(lists, "org:truda", "col:personal")).toMatchObject({ move: { kind: "org", id: "truda", anchor: { id: "personal", side: "after" } } });
    expect(planDrop(lists, "org:personal", "col:truda")).toMatchObject({ move: { anchor: { id: "truda", side: "before" } } });
    expect(planDrop(lists, "org:truda", "col:truda")).toBeNull();
    expect(planDrop(lists, "org:truda", "obj:a")).toBeNull();
  });
  it("explains what it blocks and ignores targets of another kind", () => {
    expect(planDrop(lists, "kr:1", "col:arena")).toMatchObject({ ok: false });
    expect(planDrop(lists, "obj:a", "obj:old")).toMatchObject({ ok: false });
    expect(planDrop(lists, "kpi:x", "obj:a")).toBeNull();
    expect(planDrop(lists, "kpi:x", null)).toBeNull();
  });
});
