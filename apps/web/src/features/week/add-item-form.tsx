"use client";

import { useState, type FormEvent } from "react";
import { ORGS, type OrgId } from "@planner/domain/orgs";
import { A_SLOTS, B_SLOTS, type Slot } from "@planner/domain/types";
import { Button } from "@/ui";

export type NewWeekItem = {
  title: string;
  sub: string;
  org: OrgId;
  due_date: string | null;
  /** null puts the item in the C list. */
  slot: Slot | null;
};

const FIELD = "min-h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink";
const LABEL = "flex flex-col gap-1 text-sm font-medium text-ink-muted";

/** Add an item to the open week: title, optional sub line, category, due date, and a slot or C. */
export function AddItemForm({
  onAdd,
}: {
  /** Resolves with an error message, or null when the item was added. */
  onAdd: (item: NewWeekItem) => Promise<string | null>;
}) {
  const [title, setTitle] = useState("");
  const [sub, setSub] = useState("");
  const [org, setOrg] = useState<OrgId>("truda");
  const [due, setDue] = useState("");
  const [slot, setSlot] = useState<Slot | "">("");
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
      const message = await onAdd({ title, sub, org, due_date: due || null, slot: slot || null });
      if (message) {
        setError(message);
        return;
      }
      setTitle("");
      setSub("");
      setDue("");
      setSlot("");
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
          Slot
          <select className={FIELD} value={slot} onChange={(e) => setSlot(e.target.value as Slot | "")}>
            <option value="">C: no slot</option>
            <optgroup label="A: top priorities (A1–A2 business, A3–A4 personal)">
              {A_SLOTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </optgroup>
            <optgroup label="B: connections B1–B5, focus areas B6–B14">
              {B_SLOTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </optgroup>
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
