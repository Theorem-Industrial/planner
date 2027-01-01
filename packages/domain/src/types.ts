/**
 * Store-level records (ARCHITECTURE §5) as zod schemas plus inferred types.
 * Use the schemas to validate anything crossing a boundary (forms, server
 * actions, file store load).
 */
import { z } from "zod";
import { addDays, isIsoDate, weekday } from "./dates";
import { ORG_IDS } from "./orgs";

// ---------- primitives ----------

export const isoDateSchema = z
  .string()
  .refine(isIsoDate, { message: "Expected a calendar date as YYYY-MM-DD" });

export const sundaySchema = isoDateSchema.refine((d) => weekday(d) === 7, {
  message: "Expected a Sunday",
});

/** ISO 8601 timestamp with offset (e.g. `2026-11-12T15:20:00.000Z`). */
export const timestampSchema = z.iso.datetime({ offset: true });

export const idSchema = z.string().min(1);

export const orgIdSchema = z.enum(ORG_IDS);

export const PRIORITIES = ["A", "B", "C"] as const;
export const prioritySchema = z.enum(PRIORITIES);
export type Priority = z.infer<typeof prioritySchema>;

export const ITEM_STATUSES = ["open", "done", "dropped"] as const;
export const itemStatusSchema = z.enum(ITEM_STATUSES);
export type ItemStatus = z.infer<typeof itemStatusSchema>;

/**
 * Where an open item stands on the Weekly Focus status board (P4c). A done item is in the
 * Done column whatever its stage; a dropped one is off the board. Scheduled needs a due
 * date and Delegated needs `delegated_to`.
 */
/** Behind and Blocked added 2026-11-29 (migration 0005). */
export const ITEM_STAGES = ["todo", "scheduled", "delegated", "in_progress", "behind", "blocked"] as const;
export const itemStageSchema = z.enum(ITEM_STAGES);
export type ItemStage = z.infer<typeof itemStageSchema>;

// ---------- slots ----------

export const A_SLOTS = ["A1", "A2", "A3", "A4"] as const;
export const B_SLOTS = [
  "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "B9",
  "B10", "B11", "B12", "B13", "B14",
] as const;
export const SLOTS = [...A_SLOTS, ...B_SLOTS] as const;

export const slotSchema = z.enum(SLOTS);

/** b_focus1–3 replaced the single b_focus lane on 2026-11-29 (migration 0006): each focus area ranks on its own. */
export const LANE_IDS = ["a_pro", "a_personal", "b_conn", "b_focus1", "b_focus2", "b_focus3"] as const;
export const laneSchema = z.enum(LANE_IDS);
export type Lane = z.infer<typeof laneSchema>;
export type Slot = z.infer<typeof slotSchema>;

export const FOCUS_AREA_POSITIONS = [1, 2, 3] as const;
export const focusAreaPositionSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type FocusAreaPosition = z.infer<typeof focusAreaPositionSchema>;

// ---------- Item ----------

