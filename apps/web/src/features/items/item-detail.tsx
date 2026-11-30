"use client";

import { useId, useState, type FormEvent } from "react";
import type { CategoryDef } from "@planner/domain/categories";
import { ORGS, type OrgId } from "@planner/domain/orgs";
import { STAGE_LABEL } from "@planner/domain/stages";
import { ITEM_STAGES, ITEM_STATUSES, type Item, type ItemEvent, type ItemStage, type ItemStatus } from "@planner/domain/types";
import { Button, Chip, Sheet } from "@/ui";
import { deleteItemAction, updateItemAction, type ItemActionOutcome, type ItemUpdateOutcome } from "./actions";
import { describeEvent, shortDate } from "./history";

export type ItemDetailProps = {
  item: Item;
  /** This item's events, oldest first. */
  events: ItemEvent[];
  onClose: () => void;
  onSave?: (id: string, patch: Record<string, unknown>) => Promise<ItemUpdateOutcome>;
  /** Called with the saved item so lists can refresh. */
  onSaved?: (item: Item) => void;
  /** Deletes the item for good; defaults to the server action. */
  onDelete?: (id: string) => Promise<ItemActionOutcome>;
  /** Called after a delete so lists can remove the item (the panel closes itself). */
  onDeleted?: (id: string) => void;
  /** The subcategory list; the select offers the active ones (and the item's own, even if retired). */
  categories?: CategoryDef[];
  /** Key results the item can support, labelled with their objective. */
  keyResults?: KeyResultOption[];
};

export type KeyResultOption = { id: string; label: string };

const FIELD = "min-h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink";
const LABEL = "flex flex-col gap-1 text-sm font-medium text-ink-muted";

/** Bottom sheet on iPhone, right-hand side panel on desktop. */
export function ItemDetail({
  item,
  events,
  onClose,
  onSave = updateItemAction,
  onSaved,
  onDelete = deleteItemAction,
  onDeleted,
  categories = [],
  keyResults = [],
}: ItemDetailProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saved, setSaved] = useState(item);
  const [history, setHistory] = useState(events);
  const [title, setTitle] = useState(item.title);
  const [sub, setSub] = useState(item.sub);
  const [category, setCategory] = useState(item.category ?? "");
  const [notes, setNotes] = useState(item.notes);
  const [org, setOrg] = useState<OrgId>(item.org);
  const [target, setTarget] = useState(item.due_date ?? "");
  const [status, setStatus] = useState<ItemStatus>(item.status);
  const [stage, setStage] = useState<ItemStage>(item.stage);
  const [delegate, setDelegate] = useState(item.delegated_to ?? "");
  const [kr, setKr] = useState(item.key_result_id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const formId = useId();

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
    if (stage !== saved.stage) patch.stage = stage;
    if ((delegate.trim() || null) !== saved.delegated_to) patch.delegated_to = delegate.trim() || null;
    if ((kr || null) !== saved.key_result_id) patch.key_result_id = kr || null;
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
    <Sheet
      open
      onClose={onClose}
      title="Item details"
      side
      leading={
        <Button variant="link" onClick={onClose} className="px-3">
          Cancel
        </Button>
      }
      trailing={
        <Button type="submit" form={formId} variant="link" disabled={busy} className="px-3 font-semibold">
          Save
        </Button>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-3">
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
        <div className="grid grid-cols-2 gap-3">
          <label className={LABEL}>
            Board status
            <select className={FIELD} value={stage} onChange={(e) => setStage(e.target.value as ItemStage)}>
              {ITEM_STAGES.map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className={LABEL}>
            Delegated to
            <input className={FIELD} value={delegate} onChange={(e) => setDelegate(e.target.value)} maxLength={80} placeholder="Name" />
          </label>
        </div>
        <label className={LABEL}>
          Key result
          <select className={FIELD} value={kr} onChange={(e) => setKr(e.target.value)}>
            <option value="">None</option>
            {keyResults.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
            {saved.key_result_id !== null && !keyResults.some((k) => k.id === saved.key_result_id) && (
              <option value={saved.key_result_id}>Linked key result</option>
            )}
          </select>
        </label>
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          <Chip>Priority {(saved.code ?? saved.priority).charAt(0)}</Chip>
          {saved.key_result_id && (
            <Chip data-testid="kr-tag">KR · {keyResults.find((k) => k.id === saved.key_result_id)?.label ?? "linked"}</Chip>
          )}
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
      </form>

      <div className="mt-5 border-t border-line pt-4">
        {confirmDelete ? (
          <div role="group" aria-label="Confirm delete" className="flex flex-col gap-2 rounded-lg bg-danger/10 p-3">
            <p className="text-sm text-ink">
              Delete “{saved.title}” for good? Its history goes too. This can&apos;t be undone.
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={busy}>
                Keep it
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const out = await onDelete(saved.id);
                    if (!out.ok) {
                      setError(out.message);
                      setConfirmDelete(false);
                      return;
                    }
                    onDeleted?.(saved.id);
                    onClose();
                  } catch {
                    setError("Could not delete it. Try again.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Delete for good
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="destructive" onClick={() => setConfirmDelete(true)}>
            Delete task
          </Button>
        )}
      </div>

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
