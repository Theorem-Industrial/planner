"use client";

import { createContext, Fragment, useContext, useRef, useState, type ReactNode } from "react";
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
import { categoryLabel, type CategoryDef } from "@planner/domain/categories";
import { slotsForFocusArea, BUSINESS_A_SLOTS, PERSONAL_A_SLOTS, CONNECTION_SLOTS, FOCUS_SLOTS } from "@planner/domain/slots";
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
import { InlineFields, type InlinePatch } from "./inline-fields";
import { toneClass } from "./stage-tone";
import { boardColumnOf } from "@planner/domain/stages";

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
  /** The subcategory list (retired ones included), for chips, the filter and grouping. */
  categories: CategoryDef[];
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
  /** A change made right on a card (status, due date, category, subcategory); the parent saves it. */
  onPatch?: (item: Item, patch: InlinePatch) => void;
};

/** What a card needs to edit itself in place. Absent: cards show read-only text instead. */
type InlineCtx = {
  categories: readonly CategoryDef[];
  locked: boolean;
  onPatch: (item: Item, patch: InlinePatch) => void;
  onEdit: (item: Item) => void;
  onMessage: (message: string) => void;
};
const Inline = createContext<InlineCtx | null>(null);

const meta = (item: Item) =>
  [getOrg(item.org).label, item.due_date ? `due ${dueLabel(item.due_date)}` : null, item.key_result_id ? "KR" : null]
    .filter(Boolean)
    .join(" · ");

const carriedLabel = (item: Item) =>
  item.carried_from !== null ? `Carried · ${item.carried_weeks} ${item.carried_weeks === 1 ? "week" : "weeks"}` : null;

