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

/** Add an item to the open week: title, optional sub line, category, due date, and a slot or C. */
export function AddItemForm({
  categories = [],
  onAdd,
}: {
  /** The subcategory list; only active ones can be chosen. */
  categories?: CategoryDef[];
  /** Resolves with an error message, or null when the item was added. */
  onAdd: (item: NewWeekItem) => Promise<string | null>;
}) {
  const [title, setTitle] = useState("");
  const [sub, setSub] = useState("");
  const [org, setOrg] = useState<OrgId>("truda");
  const [due, setDue] = useState("");
  const [lane, setLane] = useState<NewItemLane | "">("");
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
      const message = await onAdd({ title, sub, org, due_date: due || null, category: category || null, lane: lane || null, slot: null });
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

  return (
    <form onSubmit={submit} aria-label="Add item" className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
      <h3 className="text-sm font-semibold text-ink-muted">Add an item</h3>
      <div className="grid gap-3 md:grid-cols-2">
        <label className={LABEL}>
          Title
          <input className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing" />
        </label>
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
        <label className={LABEL}>
          Where
          <select className={FIELD} value={lane} onChange={(e) => setLane(e.target.value as NewItemLane | "")}>
            <option value="">C: no position</option>
            <option value="a">A: next free (business A1–A2, personal A3–A4)</option>
            <option value="b_conn">B: next free connection (B1–B5)</option>
            <option value="b_focus">B: next free focus grid cell (B6 B7 B8 / B9 …)</option>
          </select>
        </label>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          Add item
        </Button>
      </div>
    </form>
  );
}
