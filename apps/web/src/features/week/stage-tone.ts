import { STAGE_TONE, boardColumnOf, type StageTone } from "@planner/domain/stages";
import type { Item } from "@planner/domain/types";

/**
 * Card background and border by status (Nick, 2026-11-29): To do white/light grey, Scheduled purple,
 * Delegated light blue, In Progress yellow, Behind orange, Blocked red, Done green.
 * Written out in full so Tailwind sees every class.
 */
const TONE_CLASS: Record<StageTone, string> = {
  gray: "bg-surface border-line",
  purple: "bg-tone-purple/15 border-tone-purple/45",
  lightblue: "bg-tone-lightblue/15 border-tone-lightblue/45",
  yellow: "bg-tone-yellow/20 border-tone-yellow/60",
  orange: "bg-tone-orange/15 border-tone-orange/50",
  red: "bg-tone-red/15 border-tone-red/45",
  green: "bg-tone-green/15 border-tone-green/45",
};

export function toneClass(item: Pick<Item, "status" | "stage">): string {
  const column = boardColumnOf(item) ?? "todo";
  return TONE_CLASS[STAGE_TONE[column]];
}
