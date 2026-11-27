/**
 * P7: map the OLD JSON file store (`.data/planner.json`, schema version 1: Monday weeks,
 * separate connections, B1–B9 focus areas and B10–B14 connections, item-level assignments) to the
 * new model (Sunday weeks, week-scoped item rows with lane and rank, B1–B5 connections, B6–B14
 * focus areas). Pure: it reads the parsed JSON and returns an `ImportPlan`; nothing touches a store.
 *
 * Decisions (also in docs/HANDOFF.md):
 * - A Monday week becomes the Sunday-start week that contains that Monday (Sunday = Monday − 1 day).
 * - One old item/connection with assignments in several weeks becomes one new row PER WEEK, chained
 *   with `carried_from` / `carried_weeks` only where the old assignment was `carried` and the previous
 *   week's row exists. Earlier rows stay open (as after a real carry-over); the last row takes the
 *   item's status, `completed_at` and `move_count`.
 * - Old B1–B9 → B6–B14 (n + 5); old B10–B14 (connections) → B1–B5 (n − 9). A1–A4 are unchanged.
 * - Day plans and board checks are not imported (out of v1). Weeks stay `open`; P6 snapshots them.
 */
import { z } from "zod";
import { addDays, isIsoDate, weekday } from "../dates";
import { placement } from "../lanes";
import { isOrgId } from "../orgs";
import { slotSchema, type Slot } from "../types";
import { importId } from "./ids";
import { emptyPlan, type ImportPlan, type PlanEvent, type PlanItem } from "./plan";

export const LEGACY_FILE_VERSION = 1;

export class LegacyImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegacyImportError";
  }
}

const dateStr = z.string().refine(isIsoDate, "expected YYYY-MM-DD");
const ts = z.string().min(1);
const org = z.string().refine(isOrgId, "unknown org");

const legacyItem = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  notes: z.string().default(""),
  org,
  priority: z.enum(["A", "B", "C"]),
  target_date: dateStr.nullable().default(null),
  status: z.enum(["open", "done", "dropped"]),
  move_count: z.number().int().nonnegative().default(0),
  created_at: ts,
  updated_at: ts,
  completed_at: ts.nullable().default(null),
});

const legacyConnection = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  org,
  note: z.string().default(""),
  done: z.boolean().default(false),
});

const legacyWeek = z.object({
  monday: dateStr,
  focus_areas: z
    .array(z.object({ position: z.union([z.literal(1), z.literal(2), z.literal(3)]), name: z.string().min(1) }))
    .default([]),
});

const legacyAssignment = z.object({
  monday: dateStr,
  slot: slotSchema,
  item_id: z.string().min(1),
  carried: z.boolean().default(false),
});

const legacyEvent = z.object({
  id: z.string().min(1),
  item_id: z.string().min(1),
  kind: z.enum(["created", "target_moved", "target_changed", "priority_changed", "status_changed", "slot_changed"]),
  from: z.string().nullable(),
  to: z.string().nullable(),
  at: ts,
});

const legacyFile = z.object({
  version: z.literal(LEGACY_FILE_VERSION),
  items: z.array(legacyItem),
  connections: z.array(legacyConnection).default([]),
  weeks: z.array(legacyWeek).default([]),
  assignments: z.array(legacyAssignment).default([]),
  events: z.array(legacyEvent).default([]),
  plans: z.array(z.unknown()).default([]),
});

type LegacyItem = z.infer<typeof legacyItem>;
type LegacyConnection = z.infer<typeof legacyConnection>;

const EVENT_KIND: Record<z.infer<typeof legacyEvent>["kind"], string> = {
  created: "created",
  target_moved: "due_moved",
  target_changed: "due_changed",
  priority_changed: "priority_changed",
  status_changed: "status_changed",
  slot_changed: "slot_changed",
};

/** The Sunday-start week that contains this Monday. */
export const sundayForMonday = (monday: string): string => addDays(monday, -1);

/** Old slot → new slot. Old B1–B9 (focus areas) → B6–B14; old B10–B14 (connections) → B1–B5. */
export function mapLegacySlot(slot: string): Slot | null {
  const m = /^([AB])(\d{1,2})$/.exec(slot);
  if (!m) return null;
  const n = Number(m[2]);
  const mapped = m[1] === "A" ? slot : n <= 9 ? `B${n + 5}` : `B${n - 9}`;
  const parsed = slotSchema.safeParse(mapped);
  return parsed.success ? parsed.data : null;
}

