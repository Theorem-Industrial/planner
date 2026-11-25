"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { getOrg } from "@planner/domain/orgs";
import { slotsForFocusArea, BUSINESS_A_SLOTS, PERSONAL_A_SLOTS, CONNECTION_SLOTS } from "@planner/domain/slots";
import type { FocusAreaPosition, Item, Slot, Week } from "@planner/domain/types";
import type { ItemMove } from "@planner/domain/week";
import { Button, Checkbox, Chip } from "@/ui";
import {
  cColumn,
  cardDropId,
  columnDropId,
  columnUsage,
  doneColumn,
  nextDropId,
  parseDropId,
  planDrop,
  slotDropId,
  COLUMN_LABEL,
  type ColumnId,
  type DropPlan,
} from "./board-model";
import { dueLabel } from "./format";

/**
 * Drag activation. Mouse: after 6 px of movement, so clicks still work. Touch:
 * after a 250 ms press (long-press), so an ordinary swipe scrolls the page. Keyboard:
 * Space on a card's handle, arrows to choose where, Space to drop.
 */
export const BOARD_SENSOR_OPTIONS = {
  mouse: { activationConstraint: { distance: 6 } },
  touch: { activationConstraint: { delay: 250, tolerance: 8 } },
} as const;

const POSITIONS: FocusAreaPosition[] = [1, 2, 3];

export type BoardProps = {
  /** Every row of the open week. */
  rows: Item[];
  week: Week;
  /** Read-only: no dragging, ticking or assigning. */
  locked: boolean;
  /** A drop that the rules allow; the parent saves it. */
  onMove: (id: string, move: ItemMove) => void;
  /** A drop the rules block; the parent shows the reason. */
  onBlocked: (message: string) => void;
  onToggleDone: (item: Item, done: boolean) => void;
  onEdit: (item: Item) => void;
  /** Click an empty position to put an item in it. */
  onAssignEmpty: (slot: Slot) => void;
  onRename: (position: FocusAreaPosition, name: string) => void;
};

const meta = (item: Item) =>
  [getOrg(item.org).label, item.due_date ? `due ${dueLabel(item.due_date)}` : null, item.key_result_id ? "KR" : null]
    .filter(Boolean)
    .join(" · ");

const carriedLabel = (item: Item) =>
  item.carried_from !== null ? `Carried · ${item.carried_weeks} ${item.carried_weeks === 1 ? "week" : "weeks"}` : null;

