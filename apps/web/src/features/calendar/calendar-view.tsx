"use client";

import { useRef, useState, useTransition, type LiHTMLAttributes, type ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import type { CategoryDef } from "@planner/domain/categories";
import { compareDates, weekDays, sundayOf, type IsoDate } from "@planner/domain/dates";
import { getOrg, ORGS } from "@planner/domain/orgs";
import type { Item, ItemEvent, Week } from "@planner/domain/types";
import type { ItemMove } from "@planner/domain/week";
import { ItemDetail, type KeyResultOption } from "@/features/items/item-detail";
import { moveItemAction, type WeekActionOutcome } from "@/features/week/actions";
import { BOARD_SENSOR_OPTIONS } from "@/features/week/board";
import { nextDropId } from "@/features/week/board-model";
import { rangeLabel, shortDay } from "@/features/week/format";
import { ORG_STYLE } from "@/ui/org-style";
import { updateItemAction, type ItemUpdateOutcome } from "@/features/items/actions";
import { toneClass } from "@/features/week/stage-tone";
import { boardColumnOf } from "@planner/domain/stages";
import { Button, SegmentedControl } from "@/ui";
import { calendarItems, dayDropId, itemsOn, monthGrid, planCalendarDrop, plannedNewDate, shift, type CalendarMode } from "./calendar-model";

export type CalendarViewProps = {
  /** Every item (the view picks the dated, current, non-dropped ones). */
  items: Item[];
  weeks: Week[];
  today: IsoDate;
  initialMode?: CalendarMode;
  initialAnchor?: IsoDate;
  events?: Record<string, ItemEvent[]>;
  categories?: CategoryDef[];
  keyResults?: KeyResultOption[];
  onMove?: (input: { sunday: string; id: string } & ItemMove) => Promise<WeekActionOutcome>;
  /** Saves a due-date change when a card is dragged to another day. */
  onUpdateItem?: (id: string, patch: { due_date: string }) => Promise<ItemUpdateOutcome>;
};

const MODES: { id: CalendarMode; label: string }[] = [
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
  { id: "day", label: "Day" },
];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_CHIPS = 3;

const chipId = (id: string) => `cal:${id}`;

/**
 * A day's items with a line under the A items and a line under the B items (Nick, 2026-11-29),
 * so each tier stands apart. A line only appears when something follows that tier.
 */
function withDivider(list: readonly Item[], render: (item: Item) => ReactNode): ReactNode[] {
  const tier = (it: Item) => (it.code === null ? "C" : it.code.charAt(0));
  const out: ReactNode[] = [];
  list.forEach((it, i) => {
    out.push(render(it));
    const next = list[i + 1];
    if (next && tier(it) !== "C" && tier(next) !== tier(it)) {
      out.push(
        <li key={`divider-${tier(it)}`} role="presentation" aria-hidden="true" data-testid={`divider-${tier(it)}`}
          // Under A: bold, full-strength ink (black; white in dark mode). Under B: the light line.
          className={tier(it) === "A" ? "my-1 h-1 rounded-full bg-ink" : "my-1 h-0.5 rounded-full bg-ink/30"}
        />,
      );
    }
  });
  return out;
}

/** Calendar (DIRECTIVES §3b): month, week and day views of items with a due date. */
export function CalendarView({
  items: initialItems,
  weeks,
  today,
  initialMode = "week",
  initialAnchor,
  events = {},
  categories = [],
  keyResults = [],
  onMove = moveItemAction,
  onUpdateItem = updateItemAction,
}: CalendarViewProps) {
  const [items, setItems] = useState(initialItems);
  // A refresh from the server (e.g. after quick add) brings new items in.
  const [serverItems, setServerItems] = useState(initialItems);
  if (serverItems !== initialItems) {
    setServerItems(initialItems);
    setItems(initialItems);
  }
  const [mode, setMode] = useState<CalendarMode>(initialMode);
  const [anchor, setAnchor] = useState<IsoDate>(initialAnchor ?? today);
  const [editing, setEditing] = useState<Item | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const shown = calendarItems(items);

  const title =
    mode === "month"
      ? `${MONTHS[Number(anchor.slice(5, 7)) - 1]} ${anchor.slice(0, 4)}`
      : mode === "week"
        ? rangeLabel(sundayOf(anchor))
        : `${WEEKDAYS[weekDays(sundayOf(anchor)).indexOf(anchor)]} ${shortDay(anchor)}`;

  /** Dragged to another day: the due date becomes that day (the card keeps its priority). */
  function moveToDay(id: string, date: IsoDate) {
    const before = items.find((i) => i.id === id);
    if (!before || before.due_date === date) return;
    setMessage(null);
    setItems((all) => all.map((i) => (i.id === id ? { ...i, due_date: date } : i))); // shows at once
    startTransition(async () => {
      try {
        const outcome = await onUpdateItem(id, { due_date: date });
        if (!outcome.ok) {
          setItems((all) => all.map((i) => (i.id === id ? before : i)));
          return setMessage(outcome.message);
        }
        setItems((all) => all.map((i) => (i.id === id ? outcome.item : i)));
      } catch {
        setItems((all) => all.map((i) => (i.id === id ? before : i)));
        setMessage("Could not save that change.");
      }
    });
  }

  function reorder(id: string, overId: string | null) {
    // Dropped on another day (its cell or one of its cards): that day becomes the due date.
    const date = plannedNewDate(items, id, overId);
    if (date) return moveToDay(id, date);
    if (overId?.startsWith("day:")) return; // its own day: nothing to do
    const plan = planCalendarDrop(items, weeks, id, overId, today);
    if (!plan.ok) return setMessage(plan.message);
    if (!plan.move) return;
    setMessage(null);
    const move = plan.move;
    startTransition(async () => {
      try {
        const outcome = await onMove({ sunday: plan.sunday, id, ...move });
        if (!outcome.ok) return setMessage(outcome.message);
        const fresh = new Map((outcome.items ?? []).map((i) => [i.id, i]));
        setItems((all) => all.map((i) => fresh.get(i.id) ?? i));
      } catch {
        setMessage("Could not save that change.");
      }
    });
  }

  const openDay = (date: IsoDate) => {
    setAnchor(date);
    setMode("day");
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button variant="ghost" aria-label={`Previous ${mode}`} onClick={() => setAnchor((a) => shift(mode, a, -1))}>
            ‹
          </Button>
          <h3 className="min-w-40 text-center text-lg font-semibold" aria-live="polite" data-testid="calendar-title">
            {title}
          </h3>
          <Button variant="ghost" aria-label={`Next ${mode}`} onClick={() => setAnchor((a) => shift(mode, a, 1))}>
            ›
          </Button>
          <Button variant="secondary" onClick={() => setAnchor(today)}>
            Today
          </Button>
        </div>
        <SegmentedControl label="Calendar view" value={mode} onChange={setMode} segments={MODES} className="w-full sm:w-fit" stretch />
      </div>

      <Legend />

      {message && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {message}
        </p>
      )}

      {mode === "month" && (
        <Reorderable items={shown} weeks={weeks} today={today} onDrop={reorder} onOpen={setEditing}>
          {(chip) => <MonthGrid anchor={anchor} today={today} items={shown} chip={chip} onOpenDay={openDay} />}
        </Reorderable>
      )}
      {mode === "week" && (
        <Reorderable items={shown} weeks={weeks} today={today} onDrop={reorder} onOpen={setEditing}>
          {(chip) => (
            <div className="pb-2 md:overflow-x-auto">
              {/* iPhone: a vertical list of days (like Calendar's list view); desktop: seven columns. */}
              <ol aria-label="Week" className="grid grid-cols-1 gap-2 md:min-w-[56rem] md:grid-cols-7">
                {weekDays(sundayOf(anchor)).map((date, i) => (
                  <DayZone
                    key={date}
                    date={date}
                    aria-label={`${WEEKDAYS[i]} ${shortDay(date)}`}
                    aria-current={date === today ? "date" : undefined}
                    className={`flex flex-col gap-1 rounded-xl p-2 md:min-h-48 md:gap-2 ${date === today ? "bg-accent/[0.07] ring-1 ring-accent/40" : "bg-ink/[0.035]"}`}
                  >
                    <button
                      type="button"
                      onClick={() => openDay(date)}
                      className="flex min-h-11 items-baseline gap-1 rounded-md px-1 text-left text-sm font-semibold hover:bg-canvas"
                    >
                      {WEEKDAYS[i]} <span className="text-ink-muted">{shortDay(date)}</span>
                      {date === today && <span className="ml-auto text-xs font-semibold text-accent">Today</span>}
                    </button>
                    <ul className="flex flex-col gap-1">{withDivider(itemsOn(shown, date), (it) => chip(it, false))}</ul>
                  </DayZone>
                ))}
              </ol>
            </div>
          )}
        </Reorderable>
      )}
      {mode === "day" && (
        <Reorderable items={shown} weeks={weeks} today={today} onDrop={reorder} onOpen={setEditing}>
          {(chip) => {
            const list = itemsOn(shown, anchor);
            return (
              <section
                aria-label={`Items due ${shortDay(anchor)}`}
                className={`flex flex-col gap-2 rounded-xl border p-3 ${anchor === today ? "border-accent bg-accent/5" : "border-line bg-surface/60"}`}
              >
                {list.length === 0 ? (
                  <p className="text-sm text-ink-muted">Nothing due this day.</p>
                ) : (
                  <ul className="flex flex-col gap-2">{withDivider(list, (it) => chip(it, true))}</ul>
                )}
              </section>
            );
          }}
        </Reorderable>
      )}

      {editing && (
        <ItemDetail
          key={editing.id}
          item={editing}
          events={events[editing.id] ?? []}
          categories={categories}
          keyResults={keyResults}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setItems((all) => all.map((i) => (i.id === saved.id ? saved : i)));
            setEditing(saved);
          }}
          onDeleted={(id) => setItems((all) => all.filter((i) => i.id !== id))}
        />
      )}
    </div>
  );
}

