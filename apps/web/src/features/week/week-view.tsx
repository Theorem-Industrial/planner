"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { getOrg, ORGS, type OrgId } from "@planner/domain/orgs";
import { weeklySignal } from "@planner/domain/signal";
import {
  isConnectionSlot,
  slotsForFocusArea,
  BUSINESS_A_SLOTS,
  PERSONAL_A_SLOTS,
  CONNECTION_SLOTS,
  FOCUS_SLOTS,
} from "@planner/domain/slots";
import type {
  FocusAreaPosition,
  Item,
  ItemEvent,
  Slot,
  SlotAssignment,
  Week,
} from "@planner/domain/types";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Button, Checkbox, Chip, Sheet } from "@/ui";
import { ItemDetail } from "@/features/items/item-detail";
import { AddItemForm, type NewWeekItem } from "./add-item-form";
import { CLEAR_ZONE, dropToCommand, nextDropId, slotDropId } from "./drop";
import { dueLabel } from "./format";
import { OkrCard, SignalCard, type OkrBar } from "./week-header";
import { WeekPicker, type WeekPickerProps } from "./week-picker";
import {
  addItemAction,
  assignSlotAction,
  clearSlotAction,
  renameFocusAreaAction,
  setDoneAction,
  type WeekActionOutcome,
} from "./actions";

export type WeekViewProps = {
  sunday: string;
  week: Week;
  assignments: SlotAssignment[];
  /** Open items that can take a slot: no week yet, or already in this week. */
  items: Item[];
  /** Every row of this week: slotted and C. */
  weekItems?: Item[];
  /** The week has ended: read only until "Edit this week". */
  readOnly?: boolean;
  /** Week picker data; omitted in tests that only exercise the tables. */
  picker?: WeekPickerProps;
  /** Quarterly objectives with progress; empty until the Summary page can add them. */
  okr?: OkrBar[];
  /** Item events by item id, for the edit panel's history. */
  events?: Record<string, ItemEvent[]>;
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
    title: string;
    org: OrgId;
    sub: string;
    due_date: string | null;
    unlocked?: boolean;
  }) => Promise<WeekActionOutcome>;
  onToggleDone?: (input: { sunday: string; id: string; done: boolean; unlocked?: boolean }) => Promise<WeekActionOutcome>;
};

