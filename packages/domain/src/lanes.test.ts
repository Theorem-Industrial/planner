import { describe, expect, it } from "vitest";
import { aLaneFor, COLUMN_LANES, deriveCode, laneCapacity, laneColumn, laneOfSlot, LANE_SLOTS, LANES, placement, slotAt } from "./lanes";
import { SLOTS } from "./types";

describe("lanes", () => {
  it("cover every slot exactly once, in order", () => {
    expect(LANES.flatMap((l) => LANE_SLOTS[l])).toEqual(SLOTS);
    expect(LANES.map(laneCapacity)).toEqual([2, 2, 5, 9]);
    expect(COLUMN_LANES.A.map(laneCapacity).reduce((a, b) => a + b)).toBe(4);
    expect(COLUMN_LANES.B.map(laneCapacity).reduce((a, b) => a + b)).toBe(14);
    expect(LANES.map(laneColumn)).toEqual(["A", "A", "B", "B"]);
  });

  it("maps a slot to its lane and position, and back", () => {
    expect(laneOfSlot("A1")).toEqual({ lane: "a_pro", position: 1 });
    expect(laneOfSlot("A4")).toEqual({ lane: "a_personal", position: 2 });
    expect(laneOfSlot("B1")).toEqual({ lane: "b_conn", position: 1 });
    expect(laneOfSlot("B6")).toEqual({ lane: "b_focus", position: 1 });
    expect(laneOfSlot("B14")).toEqual({ lane: "b_focus", position: 9 });
    for (const s of SLOTS) {
      const { lane, position } = laneOfSlot(s);
      expect(slotAt(lane, position)).toBe(s);
    }
    expect(slotAt("a_pro", 3)).toBeNull();
    expect(slotAt("b_focus", 0)).toBeNull();
  });

  it("derives the label from lane and rank: it is never independent of them", () => {
    expect(deriveCode({ lane: "b_focus", rank: 4 })).toBe("B9");
    expect(deriveCode({ lane: "b_focus", rank: 3 })).toBe("B8");
    expect(deriveCode({ lane: "a_personal", rank: 1 })).toBe("A3");
    expect(deriveCode({ lane: null, rank: 5 })).toBeNull();
    expect(deriveCode({ lane: "b_conn", rank: null })).toBeNull();
    expect(deriveCode({ lane: "b_conn", rank: 6 })).toBeNull();
  });

  it("placement gives lane, rank and the derived code together", () => {
    expect(placement("B9")).toEqual({ code: "B9", lane: "b_focus", rank: 4 });
    expect(placement("A2")).toEqual({ code: "A2", lane: "a_pro", rank: 2 });
    expect(placement(null)).toEqual({ code: null, lane: null, rank: null });
    for (const s of SLOTS) expect(deriveCode(placement(s))).toBe(s);
  });

  it("sends business items to A1–A2 and personal items to A3–A4", () => {
    expect(aLaneFor("business")).toBe("a_pro");
    expect(aLaneFor("personal")).toBe("a_personal");
  });
});