export function Board({ rows, week, categories, locked, onMove, onBlocked, onToggleDone, onEdit, onAssignEmpty, onRename, onPatch }: BoardProps) {
  /** "" = every card; "none" = cards without a subcategory; otherwise a subcategory id. Dims the rest, so positions never move. */
  const [filter, setFilter] = useState("");
  const [groupBy, setGroupBy] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const kbTarget = useRef<string | null>(null);
  const keyboardDrag = useRef(false);

  const holder = (slot: Slot) => rows.find((r) => r.code === slot);
  const cRows = displayOrder(cColumn(rows), categories, groupBy);
  const dRows = displayOrder(doneColumn(rows), categories, groupBy);
  const dimmed = (item: Item) => filter !== "" && (filter === "none" ? item.category !== null : item.category !== filter);
  const usedRetired = categories.filter((c) => c.retired && rows.some((r) => r.category === c.id));
  const filterChoices = [...categories.filter((c) => !c.retired), ...usedRetired];
  const active = activeId ? rows.find((r) => r.id === activeId) : undefined;

  // Keyboard order: A positions, B positions, each C card, then the C and Done columns.
  const dropOrder: string[] = [
    ...[...BUSINESS_A_SLOTS, ...PERSONAL_A_SLOTS, ...CONNECTION_SLOTS, ...FOCUS_SLOTS].map(slotDropId),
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

  function lane(slot: Slot, compact = false) {
    const item = holder(slot);
    return (
      <Lane
        key={slot}
        slot={slot}
        hint={hintFor(slotDropId(slot))}
        label={item && item.status !== "done" ? `${slot}: ${item.title}` : undefined}
      >
        {!item ? (
          locked ? (
            <span className={`flex items-center gap-2 rounded-lg border border-dashed border-line px-2 text-sm text-ink-muted ${compact ? "min-h-20 flex-col justify-center" : "min-h-11"}`}>
              Empty
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onAssignEmpty(slot)}
              aria-label={`${slot}: empty. Assign…`}
              className={`flex w-full items-center gap-2 rounded-lg border border-dashed border-line px-2 text-left text-sm text-ink-muted hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent ${compact ? "min-h-20 flex-col justify-center" : "min-h-11"}`}
            >
              Empty
            </button>
          )
        ) : item.status === "done" ? (
          <div
            aria-label={`${slot}: ${item.title} (done)`}
            className={`flex gap-2 rounded-lg border ${toneClass(item)} px-2 text-sm text-ink-muted ${compact ? "min-h-20 flex-col justify-center py-1" : "min-h-11 items-center"}`}
          >
            <span className="break-words line-through">{item.title}</span>
            <Chip>done</Chip>
          </div>
        ) : (
          <Card item={item} badge={slot} locked={locked} compact={compact} categories={categories} dim={dimmed(item)} onToggleDone={onToggleDone} onEdit={onEdit} as="div" />
        )}
      </Lane>
    );
  }

  const tallyHead = (t: { done: number; total: number }) => (
    <span className="shrink-0 text-xs tabular-nums text-ink-muted" aria-label={`${t.done} of ${t.total} done`}>
      {t.done} / {t.total} done
    </span>
  );


  /** A list of cards, with a heading between groups when grouping is on. */
  const cardList = (list: Item[], render: (item: Item) => ReactNode, label: string) => (
    <ul aria-label={label} className="flex flex-col gap-2">
      {list.map((item, i) => {
        const key = groupKey(item, categories);
        const heading = groupBy && (i === 0 || groupKey(list[i - 1]!, categories) !== key);
        return (
          <Fragment key={item.id}>
            {heading && (
              <li role="presentation" className="pt-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                {item.category === null ? "No subcategory" : (categoryLabel(categories, item.category) ?? item.category)}
              </li>
            )}
            {render(item)}
          </Fragment>
        );
      })}
    </ul>
  );

  const a = columnUsage(rows, "A");

  return (
    <Inline.Provider value={onPatch ? { categories, locked, onPatch, onEdit, onMessage: onBlocked } : null}>
    <DndContext
      id="priority-plan"
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={reset}
    >
      <div role="group" aria-label="Board view" className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-ink-muted">
          Subcategory
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="min-h-11 rounded-md border border-line bg-surface px-3 text-sm text-ink"
          >
            <option value="">All</option>
            <option value="none">None</option>
            {filterChoices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
                {c.retired ? " (retired)" : ""}
              </option>
            ))}
          </select>
        </label>
        <Checkbox
          label="Group Everything Else and Done by subcategory"
          checked={groupBy}
          onChange={(e) => setGroupBy(e.target.checked)}
        />
        {filter !== "" && <span className="text-xs text-ink-muted">Cards outside the filter are dimmed; nothing moves.</span>}
      </div>
      {/* Top to bottom: A (professional | personal), then B, then C beside Done. */}
      <div className="flex flex-col gap-4" data-testid="board">
        {/* Top Priorities: two separate boxes side by side, like Focus Areas. */}
        <section aria-labelledby="col-A" className="flex min-w-0 flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2 px-1">
            <h3 id="col-A" className="text-sm font-semibold">
              Top Priorities
            </h3>
            <span className="text-xs tabular-nums text-ink-muted">
              {a.used} / {a.capacity} spots used
            </span>
          </div>
          <p className="px-1 text-[13px] text-ink-muted">Would I be embarrassed to share the top 2 business A&apos;s with my board?</p>
          <div className="grid min-w-0 gap-3 md:grid-cols-2">
            {(
              [
                ["a-business", "Professional", BUSINESS_A_SLOTS],
                ["a-personal", "Personal", PERSONAL_A_SLOTS],
              ] as const
            ).map(([id, name, slots]) => (
              <section key={id} aria-label={`${name} Top Priorities`} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{name}</span>
                  {tallyHead(tally(slots))}
                </div>
                <ul aria-label={name} className="flex min-w-0 flex-col gap-2">
                  {slots.map((slot) => lane(slot))}
                </ul>
              </section>
            ))}
          </div>
        </section>

        <Column
          id="B"
          title="Most Important Connections"
          hint={hintFor(columnDropId("B"))}
          usage={`${tally(CONNECTION_SLOTS).total} / ${CONNECTION_SLOTS.length} spots used`}
        >
          <ul aria-label="Connections" className="flex flex-col gap-2">
            {CONNECTION_SLOTS.map((slot) => lane(slot))}
          </ul>
        </Column>

        {/* Focus Areas: three separate boxes side by side, one column each, ranked top to bottom. */}
        <section aria-labelledby="focus-areas" className="flex min-w-0 flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2 px-1">
            <h3 id="focus-areas" className="text-sm font-semibold">
              Focus Areas
            </h3>
            <span className="text-xs tabular-nums text-ink-muted">
              {tally(FOCUS_SLOTS).total} / {FOCUS_SLOTS.length} spots used
            </span>
          </div>
          <div className="grid min-w-0 gap-3 md:grid-cols-3">
            {POSITIONS.map((position) => {
              const name = week.focus_areas.find((f) => f.position === position)?.name ?? "";
              const slots = slotsForFocusArea(position);
              return (
                <section
                  key={position}
                  aria-label={name ? `Focus Area ${position}: ${name}` : `Focus Area ${position}`}
                  className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface/60 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <FocusAreaName
                      key={`${position}:${name}`}
                      position={position}
                      name={name}
                      readOnly={locked}
                      onRename={(n) => onRename(position, n)}
                    />
                    {tallyHead(tally(slots))}
                  </div>
                  <ul aria-label={`Focus Area ${position} spots`} className="flex min-w-0 flex-col gap-2">
                    {slots.map((slot) => lane(slot))}
                  </ul>
                </section>
              );
            })}
          </div>
        </section>

        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Column id="C" hint={hintFor(columnDropId("C"))} usage={`${cRows.length} ${cRows.length === 1 ? "item" : "items"}`}>
          {cardList(
            cRows,
            (item) => (
              <CRow
                key={item.id}
                item={item}
                locked={locked}
                categories={categories}
                dim={dimmed(item)}
                hint={hintFor(cardDropId(item.id))}
                onToggleDone={onToggleDone}
                onEdit={onEdit}
              />
            ),
            "C items",
          )}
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
            cardList(
              dRows,
              (item) => (
                <Card key={item.id} item={item} badge={item.code ?? "C"} locked={locked} categories={categories} dim={dimmed(item)} onToggleDone={onToggleDone} onEdit={onEdit} />
              ),
              "Done items",
            )
          )}
        </Column>
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? (
          <div className="rounded-lg border-2 border-accent bg-surface px-3 py-2 text-sm font-medium shadow-sheet">
            {active.title}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
    </Inline.Provider>
  );
}

