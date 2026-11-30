"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import type { CategoryDef } from "@planner/domain/categories";
import { ORGS, orgKind, type OrgId } from "@planner/domain/orgs";
import { weeklySignal } from "@planner/domain/signal";
import { requiredOrgKind } from "@planner/domain/slots";
import { ORG_STYLE } from "@/ui/org-style";
import { spotName } from "./spot-names";
import type { FocusAreaPosition, Item, ItemEvent, Slot, SlotAssignment, Week } from "@planner/domain/types";
import type { ItemMove } from "@planner/domain/week";
import { Button, SegmentedControl, Sheet } from "@/ui";
import { ItemDetail, type KeyResultOption } from "@/features/items/item-detail";
import { updateItemAction, type ItemUpdateOutcome } from "@/features/items/actions";
import type { InlinePatch } from "./inline-fields";
import { AddItemForm, type NewWeekItem } from "./add-item-form";
import { Board } from "./board";
import { StatusBoard } from "./status-board";
import { OkrCard, SignalCard, type OkrBar } from "./week-header";
import { WeekPicker, type WeekPickerProps } from "./week-picker";
import {
  addItemAction,
  assignSlotAction,
  clearSlotAction,
  moveItemAction,
  renameFocusAreaAction,
  setDoneAction,
  type WeekActionOutcome,
} from "./actions";

export type WeekViewProps = {
  sunday: string;
  week: Week;
  assignments: SlotAssignment[];
  /** Open items that can take a position: no week yet, or already in this week. */
  items: Item[];
  /** Every row of this week: slotted, C and done. */
  weekItems?: Item[];
  /** The week has ended: read only until "Edit this week". */
  readOnly?: boolean;
  /** Week picker data; omitted in tests that only exercise the board. */
  picker?: WeekPickerProps;
  /** Quarterly objectives with progress; empty until the Summary page can add them. */
  okr?: OkrBar[];
  /** Item events by item id, for the edit panel's history. */
  events?: Record<string, ItemEvent[]>;
  /** The subcategory list from settings (retired ones included). */
  categories?: CategoryDef[];
  /** Key results an item can link to. */
  keyResults?: KeyResultOption[];
  onAssign?: (input: { sunday: string; slot: Slot; id: string; unlocked?: boolean }) => Promise<WeekActionOutcome>;
  onClear?: (input: { sunday: string; slot: Slot; unlocked?: boolean }) => Promise<WeekActionOutcome>;
  onRename?: (input: {
    sunday: string;
    position: FocusAreaPosition;
    name: string;
    unlocked?: boolean;
  }) => Promise<WeekActionOutcome>;
  /** Create an item (for B1–B5: person as title, the ask as sub), in a slot or in C. */
  onAddItem?: (input: {
    sunday: string;
    slot: Slot | null;
    lane?: "a" | "b_conn" | "b_focus" | null;
    title: string;
    org: OrgId;
    sub: string;
    due_date: string | null;
    category?: string | null;
    unlocked?: boolean;
  }) => Promise<WeekActionOutcome>;
  onToggleDone?: (input: { sunday: string; id: string; done: boolean; unlocked?: boolean }) => Promise<WeekActionOutcome>;
  /** Which board opens first: the priority plan (default) or the status board. */
  initialView?: "status" | "plan";
  /** One board drag: a move to a position or C, a swap, an order change and/or done. */
  onMove?: (input: { sunday: string; id: string; unlocked?: boolean } & ItemMove) => Promise<WeekActionOutcome>;
  /** A change made right on a card (status, due date, category, subcategory). */
  onUpdateItem?: (id: string, patch: InlinePatch) => Promise<ItemUpdateOutcome>;
};

const FAILED = "Could not save that change.";

