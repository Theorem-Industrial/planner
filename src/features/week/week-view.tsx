"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { addDays } from "@/domain/dates";
import { ORGS, type OrgId } from "@/domain/orgs";
import {
  isConnectionSlot,
  slotsForFocusArea,
  BUSINESS_A_SLOTS,
  PERSONAL_A_SLOTS,
  CONNECTION_SLOTS,
  FOCUS_SLOTS,
} from "@/domain/slots";
import type {
  Connection,
  FocusAreaPosition,
  Item,
  Slot,
  SlotAssignment,
  Week,
} from "@/domain/types";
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
import { BoardCheckCard, type BoardCheckCardProps } from "./board-check";
import { CLEAR_ZONE, dropToCommand, nextDropId, slotDropId } from "./drop";
import {
  addConnectionAction,
  assignSlotAction,
  clearSlotAction,
  renameFocusAreaAction,
  updateConnectionAction,
  type ConnectionOutcome,
  type WeekActionOutcome,
} from "./actions";

export type WeekViewProps = {
  monday: string;
  week: Week;
  assignments: SlotAssignment[];
  items: Item[];
  connections: Connection[];
  onAssign?: (input: { monday: string; slot: Slot; id: string }) => Promise<WeekActionOutcome>;
  onClear?: (input: { monday: string; slot: Slot }) => Promise<WeekActionOutcome>;
  onRename?: (input: { monday: string; position: FocusAreaPosition; name: string }) => Promise<WeekActionOutcome>;
  onAddConnection?: (input: {
    monday: string;
    slot: Slot;
    name: string;
    org: OrgId;
    note: string;
  }) => Promise<WeekActionOutcome>;
  onUpdateConnection?: (input: { id: string; done?: boolean; note?: string }) => Promise<ConnectionOutcome>;
  onBoardCheck?: BoardCheckCardProps["onSave"];
};

const ALL_SLOTS: Slot[] = [...BUSINESS_A_SLOTS, ...PERSONAL_A_SLOTS, ...FOCUS_SLOTS, ...CONNECTION_SLOTS];
const DROP_ORDER: string[] = [...ALL_SLOTS.map(slotDropId), CLEAR_ZONE];
const FAILED = "Could not save that change.";
const POSITIONS: FocusAreaPosition[] = [1, 2, 3];