// ---------- grouping ----------

/** Position of a subcategory in the settings list (unknown ids after it); no subcategory sorts last. */
function groupKey(item: Item, categories: readonly CategoryDef[]): string {
  if (item.category === null) return "~none";
  const i = categories.findIndex((c) => c.id === item.category);
  return i < 0 ? `~~${item.category}` : String(i).padStart(4, "0");
}

/** With grouping on, cards are ordered by subcategory (stable inside a group, so rank order holds). */
function displayOrder(list: Item[], categories: readonly CategoryDef[], groupBy: boolean): Item[] {
  if (!groupBy) return list;
  return list
    .map((item, i) => ({ item, i, key: groupKey(item, categories) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.i - b.i))
    .map((x) => x.item);
}

// ---------- pieces ----------

const HINT = {
  ok: "outline-2 outline-accent bg-accent/5",
  blocked: "outline-2 outline-danger bg-danger/5",
} as const;

function Column({
  id,
  title,
  boxKey,
  droppable = true,
  usage,
  hint,
  note,
  children,
}: {
  id: ColumnId;
  /** Heading; defaults to the column's label. */
  title?: string;
  /** Distinguishes a second box of the same column (B is split into two boxes). */
  boxKey?: string;
  /** Whether dropping on the box itself (not a spot in it) places the card in the column's next open spot. */
  droppable?: boolean;
  usage: string;
  /** A line straight under the heading (the weekly board check on Top Priorities). */
  note?: string;
  hint?: "ok" | "blocked";
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: boxKey ? `${columnDropId(id)}:${boxKey}` : columnDropId(id), disabled: !droppable });
  const labelId = boxKey ? `col-${id}-${boxKey}` : `col-${id}`;
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={labelId}
      className={`relative flex min-h-40 min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface/60 p-3 ${hint ? HINT[hint] : ""}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 id={labelId} className="text-sm font-semibold">
          {title ?? COLUMN_LABEL[id]}
        </h3>
        <span className="text-xs tabular-nums text-ink-muted">{usage}</span>
      </div>
      {note && <p className="-mt-2 text-[13px] text-ink-muted">{note}</p>}
      {hint === "blocked" && (
        // Overlaid, not in the flow: a note that pushes the cards down makes them jump under the pointer mid-drag.
        <p role="note" className="pointer-events-none absolute right-3 top-9 rounded bg-surface px-1.5 text-xs font-medium text-danger shadow-sheet">
          Not allowed here
        </p>
      )}
      {children}
    </section>
  );
}

function Lane({ slot, hint, label, children }: { slot: Slot; hint?: "ok" | "blocked"; label?: string; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: slotDropId(slot) });
  return (
    <li ref={setNodeRef} data-slot={slot} aria-label={label} className={`rounded-lg ${hint ? HINT[hint] : ""}`}>
      {children}
    </li>
  );
}

type CardProps = {
  item: Item;
  badge: string;
  locked: boolean;
  /** A narrow cell of the focus grid: the card stacks its parts. */
  compact?: boolean;
  categories: CategoryDef[];
  /** Outside the current subcategory filter. */
  dim?: boolean;
  /** A card inside a position's <li> renders as a <div> (no <li> inside an <li>). */
  as?: "li" | "div";
  onToggleDone: (item: Item, done: boolean) => void;
  onEdit: (item: Item) => void;
};

/** A positioned or done card: draggable by touch (long-press), mouse, or the handle with the keyboard. */
function Card(props: CardProps) {
  const drag = useDraggable({ id: props.item.id, disabled: props.locked });
  return <CardShell {...props} drag={drag} />;
}

/** A C card: draggable, and also a drop target (dropping on it inserts before it). */
function CRow({ hint, ...props }: Omit<CardProps, "badge"> & { hint?: "ok" | "blocked" }) {
  const drag = useDraggable({ id: props.item.id, disabled: props.locked });
  const { setNodeRef: setDropRef } = useDroppable({ id: cardDropId(props.item.id) });
  return <CardShell {...props} badge="C" drag={drag} dropRef={setDropRef} hint={hint} />;
}

function CardShell({
  as: Tag = "li",
  item,
  badge,
  locked,
  compact = false,
  categories,
  dim = false,
  drag,
  dropRef,
  hint,
  onToggleDone,
  onEdit,
}: CardProps & {
  drag: ReturnType<typeof useDraggable>;
  dropRef?: (el: HTMLElement | null) => void;
  hint?: "ok" | "blocked";
}) {
  const { setNodeRef, setActivatorNodeRef, listeners, attributes, isDragging } = drag;
  const inline = useContext(Inline);
  const done = item.status === "done";
  const carried = carriedLabel(item);
  const def = item.category === null ? null : categories.find((c) => c.id === item.category);
  const subcategory =
    item.category === null ? null : `${def?.label ?? item.category}${def?.retired ? " (retired)" : ""}`;
  const handle = locked ? null : (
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
  );
  const checkbox = (
    <Checkbox
      label={<span className="sr-only">Mark done: {item.title}</span>}
      checked={done}
      disabled={locked}
      onChange={(e) => onToggleDone(item, e.target.checked)}
    />
  );
  const body = (
    <span className={`flex min-w-0 flex-1 flex-col py-1 text-sm ${done ? "line-through opacity-60" : ""}`}>
      <span className="break-words font-medium">{item.title}</span>
      {item.sub && <span className="break-words text-xs text-ink-muted">{item.sub}</span>}
      {inline ? (
        item.key_result_id && <span className="text-xs text-ink-muted">KR</span>
      ) : (
        <span className="text-xs text-ink-muted">{meta(item)}</span>
      )}
    </span>
  );
  const chips = (
    <>
      {subcategory && !inline && <Chip className="shrink-0" data-testid="subcategory-chip">{subcategory}</Chip>}
      {carried && <Chip className="shrink-0">{carried}</Chip>}
    </>
  );
  const fields = inline ? (
    <InlineFields
      item={item}
      categories={inline.categories}
      locked={inline.locked || locked}
      onPatch={inline.onPatch}
      onMessage={inline.onMessage}
    />
  ) : null;
  const edit = locked ? null : (
    <Button variant="ghost" onClick={() => onEdit(item)} aria-label={`Edit: ${item.title}`}>
      Edit
    </Button>
  );
  return (
    <Tag
      ref={(el: HTMLElement | null) => {
        setNodeRef(el);
        dropRef?.(el);
      }}
      {...listeners}
      aria-label={Tag === "li" ? `${badge}: ${item.title}${done ? " (done)" : ""}` : undefined}
      data-tone={boardColumnOf(item) ?? "todo"}
      className={`select-none rounded-lg border ${toneClass(item)} [-webkit-touch-callout:none] ${
        compact ? "flex min-h-20 flex-col gap-1 p-1" : "flex flex-col gap-1 py-1 pl-1 pr-2"
      } ${isDragging ? "opacity-40" : ""} ${dim ? "opacity-40" : ""} ${hint ? HINT[hint] : ""}`}
    >
      {compact ? (
        <>
          <div className="flex items-center justify-between">
            {handle ?? <span className="w-2" />}
            {checkbox}
          </div>
          {body}
          <div className="flex flex-wrap items-center gap-1">{chips}</div>
          {fields}
          {edit}
        </>
      ) : (
        <>
          <div className="flex items-center gap-1">
            {handle ?? <span className="w-2 shrink-0" />}
            {checkbox}
            {body}
            {chips}
            {edit}
          </div>
          {fields && <div className="pl-11">{fields}</div>}
        </>
      )}
    </Tag>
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
        placeholder={`Focus Area ${position}`}
        aria-label={`Focus Area ${position} name`}
        maxLength={80}
        className="min-h-11 w-full rounded-lg border border-transparent bg-transparent px-2 text-sm font-semibold normal-case tracking-normal text-ink hover:border-line focus:border-accent focus:outline-none"
      />
    </form>
  );
}
