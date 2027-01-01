import { moveKeyResult, moveKpi, moveObjective } from "./okr-order";
import type { KeyResult, Kpi, Objective } from "./types";

const ctx = { now: "2027-01-02T00:00:00.000Z" };
const at = "2027-01-01T00:00:00.000Z";
const obj = (id: string, org: Objective["org"] = "truda", period = "2027"): Objective => ({ id, org, level: "annual", kind: "committed", parent_id: null, period, title: id, updated_at: at });
const kr = (id: string, objective_id = "a"): KeyResult => ({ id, objective_id, label: id, current: 1, target: 2, steps: [], updated_at: at });
const kpi = (id: string, org: Kpi["org"] = "truda"): Kpi => ({ id, org, label: id, unit: "number", better: "higher", current: null, target: null, updated_at: at });
const ids = (r: { ok: boolean; value?: { id: string }[] }) => (r.ok ? r.value!.map((x) => x.id).join("") : "error");

describe("moveObjective", () => {
  const list = [obj("a"), obj("b"), obj("c", "arena"), obj("d", "truda", "2027-Q1")];
  it("reorders before and after a neighbour, and to the end", () => {
    expect(ids(moveObjective(list, "b", { org: "truda", anchor: { id: "a", side: "before" } }, ctx))).toBe("bacd");
    expect(ids(moveObjective(list, "a", { org: "truda", anchor: { id: "b", side: "after" } }, ctx))).toBe("bacd");
    expect(ids(moveObjective(list, "a", { org: "truda", anchor: null }, ctx))).toBe("bcda");
  });
  it("moves to another org and touches only what changed", () => {
    const r = moveObjective(list, "a", { org: "arena", anchor: { id: "c", side: "before" } }, ctx);
    expect(ids(r)).toBe("bacd");
    expect(r.ok && r.value.find((o) => o.id === "a")).toMatchObject({ org: "arena", updated_at: ctx.now });
    expect(r.ok && r.value.find((o) => o.id === "b")!.updated_at).toBe(at);
  });
  it("refuses another period, another org's row, an unknown org and missing ids", () => {
    expect(moveObjective(list, "a", { org: "truda", anchor: { id: "d", side: "before" } }, ctx).ok).toBe(false);
    expect(moveObjective(list, "a", { org: "truda", anchor: { id: "c", side: "before" } }, ctx).ok).toBe(false);
    expect(moveObjective(list, "a", { org: "nope" as never, anchor: null }, ctx).ok).toBe(false);
    expect(moveObjective(list, "x", { org: "truda", anchor: null }, ctx).ok).toBe(false);
    expect(moveObjective(list, "a", { org: "truda", anchor: { id: "x", side: "before" } }, ctx).ok).toBe(false);
  });
});

describe("moveKeyResult", () => {
  const list = [kr("1"), kr("2"), kr("3", "b")];
  const objectives = [obj("a"), obj("b")];
  it("reorders, and moves to another objective with its progress", () => {
    expect(ids(moveKeyResult(list, objectives, "1", { objective_id: "a", anchor: { id: "2", side: "after" } }, ctx))).toBe("213");
    const r = moveKeyResult(list, objectives, "1", { objective_id: "b", anchor: { id: "3", side: "before" } }, ctx);
    expect(ids(r)).toBe("213");
    expect(r.ok && r.value.find((k) => k.id === "1")).toMatchObject({ objective_id: "b", current: 1, target: 2 });
  });
  it("needs a real objective and an anchor inside it", () => {
    expect(moveKeyResult(list, objectives, "1", { objective_id: "zz", anchor: null }, ctx).ok).toBe(false);
    expect(moveKeyResult(list, objectives, "1", { objective_id: "a", anchor: { id: "3", side: "before" } }, ctx).ok).toBe(false);
  });
});

describe("moveKpi", () => {
  it("reorders and changes org", () => {
    const list = [kpi("1"), kpi("2"), kpi("3", "arena")];
    expect(ids(moveKpi(list, "2", { org: "truda", anchor: { id: "1", side: "before" } }, ctx))).toBe("213");
    const r = moveKpi(list, "1", { org: "arena", anchor: null }, ctx);
    expect(ids(r)).toBe("231");
    expect(r.ok && r.value[2]!.org).toBe("arena");
    expect(moveKpi(list, "1", { org: "truda", anchor: { id: "3", side: "before" } }, ctx).ok).toBe(false);
  });
});
