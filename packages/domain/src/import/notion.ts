/**
 * P7: map a Notion CSV export of the to-do list to backlog items (no week, priority C).
 * ASSUMPTION (flagged in docs/HANDOFF.md): the list arrives as Notion's "Export as CSV". Column
 * names are matched loosely (case-insensitive) because no real export has been seen yet.
 */
import { isIsoDate } from "../dates";
import { isOrgId } from "../orgs";
import { hash53, importId } from "./ids";
import { emptyPlan, type ImportPlan } from "./plan";

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes, optional BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

const HEADERS = {
  title: ["name", "title", "task", "task name", "to-do", "todo", "to do"],
  status: ["status", "done", "completed", "checkbox", "state"],
  due: ["due", "due date", "date", "deadline", "target date"],
  org: ["org", "organization", "organisation", "company", "category", "project", "area"],
  notes: ["notes", "note", "description", "details", "comments"],
  id: ["id", "page id", "notion id", "url", "link"],
  created: ["created", "created time", "created at"],
} as const;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number): string => String(n).padStart(2, "0");

/** Notion exports dates as "November 12, 2026" or "2026-11-12" (a range keeps only its start). */
export function parseNotionDate(raw: string): string | null {
  const s = raw.trim().split(/\s+→\s+/)[0]!.trim();
  if (!s) return null;
  if (isIsoDate(s)) return s;
  const iso = /^(\d{4}-\d{2}-\d{2})[T ]/.exec(s);
  if (iso && isIsoDate(iso[1]!)) return iso[1]!;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (us) {
    const d = `${us[3]}-${pad(Number(us[1]))}-${pad(Number(us[2]))}`;
    return isIsoDate(d) ? d : null;
  }
  const long = /^([A-Za-z]+)\.? (\d{1,2}),? (\d{4})/.exec(s);
  if (long) {
    const mi = MONTHS.indexOf(long[1]!.slice(0, 3).toLowerCase());
    if (mi >= 0) {
      const d = `${long[3]}-${pad(mi + 1)}-${pad(Number(long[2]))}`;
      return isIsoDate(d) ? d : null;
    }
  }
  return null;
}

const DONE = /^(done|complete|completed|yes|true|checked|x|✓)$/i;
const DROPPED = /^(dropped|cancel+ed|archived|won'?t do|abandoned)$/i;

function mapOrg(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  if (isOrgId(v)) return v;
  if (v === "ti") return "theorem";
  if (v === "me" || v === "home" || v === "family") return "personal";
  return null;
}

export function mapNotionCsv(csv: string, now: string): ImportPlan {
  const plan = emptyPlan();
  const rows = parseCsv(csv);
  if (rows.length === 0) {
    plan.warnings.push("The Notion CSV is empty.");
    return plan;
  }
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const col = (names: readonly string[]): number => header.findIndex((h) => names.includes(h));
  const idx = Object.fromEntries(Object.entries(HEADERS).map(([k, v]) => [k, col(v)])) as Record<keyof typeof HEADERS, number>;
  if (idx.title < 0) {
    plan.warnings.push(`No title column found (looked for: ${HEADERS.title.join(", ")}). Headers seen: ${rows[0]!.join(" | ")}. Nothing imported.`);
    return plan;
  }
  const get = (r: string[], i: number): string => (i >= 0 ? (r[i] ?? "").trim() : "");

  const seen = new Set<string>();
  let unknownOrg = 0;
  let badDate = 0;
  for (const r of rows.slice(1)) {
    const title = get(r, idx.title);
    if (!title) continue;
    const orgRaw = get(r, idx.org);
    let org = mapOrg(orgRaw);
    if (org === null) {
      org = "personal";
      if (orgRaw) unknownOrg++;
    }
    const dueRaw = get(r, idx.due);
    const due = parseNotionDate(dueRaw);
    if (dueRaw && !due) badDate++;
    const statusRaw = get(r, idx.status);
    const status = DROPPED.test(statusRaw) ? "dropped" : DONE.test(statusRaw) ? "done" : "open";
    const sourceId = get(r, idx.id);
    const key = sourceId ? `notion:${sourceId}` : `notion:${hash53(`${title}|${org}|${due ?? ""}`)}`;
    const id = importId("item", key);
    if (seen.has(id)) {
      plan.warnings.push(`Duplicate row in the CSV ("${title}"); kept the first.`);
      continue;
    }
    seen.add(id);
    const created = parseNotionDate(get(r, idx.created));
    const createdAt = created ? `${created}T00:00:00.000Z` : now;
    plan.items.push({
      id,
      week_start: null,
      lane: null,
      rank: null,
      title,
      sub: "",
      notes: get(r, idx.notes),
      org,
      priority: "C",
      due_date: due,
      status,
      move_count: 0,
      created_at: createdAt,
      updated_at: createdAt,
      completed_at: status === "done" ? createdAt : null,
      carried_from: null,
      carried_weeks: 0,
      category: null,
    });
  }
  if (unknownOrg > 0) plan.warnings.push(`${unknownOrg} Notion row(s) had an org/category that is not truda, theorem, arena or personal; imported as personal.`);
  if (badDate > 0) plan.warnings.push(`${badDate} Notion row(s) had a due date I could not read; imported with no due date.`);
  return plan;
}
