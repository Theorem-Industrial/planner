import { laneOfSlot } from "@planner/domain/lanes";
import type { Lane, Slot } from "@planner/domain/types";

/** What Nick sees for each lane. Slot codes (A1, B6 …) are internal rules and never shown. */
export const LANE_NAME: Record<Lane, string> = {
  a_pro: "Professional Top Priorities",
  a_personal: "Personal Top Priorities",
  b_conn: "Connections",
  b_focus1: "Focus Area 1",
  b_focus2: "Focus Area 2",
  b_focus3: "Focus Area 3",
};

/** The user-facing name of the section a slot sits in. */
export const spotName = (slot: Slot) => LANE_NAME[laneOfSlot(slot).lane];
