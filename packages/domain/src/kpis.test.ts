import { describe, expect, it } from "vitest";
import { editKpi, kpiBand, kpiRatio, newKpi } from "./kpis";

const ctx = { now: "2027-01-01T12:00:00.000Z", newId: () => "k1" };

describe("kpis", () => {
  it("creates with defaults and trims the label", () => {
    const r = newKpi({ org: "arena", label: "  Active founders " }, ctx);
    expect(r).toEqual({ ok: true, value: { id: "k1", org: "arena", label: "Active founders", unit: "number", better: "higher", current: null, target: null, updated_at: ctx.now } });
  });

  it("rejects a blank label, an unknown org and a target of 0", () => {
    expect(newKpi({ org: "truda", label: " " }, ctx).ok).toBe(false);
    expect(newKpi({ org: "nope" as never, label: "x" }, ctx).ok).toBe(false);
    expect(newKpi({ org: "truda", label: "x", target: 0 }, ctx).ok).toBe(false);
  });

  it("edits a reading and can clear it", () => {
    const k = newKpi({ org: "truda", label: "MRR", target: 100 }, ctx);
    if (!k.ok) throw new Error();
    const e = editKpi(k.value, { current: 90 }, ctx);
    expect(e.ok && e.value.current).toBe(90);
    const c = e.ok && editKpi(e.value, { current: null }, ctx);
    expect(c && c.ok && c.value.current).toBeNull();
  });

  it("bands against the target, inverted when lower is better, and is null without both numbers", () => {
    expect(kpiBand({ current: 90, target: 100, better: "higher" })).toBe("green");
    expect(kpiBand({ current: 70, target: 100, better: "higher" })).toBe("yellow");
    expect(kpiBand({ current: 69, target: 100, better: "higher" })).toBe("red");
    expect(kpiBand({ current: 120, target: 70, better: "lower" })).toBe("red");
    expect(kpiRatio({ current: 0, target: 70, better: "lower" })).toBe(1);
    expect(kpiBand({ current: null, target: 100, better: "higher" })).toBeNull();
    expect(kpiBand({ current: 5, target: null, better: "higher" })).toBeNull();
  });
});