export const itemSchema = z.object({
  id: idSchema,
  title: z.string().trim().min(1, "Title is required"),
  /** Optional sub line: for a B1–B5 connection, the ask. */
  sub: z.string(),
  notes: z.string(),
  org: orgIdSchema,
  priority: prioritySchema,
  due_date: isoDateSchema.nullable(),
  status: itemStatusSchema,
  move_count: z.number().int().nonnegative(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
  completed_at: timestampSchema.nullable(),
  /** The week this row belongs to, or null for an item not yet planned into a week. */
  week_id: idSchema.nullable(),
  /**
   * The slot label (A1…B14) the item holds in its week, or null for C. DERIVED from
   * `lane` and `rank` (see lanes.ts), never stored on its own. Priority follows it.
   */
  code: slotSchema.nullable(),
  /** The ranked lane the item sits in (a_pro, a_personal, b_conn, b_focus1–3), or null for C. */
  lane: laneSchema.nullable().default(null),
  /** The item this row was carried over from (the previous week's row), or null. */
  carried_from: idSchema.nullable(),
  /** How many week-ends this item has been carried across: 0 for an original row. */
  carried_weeks: z.number().int().nonnegative(),
  /** The key result this item supports, or null. */
  key_result_id: idSchema.nullable(),
  /**
   * In a lane: the position in it (1 = first), which derives the slot label. In C: the manual
   * order among the week's C rows (1 = top); null until someone orders them.
   */
  rank: z.number().int().positive().nullable().default(null),
  /** Subcategory id (see the settings list of categories), or null. Not the org. */
  category: z.string().min(1).nullable().default(null),
  /** Board stage of an open item (P4c). */
  stage: itemStageSchema.default("todo"),
  /** Who the item is delegated to (required while `stage` is delegated), or null. */
  delegated_to: z.string().trim().min(1).nullable().default(null),
});
export type Item = z.infer<typeof itemSchema>;

// ---------- Week ----------

export const focusAreaSchema = z.object({
  position: focusAreaPositionSchema,
  name: z.string().trim().min(1),
});
export type FocusArea = z.infer<typeof focusAreaSchema>;



export const weekSchema = z
  .object({
    id: idSchema,
    /** The Sunday that starts the week. Weeks are Sunday–Saturday (America/Chicago). */
    start_date: sundaySchema,
    /** The Saturday that ends the week. */
    end_date: isoDateSchema,
    focus_areas: z
      .array(focusAreaSchema)
      .max(3)
      .refine((fas) => new Set(fas.map((f) => f.position)).size === fas.length, {
        message: "Focus area positions must be unique",
      }),
  })
  .refine((w) => w.end_date === addDays(w.start_date, 6), {
    message: "end_date must be the Saturday after start_date",
    path: ["end_date"],
  });
export type Week = z.infer<typeof weekSchema>;

// ---------- SlotAssignment ----------

/**
 * One slot on one week, as a read model derived from items (`week_id` + `code`);
 * it is not stored. `item_id` is an Item id (B1–B5 hold connections as ordinary
 * items: the person is the title, the ask is `sub`). `carried` is true when the
 * item row was carried over from a previous week. Uniqueness per
 * (start_date, slot) and (start_date, item_id) is enforced by the slot rules.
 */
export const slotAssignmentSchema = z.object({
  start_date: sundaySchema,
  slot: slotSchema,
  item_id: idSchema,
  carried: z.boolean(),
});
export type SlotAssignment = z.infer<typeof slotAssignmentSchema>;

// ---------- Objectives and key results (DIRECTIVES §5) ----------

export const OBJECTIVE_LEVELS = ["annual", "quarterly"] as const;
export const objectiveLevelSchema = z.enum(OBJECTIVE_LEVELS);
export type ObjectiveLevel = z.infer<typeof objectiveLevelSchema>;

/** Measure What Matters: committed objectives are expected to score 1.0; aspirational ones succeed at 0.7. */
export const OBJECTIVE_KINDS = ["committed", "aspirational"] as const;
export const objectiveKindSchema = z.enum(OBJECTIVE_KINDS);
export type ObjectiveKind = z.infer<typeof objectiveKindSchema>;

export const objectiveSchema = z.object({
  id: idSchema,
  /** The company or area it belongs to; rows from before 2027 are Truda's. */
  org: orgIdSchema.default("truda"),
  level: objectiveLevelSchema,
  kind: objectiveKindSchema.default("committed"),
  /** A quarterly objective's supporting annual objective, or null. */
  parent_id: idSchema.nullable(),
  /** `2026` for annual, `2026-Q4` for quarterly. */
  period: z.string().min(1),
  title: z.string().trim().min(1),
  updated_at: timestampSchema,
});
export type Objective = z.infer<typeof objectiveSchema>;

/** One line of a key result's checklist. A reminder only: it never changes the score. */
export const keyResultStepSchema = z.object({ text: z.string().trim().min(1).max(160), done: z.boolean().default(false) });
export type KeyResultStep = z.infer<typeof keyResultStepSchema>;

export const keyResultSchema = z.object({
  id: idSchema,
  objective_id: idSchema,
  label: z.string().trim().min(1),
  current: z.number().finite(),
  target: z.number().finite(),
  steps: z.array(keyResultStepSchema).default([]),
  updated_at: timestampSchema,
});
export type KeyResult = z.infer<typeof keyResultSchema>;

// ---------- KPIs ----------

export const KPI_UNITS = ["number", "usd", "percent"] as const;
export const kpiUnitSchema = z.enum(KPI_UNITS);
export type KpiUnit = z.infer<typeof kpiUnitSchema>;

export const KPI_BETTER = ["higher", "lower"] as const;
export const kpiBetterSchema = z.enum(KPI_BETTER);
export type KpiBetter = z.infer<typeof kpiBetterSchema>;

export const kpiSchema = z.object({
  id: idSchema,
  org: orgIdSchema,
  label: z.string().trim().min(1),
  unit: kpiUnitSchema,
  better: kpiBetterSchema,
  /** Null until the first reading. */
  current: z.number().finite().nullable(),
  /** Null when the number is only watched. */
  target: z.number().finite().nullable(),
  updated_at: timestampSchema,
});
export type Kpi = z.infer<typeof kpiSchema>;

// ---------- WeekSnapshot (DIRECTIVES §4) ----------

const tierCountsSchema = z.object({
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});

/** Written once a week has ended; `corrected_at` is set when a closed week is edited. */
export const weekSnapshotSchema = z.object({
  week_id: idSchema,
  /** Weekly signal in percent (0–100), or null when the week had no A items. */
  signal_pct: z.number().min(0).max(100).nullable(),
  counts: z.object({ A: tierCountsSchema, B: tierCountsSchema, C: tierCountsSchema }),
  closed_at: timestampSchema,
  corrected_at: timestampSchema.nullable(),
});
export type WeekSnapshot = z.infer<typeof weekSnapshotSchema>;

// ---------- ItemEvent ----------

export const ITEM_EVENT_KINDS = [
  "created",
  "due_moved",
  "due_changed",
  "priority_changed",
  "status_changed",
  "slot_changed",
  "stage_changed",
] as const;
export const itemEventKindSchema = z.enum(ITEM_EVENT_KINDS);
export type ItemEventKind = z.infer<typeof itemEventKindSchema>;

/** `from` / `to` hold the old/new value as a string (date, priority, status, slot) or null. */
export const itemEventSchema = z.object({
  id: idSchema,
  item_id: idSchema,
  kind: itemEventKindSchema,
  from: z.string().nullable(),
  to: z.string().nullable(),
  at: timestampSchema,
});
export type ItemEvent = z.infer<typeof itemEventSchema>;