const ALL_SLOTS: Slot[] = [...BUSINESS_A_SLOTS, ...PERSONAL_A_SLOTS, ...FOCUS_SLOTS, ...CONNECTION_SLOTS];
const DROP_ORDER: string[] = [...ALL_SLOTS.map(slotDropId), CLEAR_ZONE];
const FAILED = "Could not save that change.";
const POSITIONS: FocusAreaPosition[] = [1, 2, 3];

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
  onAssign = assignSlotAction,
  onClear = clearSlotAction,
  onRename = renameFocusAreaAction,
  onAddItem = addItemAction,
  onToggleDone = setDoneAction,
}: WeekViewProps) {
  const [week, setWeek] = useState(initialWeek);
  const [assignments, setAssignments] = useState(initialAssignments);
  const [rows, setRows] = useState(weekItems);
  const [unlocked, setUnlocked] = useState(false);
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

  function assign(slot: Slot, id: string, onError: (m: string) => void = setSheetError) {
    setSheetError(null);
    run(
      () => onAssign({ sunday, slot, id, ...guard }),
      onError,
      (outcome) => {
        setTarget(null);
        if (outcome.displacedId) {
          setToast(`${nameOf(outcome.displacedId)} was displaced from ${slot} and is now C.`);
        }
      },
    );
  }

  function clear(slot: Slot, onError: (m: string) => void = setSheetError) {
    setSheetError(null);
    const id = occupant(slot);
    run(
      () => onClear({ sunday, slot, ...guard }),
      onError,
      () => {
        setTarget(null);
        if (id) setToast(`${nameOf(id)} cleared from ${slot} and is now C.`);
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
          if (outcome.displacedId) {
            setToast(`${nameOf(outcome.displacedId)} was displaced from ${item.slot} and is now C.`);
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

  function rename(position: FocusAreaPosition, name: string) {
    setPageError(null);
    run(() => onRename({ sunday, position, name, ...guard }), setPageError);
  }

  // Drag and drop: pointer on desktop; keyboard (space, arrows, space) everywhere.
  const kbTarget = useRef<string | null>(null);
  const keyboardDrag = useRef(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: (event, { context: { droppableRects, droppableContainers } }) => {
        const next = nextDropId(DROP_ORDER, kbTarget.current, event.key);
        if (!next) return undefined;
        event.preventDefault();
        kbTarget.current = next;
        const rect = droppableRects.get(next) ?? droppableContainers.get(next)?.rect.current;
        return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : undefined;
      },
    }),
  );

  // In keyboard mode the target is the droppable the arrows selected; otherwise the pointer decides.
  const collisionDetection: CollisionDetection = ({ droppableContainers, pointerCoordinates, droppableRects }) => {
    if (keyboardDrag.current) {
      const c = droppableContainers.find((d) => String(d.id) === kbTarget.current);
      return c ? [{ id: c.id }] : [];
    }
    if (!pointerCoordinates) return [];
    const hit = droppableContainers.find((d) => {
      const r = droppableRects.get(d.id);
      return (
        r &&
        pointerCoordinates.x >= r.left &&
        pointerCoordinates.x <= r.right &&
        pointerCoordinates.y >= r.top &&
        pointerCoordinates.y <= r.bottom
      );
    });
    return hit ? [{ id: hit.id }] : [];
  };

  function onDragStart(e: DragStartEvent) {
    keyboardDrag.current = typeof KeyboardEvent !== "undefined" && e.activatorEvent instanceof KeyboardEvent;
    kbTarget.current = slotDropId(String(e.active.id).split("|")[0] as Slot);
  }

  function endDrag() {
    keyboardDrag.current = false;
    kbTarget.current = null;
  }

  function onDragEnd(e: DragEndEvent) {
    const [slot, id] = String(e.active.id).split("|") as [Slot, string];
    const overId = e.over ? String(e.over.id) : null;
    endDrag();
    const cmd = dropToCommand({ activeSlot: slot, activeId: id, overId });
    setPageError(null);
    if (cmd?.type === "assign") assign(cmd.slot, cmd.id, setPageError);
    else if (cmd?.type === "clear") clear(cmd.slot, setPageError);
  }

  const rowById = new Map(rows.map((r) => [r.id, r]));
  const statusOf = (id: string | null) => (id ? (rowById.get(id) ?? itemById.get(id))?.status : undefined);
  const meta = (item: Item) =>
    [getOrg(item.org).label, item.due_date ? `due ${dueLabel(item.due_date)}` : null, item.key_result_id ? "KR" : null]
      .filter(Boolean)
      .join(" · ");
  const carriedLabel = (item: Item) =>
    item.carried_from !== null ? `Carried · ${item.carried_weeks} ${item.carried_weeks === 1 ? "week" : "weeks"}` : null;

  /** done / total for a table: the filled slots, or the C rows. */
  function tally(ids: Array<string | null>) {
    const filled = ids.filter((id): id is string => id !== null);
    return { done: filled.filter((id) => statusOf(id) === "done").length, total: filled.length };
  }

  function slotButton(slot: Slot) {
    const id = occupant(slot);
    const item = id ? itemById.get(id) : undefined;
    const title = item?.title;
    const done = item?.status === "done";
    const carried = item ? carriedLabel(item) : null;
    return (
      <SlotRow key={slot} slot={slot} dragId={id && !locked ? slot + "|" + id : null} title={title}>
        {item && (
          <Checkbox
            label={<span className="sr-only">Mark done: {item.title}</span>}
            checked={done}
            disabled={locked}
            onChange={(e) => toggleDone(item, e.target.checked)}
          />
        )}
        <button
          type="button"
          disabled={locked}
          onClick={() => {
            setSheetError(null);
            setTarget(slot);
          }}
          aria-label={title ? `${slot}: ${title}. Move to…` : `${slot}: empty. Assign…`}
          className="flex min-h-11 flex-1 items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2 text-left text-sm hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:hover:bg-surface"
        >
          <span className="w-8 shrink-0 text-xs font-semibold text-ink-muted">{slot}</span>
          {item ? (
            <span className={`flex flex-1 flex-col ${done ? "line-through opacity-60" : ""}`}>
              <span className="font-medium">{item.title}</span>
              {item.sub && <span className="text-xs text-ink-muted">{item.sub}</span>}
              <span className="text-xs text-ink-muted">{meta(item)}</span>
            </span>
          ) : (
            <span className="flex-1 text-ink-muted">Empty</span>
          )}
          {carried && <Chip>{carried}</Chip>}
        </button>
        {item && !locked && (
          <Button variant="ghost" onClick={() => setEditing(item)} aria-label={`Edit: ${item.title}`}>
            Edit
          </Button>
        )}
      </SlotRow>
    );
  }

  const cRows = rows.filter((r) => r.code === null && r.status !== "dropped");

  const aIds = (slots: readonly Slot[]) => slots.map(occupant);
  const signal = weeklySignal(rows, week.id);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={endDrag}
    >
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

        {!locked && <AddItemForm onAdd={addFromForm} />}

        <section aria-label="A · Top priorities" className="grid gap-4 md:grid-cols-2">
          <div>
            <TableHead id="a-business" title="A · Professional (A1–A2)" {...tally(aIds(BUSINESS_A_SLOTS))} />
            <ul aria-labelledby="a-business" className="flex flex-col gap-2">
              {BUSINESS_A_SLOTS.map(slotButton)}
            </ul>
            <p className="mt-3 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-muted">
              Would I be embarrassed to share the top 2 business A&apos;s with my board?
            </p>
          </div>
          <div>
            <TableHead id="a-personal" title="A · Personal (A3–A4)" {...tally(aIds(PERSONAL_A_SLOTS))} />
            <ul aria-labelledby="a-personal" className="flex flex-col gap-2">
              {PERSONAL_A_SLOTS.map(slotButton)}
            </ul>
          </div>
        </section>

        <section aria-labelledby="b-conn">
          <TableHead id="b-conn" title="B · Connections" {...tally(aIds(CONNECTION_SLOTS))} />
          <ul className="flex flex-col gap-2">{CONNECTION_SLOTS.map(slotButton)}</ul>
        </section>

        <section aria-labelledby="b-focus" className="flex flex-col gap-3">
          <h3 id="b-focus" className="text-sm font-semibold text-ink-muted">
            B · Focus areas
          </h3>
          <div className="grid gap-4 md:grid-cols-3">
            {POSITIONS.map((position) => (
              <FocusArea
                key={`${position}:${week.focus_areas.find((f) => f.position === position)?.name ?? ""}`}
                position={position}
                name={week.focus_areas.find((f) => f.position === position)?.name ?? ""}
                readOnly={locked}
                tally={tally(aIds(slotsForFocusArea(position)))}
                onRename={(name) => rename(position, name)}
              >
                {slotsForFocusArea(position).map(slotButton)}
              </FocusArea>
            ))}
          </div>
        </section>

        <section aria-labelledby="c-list">
          <TableHead id="c-list" title="C · Everything else" {...tally(cRows.map((r) => r.id))} />
          {cRows.length === 0 ? (
            <p className="text-sm text-ink-muted">Nothing here. Items without a slot land in this list.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {cRows.map((item) => {
                const done = item.status === "done";
                const carried = carriedLabel(item);
                return (
                  <li key={item.id} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1">
                    <Checkbox
                      label={<span className="sr-only">Mark done: {item.title}</span>}
                      checked={done}
                      disabled={locked}
                      onChange={(e) => toggleDone(item, e.target.checked)}
                    />
                    <span className="w-8 shrink-0 text-xs font-semibold text-ink-muted">C</span>
                    <span className={`flex flex-1 flex-col py-1 text-sm ${done ? "line-through opacity-60" : ""}`}>
                      <span className="font-medium">{item.title}</span>
                      {item.sub && <span className="text-xs text-ink-muted">{item.sub}</span>}
                      <span className="text-xs text-ink-muted">{meta(item)}</span>
                    </span>
                    {carried && <Chip>{carried}</Chip>}
                    {!locked && (
                      <Button variant="ghost" onClick={() => setEditing(item)} aria-label={`Edit: ${item.title}`}>
                        Edit
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <ClearZone />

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

        <Sheet open={target !== null} onClose={() => setTarget(null)} title={target ? `Move to ${target}` : "Move to…"}>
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
            onClose={() => setEditing(null)}
            onSaved={(saved) => setRows((rs) => rs.map((r) => (r.id === saved.id ? saved : r)))}
          />
        )}
      </div>
    </DndContext>
  );
}

function TableHead({ id, title, done, total }: { id: string; title: string; done: number; total: number }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <h3 id={id} className="text-sm font-semibold text-ink-muted">
        {title}
      </h3>
      <span className="text-xs tabular-nums text-ink-muted" aria-label={`${done} of ${total} done`}>
        {done} / {total} done
      </span>
    </div>
  );
}

function SlotRow({
  slot,
  dragId,
  title,
  children,
}: {
  slot: Slot;
  dragId: string | null;
  title?: string;
  children: React.ReactNode;
}) {
  const { setNodeRef: dropRef, isOver } = useDroppable({ id: slotDropId(slot) });
  const { setNodeRef: dragRef, listeners, attributes, isDragging } = useDraggable({
    id: dragId ?? slot,
    disabled: !dragId,
  });
  return (
    <li
      ref={dropRef}
      className={`flex items-stretch gap-2 rounded-lg ${isOver ? "outline-2 outline-accent" : ""} ${isDragging ? "opacity-50" : ""}`}
    >
      {dragId && (
        <button
          type="button"
          ref={dragRef}
          {...listeners}
          {...attributes}
          aria-label={"Pick up " + (title ?? "item") + " from " + slot}
          className="hidden min-h-11 min-w-8 cursor-grab touch-none items-center justify-center rounded-lg text-ink-muted hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent md:flex"
        >
          ⠿
        </button>
      )}
      {children}
    </li>
  );
}

function ClearZone() {
  const { setNodeRef, isOver, active } = useDroppable({ id: CLEAR_ZONE });
  if (!active) return null;
  return (
    <div
      ref={setNodeRef}
      className={`rounded-lg border border-dashed px-4 py-3 text-center text-sm ${isOver ? "border-accent bg-accent/10" : "border-line text-ink-muted"}`}
    >
      Drop here to clear the slot (item becomes C)
    </div>
  );
}

function FocusArea({
  position,
  name,
  readOnly,
  tally,
  onRename,
  children,
}: {
  position: FocusAreaPosition;
  name: string;
  readOnly: boolean;
  tally: { done: number; total: number };
  onRename: (name: string) => void;
  children: React.ReactNode;
}) {
  const [value, setValue] = useState(name);
  function commit() {
    if (value.trim() !== name) onRename(value.trim());
  }
  return (
    <div className="flex flex-col gap-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          commit();
        }}
        className="flex items-center gap-2"
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          readOnly={readOnly}
          placeholder={`Focus area ${position}`}
          aria-label={`Focus area ${position} name`}
          maxLength={80}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-base font-semibold hover:border-line focus:border-accent focus:outline-none"
        />
        <span className="shrink-0 text-xs tabular-nums text-ink-muted">
          {tally.done} / {tally.total} done
        </span>
      </form>
      <ul className="flex flex-col gap-2">{children}</ul>
    </div>
  );
}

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
  const forConnection = isConnectionSlot(slot);
  const [title, setTitle] = useState("");
  const [org, setOrg] = useState<OrgId>("truda");
  const [sub, setSub] = useState("");
  const candidates = items;

  function submit(e: FormEvent) {
    e.preventDefault();
    onAddItem({ title, org, sub });
  }

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {candidates.length === 0 && (
        <p className="text-sm text-ink-muted">No open items.</p>
      )}
      <ul className="flex flex-col gap-1">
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
                <span className="flex-1 font-medium">{c.title}</span>
                <Chip org={c.org} />
                {where && <Chip>in {where}</Chip>}
              </button>
            </li>
          );
        })}
      </ul>

      {forConnection && (
        <form onSubmit={submit} className="flex flex-col gap-2 border-t border-line pt-3" aria-label="New connection">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Who to reach out to"
            aria-label="Connection name"
            className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm"
          />
          <select
            value={org}
            onChange={(e) => setOrg(e.target.value as OrgId)}
            aria-label="Connection org"
            className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm"
          >
            {ORGS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <input
            value={sub}
            onChange={(e) => setSub(e.target.value)}
            placeholder="The ask (optional)"
            aria-label="Connection ask"
            className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm"
          />
          <Button type="submit" variant="primary">
            Add connection
          </Button>
        </form>
      )}

      {current && (
        <Button variant="ghost" onClick={onClear}>
          Clear {slot}
        </Button>
      )}
    </div>
  );
}
