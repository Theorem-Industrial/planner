/**
 * The Weekly Focus status board (P4c): To do | Scheduled | Delegated | In Progress |
 * Behind | Blocked | Done. An open item's column is its `stage`; a done item is in Done;
 * a dropped item is off the board (it stays in All Tasks).
 *
 * Priority is NOT a column: each card shows its slot label (A1…B14, or C), derived
 * from lane and rank as before, so the weekly signal (done A / total A) is unchanged.
 */
import type { Item, ItemStage } from "./types";
import { ITEM_STAGES } from "./types";

export const BOARD_COLUMNS = [...ITEM_STAGES, "done"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

export const STAGE_LABEL: Record<BoardColumn, string> = {
  todo: "To do",
  scheduled: "Scheduled",
  delegated: "Delegated",
  in_progress: "In Progress",
  behind: "Behind",
  blocked: "Blocked",
  done: "Done",
};

/** Card colour per status (Apple system colours; tokens in globals.css, dark-mode aware). */
export type StageTone = "gray" | "purple" | "lightblue" | "yellow" | "orange" | "red" | "green";
export const STAGE_TONE: Record<BoardColumn, StageTone> = {
  todo: "gray",
  scheduled: "purple",
  delegated: "lightblue",
  in_progress: "yellow",
  behind: "orange",
  blocked: "red",
  done: "green",
};

/** The status-board column an item sits in, or null for a dropped item. */
export function boardColumnOf(item: Pick<Item, "status" | "stage">): BoardColumn | null {
  if (item.status === "dropped") return null;
  if (item.status === "done") return "done";
  return item.stage;
}

export const isStage = (column: BoardColumn): column is ItemStage => column !== "done";

/**
 * Priority order on the board, used inside every status column: A1…A4, then B1…B14,
 * then C rows by their manual rank (unranked last, in the given order).
 */
export function priorityOrder<T extends Pick<Item, "code" | "rank">>(rows: readonly T[]): T[] {
  const key = (r: T): number => {
    if (r.code === null) return 1000 + (r.rank ?? 500);
    const n = Number(r.code.slice(1));
    return r.code.startsWith("A") ? n : 100 + n;
  };
  return rows
    .map((r, i) => ({ r, i, k: key(r) }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((x) => x.r);
}