export function WeekView({
  sunday,
  week: initialWeek,
  assignments: initialAssignments,
  items,
  weekItems = [],
  readOnly = false,
  picker,
  okr = [],
  events = {},
  categories = [],
  keyResults = [],
  onAssign = assignSlotAction,
  onClear = clearSlotAction,
  onRename = renameFocusAreaAction,
  onAddItem = addItemAction,
  onToggleDone = setDoneAction,
  onMove = moveItemAction,
  onUpdateItem = updateItemAction,
  initialView = "plan",
}: WeekViewProps) {
  const [week, setWeek] = useState(initialWeek);
  const [assignments, setAssignments] = useState(initialAssignments);
  const [rows, setRows] = useState(weekItems);
  // A refresh from the server (e.g. after quick add) brings new rows in.
  const [serverRows, setServerRows] = useState(weekItems);
  if (serverRows !== weekItems) {
    setServerRows(weekItems);
    setRows(weekItems);
  }
  const [unlocked, setUnlocked] = useState(false);
  /** Status board (default) or the priority plan (A/B/C positions and focus-area names). */
  const [view, setView] = useState<"status" | "plan">(initialView);
  const [editing, setEditing] = useState<Item | null>(null);
  const locked = readOnly && !unlocked;
  const guard = readOnly ? { unlocked } : {};
  const [target, setTarget] = useState<Slot | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const itemById = new Map([...items, ...rows].map((i) => [i.id, i]));
  const occupant = (slot: Slot) => assignments.find((a) => a.slot === slot)?.item_id ?? null;
  const slotOfId = (id: string) => assignments.find((a) => a.item_id === id)?.slot ?? null;
  const nameOf = (id: string) => itemById.get(id)?.title ?? "item";

  function apply(outcome: WeekActionOutcome & { ok: true }) {
    setWeek(outcome.week);
    setAssignments(outcome.assignments);
    if (outcome.items) setRows(outcome.items);
  }

  function run(
    action: () => Promise<WeekActionOutcome>,
    onError: (message: string) => void,
    onOk?: (outcome: WeekActionOutcome & { ok: true }) => void,
  ) {
    startTransition(async () => {
      try {
        const outcome = await action();
        if (!outcome.ok) return onError(outcome.message);
        apply(outcome);
        onOk?.(outcome);
      } catch {
        onError(FAILED);
      }
    });
  }

  function assign(slot: Slot, id: string) {
    setSheetError(null);
    run(
      () => onAssign({ sunday, slot, id, ...guard }),
      setSheetError,
      (outcome) => {
        setTarget(null);
        if (outcome.displacedId) {
          setToast(`${nameOf(outcome.displacedId)} lost its spot and moved to Everything Else.`);
        }
      },
    );
  }

  function clear(slot: Slot) {
    setSheetError(null);
    const id = occupant(slot);
    run(
      () => onClear({ sunday, slot, ...guard }),
      setSheetError,
      () => {
        setTarget(null);
        if (id) setToast(`${nameOf(id)} moved to Everything Else.`);
      },
    );
  }

  function addItem(slot: Slot, form: { title: string; org: OrgId; sub: string }) {
    setSheetError(null);
    run(
      () => onAddItem({ sunday, slot, due_date: null, ...form, ...guard }),
      setSheetError,
      () => setTarget(null),
    );
  }

  /** The add-item form: resolves with an error message, or null when the item was added. */
  function addFromForm(item: NewWeekItem): Promise<string | null> {
    return new Promise((resolve) => {
      run(
        () => onAddItem({ sunday, ...item, ...guard }),
        (message) => resolve(message),
        (outcome) => {
          const bumped = outcome.items?.find((i) => i.code === null && rows.some((r) => r.id === i.id && r.code !== null));
          if (bumped) setToast(`${bumped.title} moved down to Everything Else to make room.`);
          else if (outcome.displacedId) {
            setToast(`${nameOf(outcome.displacedId)} lost its spot to the new item and moved to Everything Else.`);
          }
          resolve(null);
        },
      );
    });
  }

  function toggleDone(item: Item, done: boolean) {
    setPageError(null);
    const before = rows;
    setRows((rs) => rs.map((r) => (r.id === item.id ? { ...r, status: done ? "done" : "open" } : r)));
    startTransition(async () => {
      try {
        const outcome = await onToggleDone({ sunday, id: item.id, done, ...guard });
        if (!outcome.ok) {
          setRows(before);
          return setPageError(outcome.message);
        }
        apply(outcome);
      } catch {
        setRows(before);
        setPageError(FAILED);
      }
    });
  }

  /** A drop the board's rules allow: the server applies it (swap, move, order, done) and returns the week's rows. */
  function moveCard(id: string, move: ItemMove) {
    setPageError(null);
    startTransition(async () => {
      try {
        const outcome = await onMove({ sunday, id, ...move, ...guard });
        if (!outcome.ok) return setPageError(outcome.message);
        const bumped = outcome.items?.find(
          (i) => i.id !== id && i.code === null && rows.some((r) => r.id === i.id && r.code !== null),
        );
        apply(outcome);
        if (bumped) setToast(`${bumped.title} moved down to Everything Else to make room.`);
      } catch {
        setPageError(FAILED);
      }
    });
  }

  /** Save a change made right on a card; the card shows the saved item. */
  function patchItem(item: Item, patch: InlinePatch) {
    setPageError(null);
    setRows((rs) => rs.map((r) => (r.id === item.id ? { ...r, ...patch } : r))); // shows at once
    startTransition(async () => {
      try {
        const outcome = await onUpdateItem(item.id, patch);
        if (!outcome.ok) {
          setRows((rs) => rs.map((r) => (r.id === item.id ? item : r)));
          return setPageError(outcome.message);
        }
        setRows((rs) => rs.map((r) => (r.id === outcome.item.id ? outcome.item : r)));
      } catch {
        setRows((rs) => rs.map((r) => (r.id === item.id ? item : r)));
        setPageError(FAILED);
      }
    });
  }

  function rename(position: FocusAreaPosition, name: string) {
    setPageError(null);
    run(() => onRename({ sunday, position, name, ...guard }), setPageError);
  }

  const signal = weeklySignal(rows, week.id);

  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-4 md:grid-cols-2">
        <SignalCard signal={signal} start={week.start_date} end={week.end_date} />
        <OkrCard objectives={okr} />
      </div>

      {picker ? (
        <WeekPicker {...picker} />
      ) : (
        <h2 className="text-xl font-semibold tracking-tight">Week of {sunday}</h2>
      )}

      {readOnly && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-sm"
        >
          <span>
            {unlocked
              ? "Editing a week that has ended. Changes here also change its signal."
              : "This week has ended, so it is read only."}
          </span>
          <Button variant={unlocked ? "ghost" : "primary"} onClick={() => setUnlocked((u) => !u)}>
            {unlocked ? "Lock this week" : "Edit this week"}
          </Button>
        </div>
      )}

      {pageError && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {pageError}
        </p>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            label="Choose a view"
            value={view}
            onChange={setView}
            segments={[
              { id: "plan", label: "Priority plan" },
              { id: "status", label: "Status board" },
            ]}
          />
        </div>
      </div>

      {view === "status" ? (
        <StatusBoard
          rows={rows}
          categories={categories}
          locked={locked}
          onMove={moveCard}
          onBlocked={(message) => setPageError(message)}
          onToggleDone={toggleDone}
          onEdit={setEditing}
          focusAreaNames={[1, 2, 3].map((p) => week.focus_areas.find((f) => f.position === p)?.name ?? "")}
          onPatch={patchItem}
        />
      ) : (
        <Board
          rows={rows}
          week={week}
          categories={categories}
          locked={locked}
          onMove={moveCard}
          onBlocked={(message) => setPageError(message)}
          onToggleDone={toggleDone}
          onEdit={setEditing}
          onAssignEmpty={(slot) => {
            setSheetError(null);
            setTarget(slot);
          }}
          onRename={rename}
          onPatch={patchItem}
        />
      )}

      {!locked && <AddItemForm categories={categories} onAdd={addFromForm} />}

      {toast && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg bg-ink px-4 py-3 text-sm text-canvas shadow-sheet"
        >
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="min-h-11 min-w-11 font-medium" aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      <Sheet open={target !== null} onClose={() => setTarget(null)} title={target ? `Add to ${spotName(target)}` : "Add…"}>
        {target && (
          <AssignPanel
            slot={target}
            items={items}
            current={occupant(target)}
            slotOfId={slotOfId}
            error={sheetError}
            onPick={(id) => assign(target, id)}
            onClear={() => clear(target)}
            onAddItem={(form) => addItem(target, form)}
          />
        )}
      </Sheet>

      {editing && (
        <ItemDetail
          key={editing.id}
          item={editing}
          events={events[editing.id] ?? []}
          categories={categories}
          keyResults={keyResults}
          onClose={() => setEditing(null)}
          onSaved={(saved) => setRows((rs) => rs.map((r) => (r.id === saved.id ? saved : r)))}
          onDeleted={(id) => setRows((rs) => rs.filter((r) => r.id !== id))}
        />
      )}
    </div>
  );
}

