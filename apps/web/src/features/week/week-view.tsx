"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { addDays } from "@planner/domain/dates";
import { ORGS, type OrgId } from "@planner/domain/orgs";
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
import { Button, Chip, Sheet } from "@/ui";
import { BoardCheckCard, type BoardCheckCardProps } from "./board-check";
import { CLEAR_ZONE, dropToCommand, nextDropId, slotDropId } from "./drop";
import {
  addItemToSlotAction,
  assignSlotAction,
  clearSlotAction,
  renameFocusAreaAction,
  type WeekActionOutcome,
} from "./actions";

export type WeekViewProps = {
  sunday: string;
  week: Week;
  assignments: SlotAssignment[];
  items: Item[];
  onAssign?: (input: { sunday: string; slot: Slot; id: string }) => Promise<WeekActionOutcome>;
  onClear?: (input: { sunday: string; slot: Slot }) => Promise<WeekActionOutcome>;
  onRename?: (input: { sunday: string; position: FocusAreaPosition; name: string }) => Promise<WeekActionOutcome>;
  /** Create an item (for B1–B5: person as title, the ask as sub) and put it in a slot. */
  onAddItem?: (input: {
    sunday: string;
    slot: Slot;
    title: string;
    org: OrgId;
    sub: string;
  }) => Promise<WeekActionOutcome>;
  onBoardCheck?: BoardCheckCardProps["onSave"];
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
  onAssign = assignSlotAction,
  onClear = clearSlotAction,
  onRename = renameFocusAreaAction,
  onAddItem = addItemToSlotAction,
  onBoardCheck,
}: WeekViewProps) {
  const [week, setWeek] = useState(initialWeek);
  const [assignments, setAssignments] = useState(initialAssignments);
  const [createdItems, setCreatedItems] = useState<Item[]>([]);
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

  const itemById = new Map([...items, ...createdItems].map((i) => [i.id, i]));
  const occupant = (slot: Slot) => assignments.find((a) => a.slot === slot)?.item_id ?? null;
  const slotOfId = (id: string) => assignments.find((a) => a.item_id === id)?.slot ?? null;
  const nameOf = (id: string) => itemById.get(id)?.title ?? "item";

  function apply(outcome: WeekActionOutcome & { ok: true }) {
    setWeek(outcome.week);
    setAssignments(outcome.assignments);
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
      () => onAssign({ sunday, slot, id }),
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
      () => onClear({ sunday, slot }),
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
      () => onAddItem({ sunday, slot, ...form }),
      setSheetError,
      (outcome) => {
        // The new item isn't in the page's item list yet: find it as the slot's occupant.
        const id = outcome.assignments.find((a) => a.slot === slot)?.item_id;
        if (id) {
          setCreatedItems((xs) => [
            ...xs,
            { id, title: form.title.trim(), sub: form.sub.trim(), org: form.org } as Item,
          ]);
        }
        setTarget(null);
      },
    );
  }

  function rename(position: FocusAreaPosition, name: string) {
    setPageError(null);
    run(() => onRename({ sunday, position, name }), setPageError);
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

  function slotButton(slot: Slot) {
    const id = occupant(slot);
    const item = id ? itemById.get(id) : undefined;
    const carried = id ? assignments.find((a) => a.slot === slot)?.carried : false;
    const title = item?.title;
    return (
      <SlotRow key={slot} slot={slot} dragId={id ? slot + "|" + id : null} title={title}>
        <button
          type="button"
          onClick={() => {
            setSheetError(null);
            setTarget(slot);
          }}
          aria-label={title ? `${slot}: ${title}. Move to…` : `${slot}: empty. Assign…`}
          className="flex min-h-11 flex-1 items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2 text-left text-sm hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span className="w-8 shrink-0 text-xs font-semibold text-ink-muted">{slot}</span>
          {title ? (
            <span className="flex flex-1 flex-col">
              <span className="font-medium">{title}</span>
              {item?.sub && <span className="text-xs text-ink-muted">{item.sub}</span>}
            </span>
          ) : (
            <span className="flex-1 text-ink-muted">Empty</span>
          )}
          {item && <Chip org={item.org} />}
          {carried && <Chip>carried</Chip>}
        </button>
      </SlotRow>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={endDrag}
    >
    <div className="flex flex-col gap-8">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight">Week of {sunday}</h2>
        <nav aria-label="Week navigation" className="flex gap-1">
          <Link href={`/week/${addDays(sunday, -7)}`} className="inline-flex min-h-11 items-center px-3 text-sm">
            ← Prev
          </Link>
          <Link href={`/week/${addDays(sunday, 7)}`} className="inline-flex min-h-11 items-center px-3 text-sm">
            Next →
          </Link>
        </nav>
      </header>

      {pageError && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {pageError}
        </p>
      )}

      <section aria-labelledby="a-grid" className="flex flex-col gap-3">
        <h3 id="a-grid" className="text-sm font-semibold text-ink-muted">
          A · Top priorities
        </h3>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">Business</p>
            <ul className="flex flex-col gap-2">{BUSINESS_A_SLOTS.map(slotButton)}</ul>
            <div className="mt-3">
              <BoardCheckCard sunday={sunday} boardCheck={week.board_check} onSave={onBoardCheck} />
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">Personal</p>
            <ul className="flex flex-col gap-2">{PERSONAL_A_SLOTS.map(slotButton)}</ul>
          </div>
        </div>
      </section>

      <section aria-labelledby="b-conn" className="flex flex-col gap-3">
        <h3 id="b-conn" className="text-sm font-semibold text-ink-muted">
          B · Connections
        </h3>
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
              onRename={(name) => rename(position, name)}
            >
              {slotsForFocusArea(position).map(slotButton)}
            </FocusArea>
          ))}
        </div>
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
    </div>
    </DndContext>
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
  onRename,
  children,
}: {
  position: FocusAreaPosition;
  name: string;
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
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          placeholder={`Focus area ${position}`}
          aria-label={`Focus area ${position} name`}
          maxLength={80}
          className="min-h-11 w-full rounded-lg border border-transparent bg-transparent px-2 text-base font-semibold hover:border-line focus:border-accent focus:outline-none"
        />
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
