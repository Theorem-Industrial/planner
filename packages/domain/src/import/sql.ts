/**
 * Render an `ImportPlan` as SQL. Every statement is INSERT OR IGNORE on a deterministic primary key
 * (or the unique week start date), so running the whole script a second time inserts nothing.
 * Values are inlined (single quotes doubled) so the same text can go to `wrangler d1 execute --file`.
 */
import type { ImportPlan } from "./plan";

const q = (v: string | number | null): string => {
  if (v === null) return "NULL";
  if (typeof v === "number") return String(v);
  return `'${v.replace(/'/g, "''")}'`;
};

export type ImportStatement = { table: "weeks" | "items" | "item_events"; sql: string; label: string };

export function planToStatements(plan: ImportPlan, now: string): ImportStatement[] {
  const out: ImportStatement[] = [];
  for (const w of plan.weeks) {
    out.push({
      table: "weeks",
      label: `week ${w.start_date}`,
      sql: `INSERT OR IGNORE INTO weeks (id, start_date, end_date, status, closed_at, focus_areas, updated_at) VALUES (${q(w.id)}, ${q(w.start_date)}, ${q(w.end_date)}, 'open', NULL, ${q(JSON.stringify(w.focus_areas))}, ${q(now)})`,
    });
  }
  for (const i of plan.items) {
    // The week may already exist under another id (it is unique by start date), so resolve it by date.
    const weekId = i.week_start === null ? "NULL" : `(SELECT id FROM weeks WHERE start_date = ${q(i.week_start)})`;
    out.push({
      table: "items",
      label: `${i.week_start ?? "backlog"} ${i.lane ? `${i.lane}#${i.rank}` : "C"} ${i.priority} "${i.title}"${i.status !== "open" ? ` [${i.status}]` : ""}`,
      sql:
        `INSERT OR IGNORE INTO items (id, week_id, lane, title, sub, notes, org, priority, due_date, status, move_count, created_at, updated_at, completed_at, carried_from, carried_weeks, key_result_id, rank, category) VALUES (` +
        [q(i.id), weekId, q(i.lane), q(i.title), q(i.sub), q(i.notes), q(i.org), q(i.priority), q(i.due_date), q(i.status), q(i.move_count), q(i.created_at), q(i.updated_at), q(i.completed_at), q(i.carried_from), q(i.carried_weeks), "NULL", q(i.rank), q(i.category)].join(", ") +
        ")",
    });
  }
  for (const e of plan.events) {
    out.push({
      table: "item_events",
      label: `event ${e.kind} ${e.from_value ?? ""} -> ${e.to_value ?? ""}`,
      sql: `INSERT OR IGNORE INTO item_events (id, item_id, kind, from_value, to_value, at, updated_at) VALUES (${q(e.id)}, ${q(e.item_id)}, ${q(e.kind)}, ${q(e.from_value)}, ${q(e.to_value)}, ${q(e.at)}, ${q(e.at)})`,
    });
  }
  return out;
}

/** The statements as one SQL file. */
export const statementsToSql = (statements: ImportStatement[]): string =>
  statements.map((s) => `${s.sql};`).join("\n") + "\n";