/** Old slot labels are always the B10–B14 connection range for connections. */
const isConnectionSlot = (slot: string): boolean => /^B1[0-4]$/.test(slot);

type Entity =
  | { kind: "item"; id: string; item: LegacyItem }
  | { kind: "conn"; id: string; conn: LegacyConnection };

export function mapLegacyFile(json: unknown, now: string): ImportPlan {
  const parsed = legacyFile.safeParse(json);
  if (!parsed.success) {
    const v = (json as { version?: unknown } | null)?.version;
    if (v !== LEGACY_FILE_VERSION) {
      throw new LegacyImportError(
        `schema version ${JSON.stringify(v)} is not the old Monday-week format (version ${LEGACY_FILE_VERSION}). ` +
          "Versions 3 and 4 already use the new model and are not imported by this script.",
      );
    }
    const issue = parsed.error.issues[0];
    throw new LegacyImportError(`invalid data at ${issue?.path.join(".") || "(root)"}: ${issue?.message}`);
  }
  const file = parsed.data;
  const plan = emptyPlan();

  // ----- weeks -----
  const weeksBySunday = new Map<string, { position: 1 | 2 | 3; name: string }[]>();
  const mondays = [...file.weeks.map((w) => w.monday), ...file.assignments.map((a) => a.monday)];
  for (const m of mondays) {
    if (weekday(m) !== 1) throw new LegacyImportError(`${m} is not a Monday`);
  }
  for (const w of file.weeks) weeksBySunday.set(sundayForMonday(w.monday), w.focus_areas);
  for (const a of file.assignments) {
    const s = sundayForMonday(a.monday);
    if (!weeksBySunday.has(s)) {
      weeksBySunday.set(s, []);
      plan.warnings.push(`Week of ${a.monday} had assignments but no week record; created it with no focus-area names.`);
    }
  }
  for (const [sunday, focus] of [...weeksBySunday].sort(([a], [b]) => a.localeCompare(b))) {
    plan.weeks.push({
      id: importId("week", sunday),
      start_date: sunday,
      end_date: addDays(sunday, 6),
      focus_areas: [...focus].sort((a, b) => a.position - b.position),
    });
  }

  // ----- entities and their assignments -----
  const itemById = new Map(file.items.map((i) => [i.id, i]));
  const connById = new Map(file.connections.map((c) => [c.id, c]));
  const entities = new Map<string, Entity>();
  const perEntity = new Map<string, z.infer<typeof legacyAssignment>[]>();

  for (const a of file.assignments) {
    const conn = isConnectionSlot(a.slot);
    const found: Entity | null = conn
      ? connById.has(a.item_id)
        ? { kind: "conn", id: a.item_id, conn: connById.get(a.item_id)! }
        : null
      : itemById.has(a.item_id)
        ? { kind: "item", id: a.item_id, item: itemById.get(a.item_id)! }
        : null;
    if (!found || mapLegacySlot(a.slot) === null) {
      plan.warnings.push(`Skipped assignment ${a.slot} of ${a.item_id} in week ${a.monday}: ${found ? "unmappable slot" : "no such item or connection"}.`);
      continue;
    }
    const key = `${found.kind}:${found.id}`;
    entities.set(key, found);
    const list = perEntity.get(key) ?? [];
    if (list.some((x) => x.monday === a.monday)) {
      plan.warnings.push(`${key} is assigned twice in week ${a.monday}; kept the first.`);
      continue;
    }
    list.push(a);
    perEntity.set(key, list);
  }

  const lastRowOf = new Map<string, string>();
  const taken = new Set<string>(); // week_start|slot, to catch two rows on one slot

  const baseRow = (e: Entity): Pick<PlanItem, "title" | "sub" | "notes" | "org" | "due_date" | "created_at" | "category"> =>
    e.kind === "item"
      ? { title: e.item.title, sub: "", notes: e.item.notes, org: e.item.org, due_date: e.item.target_date, created_at: e.item.created_at, category: null }
      : { title: e.conn.name, sub: e.conn.note, notes: "", org: e.conn.org, due_date: null, created_at: now, category: null };

  for (const [key, list] of perEntity) {
    const e = entities.get(key)!;
    list.sort((a, b) => a.monday.localeCompare(b.monday));
    const base = baseRow(e);
    const finalStatus = e.kind === "item" ? e.item.status : e.conn.done ? "done" : "open";
    const finalCompleted = e.kind === "item" ? e.item.completed_at : e.conn.done ? now : null;
    const finalUpdated = e.kind === "item" ? e.item.updated_at : now;
    const finalMoves = e.kind === "item" ? e.item.move_count : 0;

    let prev: { monday: string; id: string; weeks: number } | null = null;
    list.forEach((a, idx) => {
      const slot = mapLegacySlot(a.slot)!;
      const slotKey = `${a.monday}|${slot}`;
      if (taken.has(slotKey)) {
        plan.warnings.push(`Week of ${a.monday}: ${slot} is held by two rows after mapping (${key}); both imported, ranks may tie.`);
      }
      taken.add(slotKey);
      const last = idx === list.length - 1;
      const id = importId("item", `${key}:${a.monday}`);
      const chained = prev !== null && a.carried && addDays(prev.monday, 7) === a.monday;
      const carriedWeeks = chained ? prev!.weeks + 1 : 0;
      const p = placement(slot);
      plan.items.push({
        id,
        week_start: sundayForMonday(a.monday),
        lane: p.lane,
        rank: p.rank,
        ...base,
        // Earlier rows were carried on unfinished: open, untouched. The last row holds the real status.
        priority: slot.startsWith("A") ? "A" : "B",
        status: last ? finalStatus : "open",
        move_count: last ? finalMoves : 0,
        created_at: idx === 0 ? base.created_at : `${sundayForMonday(a.monday)}T00:00:00.000Z`,
        updated_at: last ? finalUpdated : base.created_at,
        completed_at: last ? finalCompleted : null,
        carried_from: chained ? prev!.id : null,
        carried_weeks: carriedWeeks,
      });
      prev = { monday: a.monday, id, weeks: carriedWeeks };
      if (last) lastRowOf.set(key, id);
    });
  }

  // ----- items and connections that never held a slot: backlog rows -----
  const backlog = (e: Entity): void => {
    const key = `${e.kind}:${e.id}`;
    const base = baseRow(e);
    const id = importId("item", `${key}:backlog`);
    plan.items.push({
      id,
      week_start: null,
      lane: null,
      rank: null,
      ...base,
      priority: e.kind === "item" ? e.item.priority : "C",
      status: e.kind === "item" ? e.item.status : e.conn.done ? "done" : "open",
      move_count: e.kind === "item" ? e.item.move_count : 0,
      updated_at: e.kind === "item" ? e.item.updated_at : now,
      completed_at: e.kind === "item" ? e.item.completed_at : e.conn.done ? now : null,
      carried_from: null,
      carried_weeks: 0,
    });
    if (!lastRowOf.has(key)) lastRowOf.set(key, id);
  };
  for (const i of file.items) {
    const e: Entity = { kind: "item", id: i.id, item: i };
    if (!perEntity.has(`item:${i.id}`)) backlog(e);
    // Displaced to C and still open: the week rows above are all open, so keep its current C state too.
    else if (i.status === "open" && i.priority === "C") backlog(e);
  }
  for (const c of file.connections) {
    if (!perEntity.has(`conn:${c.id}`)) backlog({ kind: "conn", id: c.id, conn: c });
  }

  // ----- events: attach to the item's current (last) row -----
  for (const ev of file.events) {
    const target = lastRowOf.get(`item:${ev.item_id}`);
    if (!target) {
      plan.warnings.push(`Skipped event ${ev.id} (${ev.kind}): no imported row for item ${ev.item_id}.`);
      continue;
    }
    const slotVal = (v: string | null): string | null => (ev.kind === "slot_changed" && v ? (mapLegacySlot(v) ?? v) : v);
    const out: PlanEvent = {
      id: importId("event", ev.id),
      item_id: target,
      kind: EVENT_KIND[ev.kind],
      from_value: slotVal(ev.from),
      to_value: slotVal(ev.to),
      at: ev.at,
    };
    plan.events.push(out);
  }

  if (file.plans.length > 0) plan.warnings.push(`${file.plans.length} day plan(s) not imported (top-3 day plans are out of v1).`);
  return plan;
}