/**
 * Fill an empty spot (or replace what's in it): type to add something new, or pick an existing task.
 * Same for every section (Nick, 2026-11-29: no special connection form).
 */
function AssignPanel({
  slot,
  items,
  current,
  slotOfId,
  error,
  onPick,
  onClear,
  onAddItem,
}: {
  slot: Slot;
  items: Item[];
  current: string | null;
  slotOfId: (id: string) => Slot | null;
  error: string | null;
  onPick: (id: string) => void;
  onClear: () => void;
  onAddItem: (form: { title: string; org: OrgId; sub: string }) => void;
}) {
  const need = requiredOrgKind(slot);
  const orgs = ORGS.filter((o) => !need || o.kind === need);
  const [title, setTitle] = useState("");
  const [org, setOrg] = useState<OrgId>(orgs[0]!.id);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  // Tasks that can take this spot: the right kind for Top Priorities, open, matching the search.
  // Everything Else first (soonest due first), then tasks already in another spot.
  const candidates = items
    .filter((c) => c.status === "open" && (!need || orgKind(c.org) === need))
    .filter((c) => !q || c.title.toLowerCase().includes(q))
    .sort((a, b) => {
      const pa = slotOfId(a.id) ? 1 : 0;
      const pb = slotOfId(b.id) ? 1 : 0;
      if (pa !== pb) return pa - pb;
      return (a.due_date ?? "9999-12-31").localeCompare(b.due_date ?? "9999-12-31");
    });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    onAddItem({ title: title.trim(), org, sub: "" });
  }

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      <form onSubmit={submit} className="flex gap-2" aria-label="Add something new">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add something new"
          aria-label="New task"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-sm"
        />
        <select
          value={org}
          onChange={(e) => setOrg(e.target.value as OrgId)}
          aria-label="Category"
          className="min-h-11 rounded-lg border border-line bg-surface px-2 text-sm"
        >
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <Button type="submit" variant="primary" disabled={!title.trim()}>
          Add
        </Button>
      </form>

      <div className="flex flex-col gap-1 border-t border-line pt-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Or pick a task"
          aria-label="Find a task"
          className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm"
        />
        {candidates.length === 0 && <p className="px-2 py-3 text-sm text-ink-muted">No matching tasks.</p>}
        <ul className="flex flex-col">
          {candidates.map((c) => {
            const where = slotOfId(c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={c.id === current}
                  onClick={() => onPick(c.id)}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-ink/5 disabled:opacity-50"
                >
                  <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${ORG_STYLE[c.org].dot}`} />
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  {where && <span className="shrink-0 text-xs text-ink-muted">{spotName(where)}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {current && (
        <Button variant="ghost" onClick={onClear}>
          Move what&apos;s here to Everything Else
        </Button>
      )}
    </div>
  );
}