export function Board({ rows, week, locked, onMove, onBlocked, onToggleDone, onEdit, onAssignEmpty, onRename }: BoardProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const kbTarget = useRef<string | null>(null);
  const keyboardDrag = useRef(false);

  const holder = (slot: Slot) => rows.find((r) => r.code === slot);
  const cRows = cColumn(rows);
  const dRows = doneColumn(rows);
  const active = activeId ? rows.find((r) => r.id === activeId) : undefined;

  // Keyboard order: A positions, B positions, each C card, then the C and Done columns.
  const dropOrder: string[] = [
    ...[...BUSINESS_A_SLOTS, ...PERSONAL_A_SLOTS, ...CONNECTION_SLOTS, ...POSITIONS.flatMap((p) => slotsForFocusArea(p))].map(
      slotDropId,
    ),
    ...cRows.map((r) => cardDropId(r.id)),
    columnDropId("C"),
    columnDropId("done"),
  ];

  const sensors = useSensors(
    useSensor(MouseSensor, BOARD_SENSOR_OPTIONS.mouse),
    useSensor(TouchSensor, BOARD_SENSOR_OPTIONS.touch),
    useSensor(KeyboardSensor, {
      coordinateGetter: (event, { context: { droppableRects, droppableContainers } }) => {
        const next = nextDropId(dropOrder, kbTarget.current, event.key);
        if (!next) return undefined;
        event.preventDefault();
        kbTarget.current = next;
        const rect = droppableRects.get(next) ?? droppableContainers.get(next)?.rect.current;
        return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : undefined;
      },
    }),
  );

  /** Pointer: the smallest droppable under the pointer (a position or card beats its column). Keyboard: the chosen one. */
  const collisionDetection: CollisionDetection = ({ droppableContainers, pointerCoordinates, droppableRects }) => {
    if (keyboardDrag.current) {
      const c = droppableContainers.find((d) => String(d.id) === kbTarget.current);
      return c ? [{ id: c.id }] : [];
    }
    if (!pointerCoordinates) return [];
    let best: { id: string | number; area: number } | null = null;
    for (const d of droppableContainers) {
      const r = droppableRects.get(d.id);
      if (!r) continue;
      const inside =
        pointerCoordinates.x >= r.left &&
        pointerCoordinates.x <= r.right &&
        pointerCoordinates.y >= r.top &&
        pointerCoordinates.y <= r.bottom;
      if (!inside) continue;
      const area = r.width * r.height;
      if (!best || area < best.area) best = { id: d.id, area };
    }
    return best ? [{ id: best.id }] : [];
  };

  function startOf(item: Item): string {
    if (item.status === "done") return columnDropId("done");
    return item.code ? slotDropId(item.code) : cardDropId(item.id);
  }

  function onDragStart(e: DragStartEvent) {
    const id = String(e.active.id);
    keyboardDrag.current = typeof KeyboardEvent !== "undefined" && e.activatorEvent instanceof KeyboardEvent;
    const item = rows.find((r) => r.id === id);
    kbTarget.current = item ? startOf(item) : null;
    setActiveId(id);
    setOverId(null);
  }

  function reset() {
    keyboardDrag.current = false;
    kbTarget.current = null;
    setActiveId(null);
    setOverId(null);
  }

  function onDragOver(e: DragOverEvent) {
    setOverId(e.over ? String(e.over.id) : null);
  }

  function onDragEnd(e: DragEndEvent) {
    const id = String(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    reset();
    const plan = planDrop(rows, id, parseDropId(over));
    if (!plan.ok) onBlocked(plan.message);
    else if (plan.move) onMove(id, plan.move);
  }

  const preview: DropPlan | null =
    activeId && overId ? planDrop(rows, activeId, parseDropId(overId)) : null;
  const hintFor = (dropId: string): "ok" | "blocked" | undefined =>
    overId === dropId && preview ? (preview.ok ? "ok" : "blocked") : undefined;

  const tally = (slots: readonly Slot[]) => {
    const held = rows.filter((r) => r.code !== null && slots.includes(r.code));
    return { done: held.filter((r) => r.status === "done").length, total: held.length };
  };

  function lane(slot: Slot) {
    const item = holder(slot);
    return (
      <Lane key={slot} slot={slot} hint={hintFor(slotDropId(slot))}>
        {!item ? (
          locked ? (
            <span className="flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-line px-3 text-sm text-ink-muted">
              <span className="w-8 shrink-0 text-xs font-semibold">{slot}</span>Empty
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onAssignEmpty(slot)}
              aria-label={`${slot}: empty. Assign…`}
              className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-dashed border-line px-3 text-left text-sm text-ink-muted hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span className="w-8 shrink-0 text-xs font-semibold">{slot}</span>Empty
            </button>
          )
        ) : item.status === "done" ? (
          <div
            aria-label={`${slot}: ${item.title} (done)`}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-line bg-ink/5 px-3 text-sm text-ink-muted"
          >
            <span className="w-8 shrink-0 text-xs font-semibold">{slot}</span>
            <span className="line-through">{item.title}</span>
            <Chip>done</Chip>
          </div>
        ) : (
          <Card item={item} badge={slot} locked={locked} onToggleDone={onToggleDone} onEdit={onEdit} />
        )}
      </Lane>
    );
  }

  const group = (id: string, label: string, title: ReactNode, slots: readonly Slot[]) => {
    const t = tally(slots);
    return (
      <div key={id} className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <div className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">{title}</div>
          <span className="shrink-0 text-xs tabular-nums text-ink-muted" aria-label={`${t.done} of ${t.total} done`}>
            {t.done} / {t.total} done
          </span>
        </div>
        <ul aria-label={label} className="flex flex-col gap-2">
          {slots.map(lane)}
        </ul>
      </div>
    );
  };

  const a = columnUsage(rows, "A");
  const b = columnUsage(rows, "B");

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={reset}
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4" data-testid="board">
        <Column id="A" hint={hintFor(columnDropId("A"))} usage={`${a.used} / ${a.capacity} positions used`}>
          {group("a-business", "Professional A1–A2", "Professional (A1–A2)", BUSINESS_A_SLOTS)}
          {group("a-personal", "Personal A3–A4", "Personal (A3–A4)", PERSONAL_A_SLOTS)}
        </Column>

        <Column id="B" hint={hintFor(columnDropId("B"))} usage={`${b.used} / ${b.capacity} positions used`}>
          {group("b-conn", "Connections B1–B5", "Connections (B1–B5)", CONNECTION_SLOTS)}
          {POSITIONS.map((position) => {
            const name = week.focus_areas.find((f) => f.position === position)?.name ?? "";
            return group(
              `b-focus-${position}`,
              `Focus area ${position} positions`,
              <FocusAreaName
                key={`${position}:${name}`}
                position={position}
                name={name}
                readOnly={locked}
                onRename={(n) => onRename(position, n)}
              />,
              slotsForFocusArea(position),
            );
          })}
        </Column>

        <Column id="C" hint={hintFor(columnDropId("C"))} usage={`${cRows.length} ${cRows.length === 1 ? "item" : "items"}`}>
          <ul aria-label="C items" className="flex flex-col gap-2">
            {cRows.map((item) => (
              <CRow key={item.id} item={item} locked={locked} hint={hintFor(cardDropId(item.id))} onToggleDone={onToggleDone} onEdit={onEdit} />
            ))}
          </ul>
          {cRows.length === 0 && (
            <p className="rounded-lg border border-dashed border-line px-3 py-4 text-sm text-ink-muted">
              Nothing here. Items without a position land in this column; drop a card here to unschedule it.
            </p>
          )}
        </Column>

        <Column id="done" hint={hintFor(columnDropId("done"))} usage={`${dRows.length} done`}>
          {dRows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line px-3 py-4 text-sm text-ink-muted">
              Finished items collect here. Drop a card here to mark it done; drag one out to reopen it.
            </p>
          ) : (
            <ul aria-label="Done items" className="flex flex-col gap-2">
              {dRows.map((item) => (
                <Card key={item.id} item={item} badge={item.code ?? "C"} locked={locked} onToggleDone={onToggleDone} onEdit={onEdit} />
              ))}
            </ul>
          )}
        </Column>
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? (
          <div className="rounded-lg border-2 border-accent bg-surface px-3 py-2 text-sm font-medium shadow-sheet">
            {active.title}
            <span className="ml-2 text-xs font-normal text-ink-muted">
              {active.code ?? (active.status === "done" ? "Done" : "C")}
            </span>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

// ---------- pieces ----------

const HINT = {
  ok: "outline-2 outline-accent bg-accent/5",
  blocked: "outline-2 outline-danger bg-danger/5",
} as const;

function Column({
  id,
  usage,
  hint,
  children,
}: {
  id: ColumnId;
  usage: string;
  hint?: "ok" | "blocked";
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: columnDropId(id) });
  const labelId = `col-${id}`;
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={labelId}
      className={`flex min-h-40 flex-col gap-3 rounded-xl border border-line bg-surface/60 p-3 ${hint ? HINT[hint] : ""}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 id={labelId} className="text-sm font-semibold">
          {COLUMN_LABEL[id]}
        </h3>
        <span className="text-xs tabular-nums text-ink-muted">{usage}</span>
      </div>
      {hint === "blocked" && (
        <p role="note" className="text-xs font-medium text-danger">
          Not allowed here
        </p>
      )}
      {children}
    </section>
  );
}

function Lane({ slot, hint, children }: { slot: Slot; hint?: "ok" | "blocked"; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: slotDropId(slot) });
  return (
    <li ref={setNodeRef} data-slot={slot} className={`rounded-lg ${hint ? HINT[hint] : ""}`}>
      {children}
    </li>
  );
}

/** A positioned or done card: draggable by touch (long-press), mouse, or the handle with the keyboard. */
function Card({
  item,
  badge,
  locked,
  onToggleDone,
  onEdit,
}: {
  item: Item;
  badge: string;
  locked: boolean;
  onToggleDone: (item: Item, done: boolean) => void;
  onEdit: (item: Item) => void;
}) {
  const drag = useDraggable({ id: item.id, disabled: locked });
  return (
    <CardShell item={item} badge={badge} locked={locked} drag={drag} onToggleDone={onToggleDone} onEdit={onEdit} />
  );
}

/** A C card: draggable, and also a drop target (dropping on it inserts before it). */
function CRow({
  item,
  locked,
  hint,
  onToggleDone,
  onEdit,
}: {
  item: Item;
  locked: boolean;
  hint?: "ok" | "blocked";
  onToggleDone: (item: Item, done: boolean) => void;
  onEdit: (item: Item) => void;
}) {
  const drag = useDraggable({ id: item.id, disabled: locked });
  const { setNodeRef: setDropRef } = useDroppable({ id: cardDropId(item.id) });
  return (
    <CardShell
      item={item}
      badge="C"
      locked={locked}
      drag={drag}
      dropRef={setDropRef}
      hint={hint}
      onToggleDone={onToggleDone}
      onEdit={onEdit}
    />
  );
}

function CardShell({
  item,
  badge,
  locked,
  drag,
  dropRef,
  hint,
  onToggleDone,
  onEdit,
}: {
  item: Item;
  badge: string;
  locked: boolean;
  drag: ReturnType<typeof useDraggable>;
  dropRef?: (el: HTMLElement | null) => void;
  hint?: "ok" | "blocked";
  onToggleDone: (item: Item, done: boolean) => void;
  onEdit: (item: Item) => void;
}) {
  const { setNodeRef, setActivatorNodeRef, listeners, attributes, isDragging } = drag;
  const done = item.status === "done";
  const carried = carriedLabel(item);
  return (
    <li
      ref={(el) => {
        setNodeRef(el);
        dropRef?.(el);
      }}
      {...listeners}
      aria-label={`${badge}: ${item.title}${done ? " (done)" : ""}`}
      className={`flex select-none items-center gap-1 rounded-lg border border-line bg-surface py-1 pl-1 pr-2 [-webkit-touch-callout:none] ${
        isDragging ? "opacity-40" : ""
      } ${hint ? HINT[hint] : ""}`}
    >
      {locked ? (
        <span className="w-2 shrink-0" />
      ) : (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...listeners}
          {...attributes}
          aria-label={`Pick up ${item.title} from ${badge}`}
          className="flex min-h-11 min-w-9 shrink-0 cursor-grab items-center justify-center rounded-lg text-ink-muted hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent"
        >
          ⠿
        </button>
      )}
      <Checkbox
        label={<span className="sr-only">Mark done: {item.title}</span>}
        checked={done}
        disabled={locked}
        onChange={(e) => onToggleDone(item, e.target.checked)}
      />
      <span className="w-7 shrink-0 text-xs font-semibold text-ink-muted">{badge}</span>
      <span className={`flex min-w-0 flex-1 flex-col py-1 text-sm ${done ? "line-through opacity-60" : ""}`}>
        <span className="break-words font-medium">{item.title}</span>
        {item.sub && <span className="text-xs text-ink-muted">{item.sub}</span>}
        <span className="text-xs text-ink-muted">{meta(item)}</span>
      </span>
      {carried && <Chip className="shrink-0">{carried}</Chip>}
      {!locked && (
        <Button variant="ghost" onClick={() => onEdit(item)} aria-label={`Edit: ${item.title}`}>
          Edit
        </Button>
      )}
    </li>
  );
}

function FocusAreaName({
  position,
  name,
  readOnly,
  onRename,
}: {
  position: FocusAreaPosition;
  name: string;
  readOnly: boolean;
  onRename: (name: string) => void;
}) {
  const [value, setValue] = useState(name);
  function commit() {
    if (value.trim() !== name) onRename(value.trim());
  }
  return (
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
        readOnly={readOnly}
        placeholder={`Focus area ${position}`}
        aria-label={`Focus area ${position} name`}
        maxLength={80}
        className="min-h-11 w-full rounded-lg border border-transparent bg-transparent px-2 text-sm font-semibold normal-case tracking-normal text-ink hover:border-line focus:border-accent focus:outline-none"
      />
    </form>
  );
}
