import { STAGE_LABEL } from "@planner/domain/stages";
import { itemStageSchema, type ItemEvent } from "@planner/domain/types";

const stageName = (v: string | null) => {
  const s = itemStageSchema.safeParse(v);
  return s.success ? STAGE_LABEL[s.data] : (v ?? "none");
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-12" → "Nov 12". Parsed from the string, so no timezone shift. */
export function shortDate(value: string | null): string {
  const m = value ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null;
  if (!m) return value ?? "none";
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}`;
}

/** Groups events by item id, keeping their order. */
export function eventsByItem(events: ItemEvent[]): Record<string, ItemEvent[]> {
  const out: Record<string, ItemEvent[]> = {};
  for (const e of events) (out[e.item_id] ??= []).push(e);
  return out;
}

/** One-line wording for an ItemEvent, e.g. "pushed from Nov 12 → Nov 14". */
export function describeEvent(e: ItemEvent): string {
  switch (e.kind) {
    case "created":
      return "Created";
    case "due_moved":
      return `pushed from ${shortDate(e.from)} → ${shortDate(e.to)}`;
    case "due_changed":
      if (!e.to) return "Due date cleared";
      if (!e.from) return `Due date set to ${shortDate(e.to)}`;
      return `Due date changed ${shortDate(e.from)} → ${shortDate(e.to)}`;
    case "priority_changed":
      return `Priority ${e.from ?? "none"} → ${e.to ?? "none"}`;
    case "status_changed":
      return `Status ${e.from ?? "none"} → ${e.to ?? "none"}`;
    case "slot_changed":
      return `Slot ${e.from ?? "none"} → ${e.to ?? "none"}`;
    case "stage_changed":
      return `Moved ${stageName(e.from)} → ${stageName(e.to)}`;
  }
}