// ---------- pieces ----------

function ChipLabel({ item, full }: { item: Item; full: boolean }) {
  const done = item.status === "done";
  return (
    <span className={`flex min-w-0 flex-1 items-center gap-1.5 ${done ? "line-through opacity-50" : ""}`}>
      <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-sm ${ORG_STYLE[item.org].dot}`} />
      <span className="shrink-0 text-xs font-semibold text-ink-muted">{(item.code ?? "C").charAt(0)}</span>
      <span className={full ? "break-words" : "truncate"}>{item.title}</span>
    </span>
  );
}

function Chip({ item, full, handle, onOpen }: { item: Item; full: boolean; handle?: ReactNode; onOpen: (item: Item) => void }) {
  const done = item.status === "done";
  const label = `${item.code ?? "C"} ${item.title}, ${getOrg(item.org).label}${done ? ", done" : ""}`;
  return (
    <div className="flex items-center gap-1">
      {handle}
      <button
        type="button"
        onClick={() => onOpen(item)}
        aria-label={label}
        data-tone={boardColumnOf(item) ?? "todo"}
        className={`flex min-h-11 min-w-0 flex-1 items-center rounded-md border ${toneClass(item)} px-2 text-left text-sm hover:brightness-95 focus-visible:outline-2 focus-visible:outline-accent ${full ? "py-2" : ""}`}
      >
        <ChipLabel item={item} full={full} />
        {full && (
          <span className="ml-2 shrink-0 text-xs text-ink-muted">
            {getOrg(item.org).label}
            {item.delegated_to ? ` · with ${item.delegated_to}` : ""}
          </span>
        )}
      </button>
    </div>
  );
}

function MonthGrid({
  anchor: a,
  today: t,
  items: list,
  chip,
  onOpenDay,
}: {
  anchor: IsoDate;
  today: IsoDate;
  items: Item[];
  /** A draggable chip (from Reorderable), so cards can be dragged to another day. */
  chip: (item: Item, full: boolean) => ReactNode;
  onOpenDay: (d: IsoDate) => void;
}) {
  const month = a.slice(0, 7);
  return (
    <div className="pb-2">
      <div className="grid grid-cols-7 gap-1 pb-1 text-center text-xs font-semibold text-ink-muted" aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <ol aria-label="Month" className="grid grid-cols-7 gap-1">
        {monthGrid(a)
          .flat()
          .map((date) => {
            const day = itemsOn(list, date);
            const inMonth = date.startsWith(month);
            return (
              <DayZone
                key={date}
                date={date}
                aria-label={shortDay(date)}
                aria-current={date === t ? "date" : undefined}
                className={`flex min-w-0 flex-col gap-1 rounded-lg p-0.5 md:min-h-28 md:p-1 ${
                  date === t ? "bg-accent/[0.07] ring-1 ring-accent/40" : ""
                } ${inMonth ? "md:bg-surface md:ring-1 md:ring-line" : "opacity-50"}`}
              >
                <button
                  type="button"
                  onClick={() => onOpenDay(date)}
                  aria-label={`Open ${shortDay(date)}`}
                  className="flex min-h-11 w-full flex-col items-center justify-start gap-1 rounded-md pt-1 text-[13px] font-semibold hover:bg-canvas md:min-h-8 md:w-auto md:items-start md:self-start md:px-1 md:pt-0 md:text-xs"
                >
                  <span className={date === t ? "text-accent" : ""}>{Number(date.slice(8, 10))}</span>
                  {/* iPhone: one dot per item in its category color; tap the day to list them by name. */}
                  <span aria-hidden="true" className="flex h-1.5 gap-0.5 md:hidden">
                    {day.slice(0, 4).map((it) => (
                      <span key={it.id} className={`size-1.5 rounded-full ${ORG_STYLE[it.org].dot} ${it.status === "done" ? "opacity-40" : ""}`} />
                    ))}
                  </span>
                </button>
                <ul className="hidden flex-col gap-1 md:flex">
                  {withDivider(day.slice(0, MONTH_CHIPS), (it) => chip(it, false))}
                </ul>
                {day.length > MONTH_CHIPS && (
                  <button
                    type="button"
                    onClick={() => onOpenDay(date)}
                    className="hidden min-h-8 rounded px-1 text-left text-xs text-ink-muted hover:bg-canvas md:block"
                  >
                    +{day.length - MONTH_CHIPS} more
                  </button>
                )}
              </DayZone>
            );
          })}
      </ol>
    </div>
  );
}

/** Week and day views: chips can be dragged onto another chip of the same day to reorder. */
function Reorderable({
  items: list,
  weeks,
  today,
  onDrop,
  onOpen,
  children,
}: {
  items: Item[];
  weeks: Week[];
  today: IsoDate;
  onDrop: (id: string, overId: string | null) => void;
  onOpen: (item: Item) => void;
  children: (chip: (item: Item, full: boolean) => ReactNode) => ReactNode;
}) {
  const kbTarget = useRef<string | null>(null);
  const keyboardDrag = useRef(false);
  /** The day of the chip being dragged: keyboard arrows move between that day's chips. Read when a key is pressed. */
  const activeDay = useRef<string | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, BOARD_SENSOR_OPTIONS.mouse),
    useSensor(TouchSensor, BOARD_SENSOR_OPTIONS.touch),
    useSensor(KeyboardSensor, {
      coordinateGetter: (event, { context: { droppableRects, droppableContainers } }) => {
        const order = activeDay.current ? itemsOn(list, activeDay.current).map((i) => chipId(i.id)) : [];
        const next = nextDropId(order, kbTarget.current, event.key);
        if (!next) return undefined;
        event.preventDefault();
        kbTarget.current = next;
        const rect = droppableRects.get(next) ?? droppableContainers.get(next)?.rect.current;
        return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : undefined;
      },
    }),
  );
  const collision: CollisionDetection = ({ droppableContainers, pointerCoordinates, droppableRects }) => {
    if (keyboardDrag.current) {
      const c = droppableContainers.find((d) => String(d.id) === kbTarget.current);
      return c ? [{ id: c.id }] : [];
    }
    if (!pointerCoordinates) return [];
    // The smallest droppable under the pointer: a card beats the day it sits in.
    let best: { id: string | number; area: number } | null = null;
    for (const d of droppableContainers) {
      const r = droppableRects.get(d.id);
      if (!r) continue;
      const { x, y } = pointerCoordinates;
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const area = r.width * r.height;
      if (!best || area < best.area) best = { id: d.id, area };
    }
    return best ? [{ id: best.id }] : [];
  };
  function onStart(e: DragStartEvent) {
    const id = String(e.active.id);
    keyboardDrag.current = typeof KeyboardEvent !== "undefined" && e.activatorEvent instanceof KeyboardEvent;
    kbTarget.current = chipId(id);
    activeDay.current = list.find((i) => i.id === id)?.due_date ?? null;
  }
  function onEnd(e: DragEndEvent) {
    const over = e.over ? String(e.over.id).replace(/^cal:/, "") : null;
    keyboardDrag.current = false;
    kbTarget.current = null;
    activeDay.current = null;
    onDrop(String(e.active.id), over);
  }
  return (
    <DndContext
      id="calendar" sensors={sensors} collisionDetection={collision} onDragStart={onStart} onDragEnd={onEnd} onDragCancel={() => (activeDay.current = null)}>
      {children((item, full) => (
        <DraggableChip key={item.id} item={item} full={full} weeks={weeks} today={today} onOpen={onOpen} />
      ))}
    </DndContext>
  );
}

function DraggableChip({
  item,
  full,
  weeks,
  today,
  onOpen,
}: {
  item: Item;
  full: boolean;
  weeks: Week[];
  today: IsoDate;
  onOpen: (item: Item) => void;
}) {
  const ended = (() => {
    // Only cards of an ended week are fixed; a card with no week yet can still be dragged to a new day.
    const w = weeks.find((x) => x.id === item.week_id);
    return w !== undefined && compareDates(w.end_date, today) < 0;
  })();
  const { setNodeRef, setActivatorNodeRef, listeners, attributes, isDragging } = useDraggable({ id: item.id, disabled: ended });
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: chipId(item.id) });
  const handle = ended ? (
    <span className="w-6 shrink-0" />
  ) : (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...listeners}
      {...attributes}
      aria-label={`Reorder ${item.title}`}
      className="flex min-h-11 w-6 shrink-0 cursor-grab items-center justify-center rounded text-ink-muted hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent"
    >
      ⠿
    </button>
  );
  return (
    <li
      ref={(el) => {
        setNodeRef(el);
        setDropRef(el);
      }}
      className={`[-webkit-touch-callout:none] ${isDragging ? "opacity-40" : ""} ${isOver ? "rounded-md outline-2 outline-accent" : ""}`}
    >
      <Chip item={item} full={full} handle={handle} onOpen={onOpen} />
    </li>
  );
}

/** Category colors with their names, so color is never the only cue. */
function Legend() {
  return (
    <ul aria-label="Categories" className="flex flex-wrap gap-3 text-xs text-ink-muted">
      {ORGS.map((o) => (
        <li key={o.id} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`size-2.5 rounded-sm ${ORG_STYLE[o.id].dot}`} />
          {o.label}
        </li>
      ))}
      <li>Done items are struck through · tap an item to edit or reschedule</li>
    </ul>
  );
}

/** A day cell that takes a dragged card: dropping it here sets the card's due date to this day. */
function DayZone({
  date,
  className,
  children,
  ...rest
}: { date: IsoDate; className: string; children: ReactNode } & Omit<LiHTMLAttributes<HTMLLIElement>, "className" | "children">) {
  const { setNodeRef, isOver } = useDroppable({ id: dayDropId(date) });
  return (
    <li ref={setNodeRef} data-day={date} className={`${className} ${isOver ? "outline-2 outline-accent" : ""}`} {...rest}>
      {children}
    </li>
  );
}
