import { describe, expect, it } from "vitest";
import { aLaneFor, nextFocusLane, COLUMN_LANES, deriveCode, laneCapacity, laneColumn, laneOfSlot, LANE_SLOTS, LANES, placement, slotAt } from "./lanes";
import { SLOTS } from "./types";

describe("lanes", () => {
  it("cover every slot exactly once, in order", () => {
    expect([...LANES.flatMap((l) => LANE_SLOTS[l])].sort()).toEqual([...SLOTS].sort());
    expect(new Set(LANES.flatMap((l) => LANE_SLOTS[l])).size).toBe(SLOTS.length);
    expect(LANES.map(laneCapacity)).toEqual([2, 2, 5, 3, 3, 3]);
    expect(COLUMN_LANES.A.map(laneCapacity).reduce((a, b) => a + b)).toBe(4);
    expect(COLUMN_LANES.B.map(laneCapacity).reduce((a, b) => a + b)).toBe(14);
    expect(LANES.map(laneColumn)).toEqual(["A", "A", "B", "B", "B", "B"]);
  });

  it("maps a slot to its lane and position, and back", () => {
    expect(laneOfSlot("A1")).toEqual({ lane: "a_pro", position: 1 });
    expect(laneOfSlot("A4")).toEqual({ lane: "a_personal", position: 2 });
    expect(laneOfSlot("B1")).toEqual({ lane: "b_conn", position: 1 });
    expect(laneOfSlot("B6")).toEqual({ lane: "b_focus1", position: 1 });
    expect(laneOfSlot("B9")).toEqual({ lane: "b_focus1", position: 2 });
    expect(laneOfSlot("B7")).toEqual({ lane: "b_focus2", position: 1 });
    expect(laneOfSlot("B14")).toEqual({ lane: "b_focus3", position: 3 });
    for (const s of SLOTS) {
      const { lane, position } = laneOfSlot(s);
      expect(slotAt(lane, position)).toBe(s);
    }
    expect(slotAt("a_pro", 3)).toBeNull();
    expect(slotAt("b_focus1", 0)).toBeNull();
    expect(slotAt("b_focus1", 4)).toBeNull();
  });

  it("derives the label from lane and rank: it is never independent of them", () => {
    expect(deriveCode({ lane: "b_focus1", rank: 2 })).toBe("B9");
    expect(deriveCode({ lane: "b_focus3", rank: 1 })).toBe("B8");
    expect(deriveCode({ lane: "a_personal", rank: 1 })).toBe("A3");
    expect(deriveCode({ lane: null, rank: 5 })).toBeNull();
    expect(deriveCode({ lane: "b_conn", rank: null })).toBeNull();
    expect(deriveCode({ lane: "b_conn", rank: 6 })).toBeNull();
  });

  it("placement gives lane, rank and the derived code together", () => {
    expect(placement("B9")).toEqual({ code: "B9", lane: "b_focus1", rank: 2 });
    expect(placement("A2")).toEqual({ code: "A2", lane: "a_pro", rank: 2 });
    expect(placement(null)).toEqual({ code: null, lane: null, rank: null });
    for (const s of SLOTS) expect(deriveCode(placement(s))).toBe(s);
  });

  it("sends business items to A1–A2 and personal items to A3–A4", () => {
    expect(aLaneFor("business")).toBe("a_pro");
    expect(aLaneFor("personal")).toBe("a_personal");
  });

  it("each focus area is its own lane, and new cards go to the emptiest area first", () => {
    const row = (id: string, lane: string, code: string | null) => ({ id, lane: lane as never, code: code as never });
    expect(nextFocusLane([])).toBe("b_focus1");
    expect(nextFocusLane([row("a", "b_focus1", "B6")])).toBe("b_focus2");
    expect(nextFocusLane([row("a", "b_focus1", "B6"), row("b", "b_focus2", "B7"), row("c", "b_focus3", "B8")])).toBe("b_focus1");
    const full = ["B6", "B9", "B12", "B7", "B10", "B13", "B8", "B11", "B14"].map((c, i) => row(`x${i}`, laneOfSlot(c as never).lane, c));
    expect(nextFocusLane(full)).toBeNull();
    expect(nextFocusLane(full, "x0")).toBe("b_focus1");
  });
});
