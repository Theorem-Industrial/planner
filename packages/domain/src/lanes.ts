/**
 * Ranked lanes. A week's slotted rows live in six lanes, each an ordered list:
 *
 *   a_pro      A1–A2  (business items)
 *   a_personal A3–A4  (personal items)
 *   b_conn     B1–B5  (the 5 connections)
 *   b_focus1   B6 B9 B12   (focus area 1, top to bottom)
 *   b_focus2   B7 B10 B13  (focus area 2)
 *   b_focus3   B8 B11 B14  (focus area 3)
 * Each focus area is its own list: a move inside one never reshuffles another.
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
  b_focus1: ["B6", "B9", "B12"],
  b_focus2: ["B7", "B10", "B13"],
  b_focus3: ["B8", "B11", "B14"],
};

/** The A lanes make column A, the B lanes column B. */
export const COLUMN_LANES: Record<"A" | "B", readonly Lane[]> = {
  A: ["a_pro", "a_personal"],
  B: ["b_conn", "b_focus1", "b_focus2", "b_focus3"],
};

export const FOCUS_LANES = ["b_focus1", "b_focus2", "b_focus3"] as const satisfies readonly Lane[];
export const isFocusLane = (lane: Lane): boolean => (FOCUS_LANES as readonly Lane[]).includes(lane);

/**
 * The focus area that should take a new card: the one with the fewest cards (ties: lowest number),
 * so adding fills across the areas first (B6, B7, B8, then B9 …). Null when all three are full.
 */
export function nextFocusLane(items: readonly Pick<Item, "lane" | "code" | "id">[], exceptId?: string): Lane | null {
  const counts = FOCUS_LANES.map((lane) => ({
    lane,
    n: items.filter((i) => i.lane === lane && i.code !== null && i.id !== exceptId).length,
  }));
  const open = counts.filter((c) => c.n < laneCapacity(c.lane));
  if (open.length === 0) return null;
  return open.reduce((best, c) => (c.n < best.n ? c : best)).lane;
}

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
