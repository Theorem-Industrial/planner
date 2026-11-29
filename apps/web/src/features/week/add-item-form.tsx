"use client";

import { useState, type FormEvent } from "react";
import { ORGS, type OrgId } from "@planner/domain/orgs";
import { activeCategories, type CategoryDef } from "@planner/domain/categories";
import { Button } from "@/ui";

/** Where a new item goes: the C list, or the next free position of a lane, in order. */
export type NewItemLane = "a" | "b_conn" | "b_focus";

export type NewWeekItem = {
  title: string;
  sub: string;
  org: OrgId;
  due_date: string | null;
  /** Subcategory id, or null. */
  category: string | null;
  /** null puts the item in the C list. */
  lane: NewItemLane | null;
  /** Always null here: a specific position is chosen by dropping or by the empty position's sheet. */
  slot: null;
};

const FIELD = "min-h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink";
const LABEL = "flex flex-col gap-1 text-sm font-medium text-ink-muted";

/** Where an All Tasks item goes: the backlog (no week) or this week's C list. */
export type NewTaskWhere = "backlog" | "week";

/** Add an item: title, optional sub line, category, due date, and where it goes. */
export function AddItemForm({
  categories = [],
  onAdd,
  onAddTask,
  placeholder = "Add an item to this week",
  defaultOrg = "truda",
}: {
  /** The subcategory list; only active ones can be chosen. */
  categories?: CategoryDef[];
  /** Weekly Focus: resolves with an error message, or null when the item was added. */
  onAdd?: (item: NewWeekItem) => Promise<string | null>;
  /** All Tasks: the "Where" choice is backlog or this week instead of a position. */
  onAddTask?: (item: Omit<NewWeekItem, "lane" | "slot"> & { where: NewTaskWhere }) => Promise<string | null>;
  placeholder?: string;
  /** The category a new item starts with (All Tasks passes the current filter). */
  defaultOrg?: OrgId;
}) {
  const tasks = onAddTask !== undefined;
  const [title, setTitle] = useState("");
  const [sub, setSub] = useState("");
  const [org, setOrg] = useState<OrgId>(defaultOrg);
  const [due, setDue] = useState("");
  const [lane, setLane] = useState<NewItemLane | "">("");
  const [where, setWhere] = useState<NewTaskWhere>("backlog");
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Give the item a title.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const fields = { title, sub, org, due_date: due || null, category: category || null };
      const message = onAddTask
        ? await onAddTask({ ...fields, where })
        : await onAdd!({ ...fields, lane: lane || null, slot: null });
      if (message) {
        setError(message);
        return;
      }
      setTitle("");
      setSub("");
      setDue("");
      setLane("");
      setCategory("");
    } catch {
      setError("Could not add that item.");
    } finally {
      setBusy(false);
    }
  }

  // HIG: the board is the content, so adding is one line; the rest is a disclosure away.
  return (
    <form onSubmit={submit} aria-label="Add item" className="flex flex-col gap-2 rounded-xl bg-surface-raised p-2 ring-1 ring-line">
      <div className="flex items-center gap-2">
        <label className="flex min-w-0 flex-1">
          <span className="sr-only">Title</span>
          <input
            className="min-h-11 w-full rounded-lg bg-transparent px-3 text-[15px] text-ink placeholder:text-ink-muted focus:outline-none"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={placeholder}
          />
        </label>
        <Button type="submit" variant="primary" disabled={busy}>
          {tasks ? "Add task" : "Add item"}
        </Button>
      </div>
      <details className="group px-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 px-2 text-[13px] font-medium text-accent">
          <span aria-hidden="true" className="transition-transform group-open:rotate-90">›</span>
          More options
          <span className="font-normal text-ink-muted">· category, due date, {tasks ? "week" : "position"}</span>
        </summary>
      <div className="grid gap-3 p-2 md:grid-cols-2">
        <label className={LABEL}>
          Sub line (optional)
          <input className={FIELD} value={sub} onChange={(e) => setSub(e.target.value)} placeholder="For a connection: the ask" />
        </label>
        <label className={LABEL}>
          Category
          <select className={FIELD} value={org} onChange={(e) => setOrg(e.target.value as OrgId)}>
            {ORGS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Due date (optional)
          <input type="date" className={FIELD} value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
        <label className={LABEL}>
          Subcategory (optional)
          <select className={FIELD} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">None</option>
            {activeCategories(categories).map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {tasks ? (
          <label className={LABEL}>
            Where
            <select className={FIELD} value={where} onChange={(e) => setWhere(e.target.value as NewTaskWhere)}>
              <option value="backlog">Backlog (no week)</option>
              <option value="week">This week (C)</option>
            </select>
          </label>
        ) : (
        <label className={LABEL}>
          Where
          <select className={FIELD} value={lane} onChange={(e) => setLane(e.target.value as NewItemLane | "")}>
            <option value="">C: no position</option>
            <option value="a">A: next free (business A1–A2, personal A3–A4)</option>
            <option value="b_conn">B: next free connection (B1–B5)</option>
            <option value="b_focus">B: next free focus grid cell (B6 B7 B8 / B9 …)</option>
          </select>
        </label>
        )}
      </div>
      </details>
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
