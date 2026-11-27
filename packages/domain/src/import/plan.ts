/** What an import would write. Both sources (legacy file, Notion CSV) produce one of these. */
import type { Lane } from "../types";

export type PlanWeek = {
  id: string;
  start_date: string;
  end_date: string;
  focus_areas: { position: 1 | 2 | 3; name: string }[];
};

export type PlanItem = {
  id: string;
  /** The Sunday of the week the row belongs to, or null for a backlog item. The SQL resolves it to a week id. */
  week_start: string | null;
  lane: Lane | null;
  rank: number | null;
  title: string;
  sub: string;
  notes: string;
  org: string;
  priority: "A" | "B" | "C";
  due_date: string | null;
  status: "open" | "done" | "dropped";
  move_count: number;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  carried_from: string | null;
  carried_weeks: number;
  category: string | null;
};

export type PlanEvent = {
  id: string;
  item_id: string;
  kind: string;
  from_value: string | null;
  to_value: string | null;
  at: string;
};

export type ImportPlan = {
  weeks: PlanWeek[];
  items: PlanItem[];
  events: PlanEvent[];
  /** Things the importer chose, dropped or could not map. Printed in the dry run. */
  warnings: string[];
};

export const emptyPlan = (): ImportPlan => ({ weeks: [], items: [], events: [], warnings: [] });

export function mergePlans(...plans: ImportPlan[]): ImportPlan {
  return {
    weeks: plans.flatMap((p) => p.weeks),
    items: plans.flatMap((p) => p.items),
    events: plans.flatMap((p) => p.events),
    warnings: plans.flatMap((p) => p.warnings),
  };
}
