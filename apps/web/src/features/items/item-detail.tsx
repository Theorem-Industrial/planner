"use client";

import { useState, type FormEvent } from "react";
import type { CategoryDef } from "@planner/domain/categories";
import { ORGS, type OrgId } from "@planner/domain/orgs";
import { ITEM_STATUSES, type Item, type ItemEvent, type ItemStatus } from "@planner/domain/types";
import { Button, Chip, Sheet } from "@/ui";
import { updateItemAction, type ItemUpdateOutcome } from "./actions";
import { describeEvent, shortDate } from "./history";

export type ItemDetailProps = {
  item: Item;
  /** This item's events, oldest first. */
  events: ItemEvent[];
  onClose: () => void;
  onSave?: (id: string, patch: Record<string, unknown>) => Promise<ItemUpdateOutcome>;
  /** Called with the saved item so lists can refresh. */
  onSaved?: (item: Item) => void;
  /** The subcategory list; the select offers the active ones (and the item's own, even if retired). */
  categories?: CategoryDef[];
};

const FIELD = "min-h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink";
const LABEL = "flex flex-col gap-1 text-sm font-medium text-ink-muted";

/** Bottom sheet on iPhone, right-hand side panel on desktop. */
export function ItemDetail({ item, events, onClose, onSave = updateItemAction, onSaved, categories = [] }: ItemDetailProps) {
  const [saved, setSaved] = useState(item);
  const [history, setHistory] = useState(events);
  const [title, setTitle] = useState(item.title);
  const [sub, setSub] = useState(item.sub);
  const [category, setCategory] = useState(item.category ?? "");
  const [notes, setNotes] = useState(item.notes);
  const [org, setOrg] = useState<OrgId>(item.org);
  const [target, setTarget] = useState(item.due_date ?? "");
  const [status, setStatus] = useState<ItemStatus>(item.status);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const patch: Record<string, unknown> = {};
    if (title !== saved.title) patch.title = title;
    if (sub !== saved.sub) patch.sub = sub;
    if ((category || null) !== saved.category) patch.category = category || null;
    if (notes !== saved.notes) patch.notes = notes;
    if (org !== saved.org) patch.org = org;
    if ((target || null) !== saved.due_date) patch.due_date = target || null;
    if (status !== saved.status) patch.status = status;
    setError(null);
    setJustSaved(false);
    if (Object.keys(patch).length === 0) return;
    setBusy(true);
    try {
      const outcome = await onSave(saved.id, patch);
      if (!outcome.ok) {
        setError(outcome.message);
        return;
      }
      setSaved(outcome.item);
      setHistory(outcome.events);
      setJustSaved(true);
      onSaved?.(outcome.item);
    } catch {
      setError("Could not save that change.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title="Item details" side>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className={LABEL}>
          Title
          <input className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className={LABEL}>
          Sub line
          <input className={FIELD} value={sub} onChange={(e) => setSub(e.target.value)} />
        </label>
        <label className={LABEL}>
          Notes
          <textarea className={`${FIELD} min-h-24 py-2`} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-3">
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
            Status
            <select className={FIELD} value={status} onChange={(e) => setStatus(e.target.value as ItemStatus)}>
              {ITEM_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0).toUpperCase() + s.slice(1)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={LABEL}>
          Subcategory
          <select className={FIELD} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">None</option>
            {categories
              .filter((c) => !c.retired || c.id === saved.category)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                  {c.retired ? " (retired)" : ""}
                </option>
              ))}
            {saved.category !== null && !categories.some((c) => c.id === saved.category) && (
              <option value={saved.category}>{saved.category}</option>
            )}
          </select>
        </label>
        <label className={LABEL}>
          Due date
          <input type="date" className={FIELD} value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          <Chip>Priority {saved.priority}</Chip>
          {saved.move_count > 0 && <Chip>↻{saved.move_count}</Chip>}
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        {justSaved && (
          <p role="status" className="text-sm text-ink-muted">
            Saved.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Close</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            Save
          </Button>
        </div>
      </form>

      <section aria-labelledby="item-history" className="mt-5">
        <h3 id="item-history" className="mb-2 text-sm font-semibold text-ink-muted">
          History
        </h3>
        {history.length === 0 ? (
          <p className="text-sm text-ink-muted">No history yet.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {[...history].reverse().map((e) => (
              <li key={e.id} className="flex justify-between gap-3">
                <span>{describeEvent(e)}</span>
                <span className="shrink-0 text-ink-muted">{shortDate(e.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Sheet>
  );
}
