"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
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
import { Button } from "@/ui";
import { calendarItems, itemsOn, monthGrid, planCalendarDrop, shift, type CalendarMode } from "./calendar-model";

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
}: CalendarViewProps) {
  const [items, setItems] = useState(initialItems);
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

  function reorder(id: string, overId: string | null) {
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
        <div role="group" aria-label="Calendar view" className="flex rounded-lg border border-line bg-surface p-1">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`min-h-11 rounded-md px-4 text-sm font-medium ${mode === m.id ? "bg-accent text-accent-ink" : "text-ink-muted hover:bg-canvas"}`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <Legend />

      {message && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {message}
        </p>
      )}

      {mode === "month" && <MonthGrid anchor={anchor} today={today} items={shown} onOpen={setEditing} onOpenDay={openDay} />}
      {mode === "week" && (
        <Reorderable items={shown} weeks={weeks} today={today} onDrop={reorder} onOpen={setEditing}>
          {(chip) => (
            <div className="-mx-4 overflow-x-auto px-4 pb-2">
              <ol aria-label="Week" className="grid min-w-[56rem] grid-cols-7 gap-2">
                {weekDays(sundayOf(anchor)).map((date, i) => (
                  <li
                    key={date}
                    aria-label={`${WEEKDAYS[i]} ${shortDay(date)}`}
                    aria-current={date === today ? "date" : undefined}
                    className={`flex min-h-48 flex-col gap-2 rounded-xl border p-2 ${date === today ? "border-accent bg-accent/5" : "border-line bg-surface/60"}`}
                  >
                    <button
                      type="button"
                      onClick={() => openDay(date)}
                      className="flex min-h-11 items-baseline gap-1 rounded-md px-1 text-left text-sm font-semibold hover:bg-canvas"
                    >
                      {WEEKDAYS[i]} <span className="text-ink-muted">{shortDay(date)}</span>
                      {date === today && <span className="ml-auto text-xs font-semibold text-accent">Today</span>}
                    </button>
                    <ul className="flex flex-col gap-1">{itemsOn(shown, date).map((it) => chip(it, false))}</ul>
                  </li>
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
                  <ul className="flex flex-col gap-2">{list.map((it) => chip(it, true))}</ul>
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
      <span className="shrink-0 text-xs font-semibold text-ink-muted">{item.code ?? "C"}</span>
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
        className={`flex min-h-11 min-w-0 flex-1 items-center rounded-md border border-line bg-surface px-2 text-left text-sm hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent ${full ? "py-2" : ""}`}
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
  onOpen,
  onOpenDay,
}: {
  anchor: IsoDate;
  today: IsoDate;
  items: Item[];
  onOpen: (i: Item) => void;
  onOpenDay: (d: IsoDate) => void;
}) {
  void onOpen;
  const month = a.slice(0, 7);
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2">
      <div className="min-w-[42rem]">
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
                <li
                  key={date}
                  aria-label={shortDay(date)}
                  aria-current={date === t ? "date" : undefined}
                  className={`flex min-h-28 flex-col gap-1 rounded-lg border p-1 ${date === t ? "border-accent bg-accent/5" : "border-line"} ${inMonth ? "bg-surface" : "bg-canvas opacity-70"}`}
                >
                  <button
                    type="button"
                    onClick={() => onOpenDay(date)}
                    aria-label={`Open ${shortDay(date)}`}
                    className="min-h-8 self-start rounded px-1 text-xs font-semibold hover:bg-canvas"
                  >
                    {Number(date.slice(8, 10))}
                  </button>
                  <ul className="flex flex-col gap-1">
                    {day.slice(0, MONTH_CHIPS).map((it) => (
                      <li key={it.id}>
                        <Chip item={it} full={false} onOpen={onOpen} />
                      </li>
                    ))}
                  </ul>
                  {day.length > MONTH_CHIPS && (
                    <button type="button" onClick={() => onOpenDay(date)} className="min-h-8 rounded px-1 text-left text-xs text-ink-muted hover:bg-canvas">
                      +{day.length - MONTH_CHIPS} more
                    </button>
                  )}
                </li>
              );
            })}
        </ol>
      </div>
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
    for (const d of droppableContainers) {
      const r = droppableRects.get(d.id);
      if (!r) continue;
      const { x, y } = pointerCoordinates;
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return [{ id: d.id }];
    }
    return [];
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
    <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onStart} onDragEnd={onEnd} onDragCancel={() => (activeDay.current = null)}>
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
    const w = weeks.find((x) => x.id === item.week_id);
    return !w || compareDates(w.end_date, today) < 0;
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
      <li>Done items are dimmed and struck through. Tap an item to edit it or change its due date.</li>
    </ul>
  );
}