export function WeekView({
  monday,
  week: initialWeek,
  assignments: initialAssignments,
  items,
  connections: initialConnections,
  onAssign = assignSlotAction,
  onClear = clearSlotAction,
  onRename = renameFocusAreaAction,
  onAddConnection = addConnectionAction,
  onUpdateConnection = updateConnectionAction,
  onBoardCheck,
}: WeekViewProps) {
  const [week, setWeek] = useState(initialWeek);
  const [assignments, setAssignments] = useState(initialAssignments);
  const [connections, setConnections] = useState(initialConnections);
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

  const itemById = new Map(items.map((i) => [i.id, i]));
  const connById = new Map(connections.map((c) => [c.id, c]));
  const occupant = (slot: Slot) => assignments.find((a) => a.slot === slot)?.item_id ?? null;
  const slotOfId = (id: string) => assignments.find((a) => a.item_id === id)?.slot ?? null;
  const nameOf = (id: string) => itemById.get(id)?.title ?? connById.get(id)?.name ?? "item";

  function apply(outcome: WeekActionOutcome & { ok: true }) {
    setWeek(outcome.week);
    setAssignments(outcome.assignments);
    if (outcome.connection) {
      const created = outcome.connection;
      setConnections((cs) => [...cs, created]);
    }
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
      () => onAssign({ monday, slot, id }),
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
      () => onClear({ monday, slot }),
      onError,
      () => {
        setTarget(null);
        if (id && !isConnectionSlot(slot)) setToast(`${nameOf(id)} cleared from ${slot} and is now C.`);
      },
    );
  }

  function addConnection(slot: Slot, form: { name: string; org: OrgId; note: string }) {
    setSheetError(null);
    run(
      () => onAddConnection({ monday, slot, ...form }),
      setSheetError,
      () => setTarget(null),
    );
  }

  function rename(position: FocusAreaPosition, name: string) {
    setPageError(null);
    run(() => onRename({ monday, position, name }), setPageError);
  }

  function updateConnection(id: string, patch: { done?: boolean; note?: string }) {
    setPageError(null);
    startTransition(async () => {
      try {
        const outcome = await onUpdateConnection({ id, ...patch });
        if (!outcome.ok) return setPageError(outcome.message);
        setConnections((cs) => cs.map((c) => (c.id === id ? outcome.connection : c)));
      } catch {
        setPageError(FAILED);
      }
    });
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
    const conn = id ? connById.get(id) : undefined;
    const carried = id ? assignments.find((a) => a.slot === slot)?.carried : false;
    const title = item?.title ?? conn?.name;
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
            <span className={`flex-1 font-medium ${conn?.done ? "line-through opacity-60" : ""}`}>{title}</span>
          ) : (
            <span className="flex-1 text-ink-muted">Empty</span>
          )}
          {(item ?? conn) && <Chip org={(item ?? conn)!.org} />}
          {carried && <Chip>carried</Chip>}
        </button>
        {conn && (
          <div className="flex items-center gap-2">
            <Checkbox
              label={<span className="sr-only">Done: {conn.name}</span>}
              checked={conn.done}
              onChange={(e) => updateConnection(conn.id, { done: e.target.checked })}
            />
          </div>
        )}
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
        <h2 className="text-xl font-semibold tracking-tight">Week of {monday}</h2>
        <nav aria-label="Week navigation" className="flex gap-1">
          <Link href={`/week/${addDays(monday, -7)}`} className="inline-flex min-h-11 items-center px-3 text-sm">
            ← Prev
          </Link>
          <Link href={`/week/${addDays(monday, 7)}`} className="inline-flex min-h-11 items-center px-3 text-sm">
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
              <BoardCheckCard monday={monday} boardCheck={week.board_check} onSave={onBoardCheck} />
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">Personal</p>
            <ul className="flex flex-col gap-2">{PERSONAL_A_SLOTS.map(slotButton)}</ul>
          </div>
        </div>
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

      <section aria-labelledby="b-conn" className="flex flex-col gap-3">
        <h3 id="b-conn" className="text-sm font-semibold text-ink-muted">
          B · Connections
        </h3>
        <ul className="flex flex-col gap-2">{CONNECTION_SLOTS.map(slotButton)}</ul>
        {connections.some((c) => assignments.some((a) => a.item_id === c.id && c.note)) && (
          <ul className="text-xs text-ink-muted">
            {CONNECTION_SLOTS.map((s) => {
              const c = connById.get(occupant(s) ?? "");
              return c?.note ? (
                <li key={s}>
                  {c.name}: {c.note}
                </li>
              ) : null;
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
            connections={connections}
            current={occupant(target)}
            slotOfId={slotOfId}
            error={sheetError}
            onPick={(id) => assign(target, id)}
            onClear={() => clear(target)}
            onAddConnection={(form) => addConnection(target, form)}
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
  connections,
  current,
  slotOfId,
  error,
  onPick,
  onClear,
  onAddConnection,
}: {
  slot: Slot;
  items: Item[];
  connections: Connection[];
  current: string | null;
  slotOfId: (id: string) => Slot | null;
  error: string | null;
  onPick: (id: string) => void;
  onClear: () => void;
  onAddConnection: (form: { name: string; org: OrgId; note: string }) => void;
}) {
  const forConnection = isConnectionSlot(slot);
  const [name, setName] = useState("");
  const [org, setOrg] = useState<OrgId>("truda");
  const [note, setNote] = useState("");
  const candidates = forConnection ? connections.filter((c) => !c.done) : items;

  function submit(e: FormEvent) {
    e.preventDefault();
    onAddConnection({ name, org, note });
  }

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {candidates.length === 0 && (
        <p className="text-sm text-ink-muted">{forConnection ? "No connections yet." : "No open items."}</p>
      )}
      <ul className="flex flex-col gap-1">
        {candidates.map((c) => {
          const title = "title" in c ? c.title : c.name;
          const where = slotOfId(c.id);
          return (
            <li key={c.id}>
              <button
                type="button"
                disabled={c.id === current}
                onClick={() => onPick(c.id)}
                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-ink/5 disabled:opacity-50"
              >
                <span className="flex-1 font-medium">{title}</span>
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
            value={name}
            onChange={(e) => setName(e.target.value)}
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
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            aria-label="Connection note"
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
