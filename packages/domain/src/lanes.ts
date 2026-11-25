/**
 * Ranked lanes. A week's slotted rows live in four lanes, each an ordered list:
 *
 *   a_pro      A1–A2  (business items)
 *   a_personal A3–A4  (personal items)
 *   b_conn     B1–B5  (the 5 connections)
 *   b_focus    B6–B14 (the 3 × 3 focus grid, row-major: B6 B7 B8 / B9 B10 B11 / B12 B13 B14)
 *
 * A row is stored as (`lane`, `rank`): `rank` is its position in the lane (1 = first).
 * The slot label (`code`: "A1", "B9", …) is DERIVED from them: `slotAt(lane, rank)`.
 * It is never an independent value, so moving an item above another renumbers the
 * labels by construction: the item that moves up takes the lower label and the
 * others move down.
 */
import type { OrgKind } from "./orgs";
import { LANE_IDS, type Item, type Lane, type Slot } from "./types";

export const LANES = LANE_IDS;
export type { Lane };

export const LANE_SLOTS: Record<Lane, readonly Slot[]> = {
  a_pro: ["A1", "A2"],
  a_personal: ["A3", "A4"],
  b_conn: ["B1", "B2", "B3", "B4", "B5"],
  b_focus: ["B6", "B7", "B8", "B9", "B10", "B11", "B12", "B13", "B14"],
};

/** The A lanes make column A, the B lanes column B. */
export const COLUMN_LANES: Record<"A" | "B", readonly Lane[]> = {
  A: ["a_pro", "a_personal"],
  B: ["b_conn", "b_focus"],
};

export const laneCapacity = (lane: Lane): number => LANE_SLOTS[lane].length;

export const laneColumn = (lane: Lane): "A" | "B" => (lane.startsWith("a_") ? "A" : "B");

/** The lane and 1-based position a slot label stands for. */
export function laneOfSlot(slot: Slot): { lane: Lane; position: number } {
  for (const lane of LANES) {
    const i = LANE_SLOTS[lane].indexOf(slot);
    if (i >= 0) return { lane, position: i + 1 };
  }
  throw new RangeError(`Unknown slot: ${slot}`);
}

/** The slot label at a 1-based position of a lane, or null past the lane's capacity. */
export function slotAt(lane: Lane, position: number): Slot | null {
  return LANE_SLOTS[lane][position - 1] ?? null;
}

/** Which A lane an org's items go in: business → A1–A2, personal → A3–A4. */
export const aLaneFor = (kind: OrgKind): Lane => (kind === "business" ? "a_pro" : "a_personal");

/** The slot a row's (lane, rank) derives to, or null for C (or a rank outside the lane). */
export function deriveCode(item: Pick<Item, "lane" | "rank">): Slot | null {
  if (item.lane === null || item.rank === null) return null;
  return slotAt(item.lane, item.rank);
}

/**
 * The placement fields for a slot (or for C when `slot` is null): `lane`, `rank` (the
 * lane position) and the derived `code`. A row leaving its lane for C gets `rank: null`
 * (C order is set separately).
 */
export function placement(slot: Slot | null): Pick<Item, "code" | "lane" | "rank"> {
  if (slot === null) return { code: null, lane: null, rank: null };
  const { lane, position } = laneOfSlot(slot);
  return { code: slot, lane, rank: position };
}
