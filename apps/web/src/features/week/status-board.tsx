"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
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
import { categoryLabel, type CategoryDef } from "@planner/domain/categories";
import { getOrg, orgKind } from "@planner/domain/orgs";
import { laneCapacity, laneOfSlot } from "@planner/domain/lanes";
import { BUSINESS_A_SLOTS, CONNECTION_SLOTS, PERSONAL_A_SLOTS, requiredOrgKind, slotsForFocusArea } from "@planner/domain/slots";
import { BOARD_COLUMNS, STAGE_LABEL, type BoardColumn } from "@planner/domain/stages";
import type { FocusAreaPosition, Item, Priority, Slot } from "@planner/domain/types";
import type { ItemMove } from "@planner/domain/week";
import { Button, Checkbox, Chip, Sheet } from "@/ui";
import { BOARD_SENSOR_OPTIONS } from "./board";
import { dueLabel } from "./format";
import { InlineFields, type InlinePatch } from "./inline-fields";
import { toneClass } from "./stage-tone";
import {
  columnCards,
  parseStatusId,
  planStatusDrop,
  statusCardId,
  statusColumnId,
  statusPickerId,
  statusDropOrder,
  tierOf,
  type Prompt,
  type StatusPlan,
} from "./status-model";
import { nextDropId } from "./board-model";

export type StatusBoardProps = {
  /** Every row of the open week. */
  rows: Item[];
  categories: CategoryDef[];
  /** Read-only: no dragging, ticking or editing. */
  locked: boolean;
  /** A move the rules allow (after any prompt was answered); the parent saves it. */
  onMove: (id: string, move: ItemMove) => void;
  onBlocked: (message: string) => void;
  onToggleDone: (item: Item, done: boolean) => void;
  onEdit: (item: Item) => void;
  /** Focus area names by position (1–3); blank names show as "Focus Area n". */
  focusAreaNames?: readonly string[];
  /** A change made right on a card (due date, category, subcategory); the parent saves it. */
  onPatch?: (item: Item, patch: InlinePatch) => void;
};

const TIERS: Priority[] = ["A", "B", "C"];

type Pending = { id: string; move: ItemMove; prompt: Prompt };

/**
 * The Weekly Focus status board: To do | Scheduled | Delegated | In Progress | Done.
 * Drag across columns to change status; drag within a column to reprioritize (the
 * A/B/C label on each card is derived from its rank, so it renumbers). Long-press on
 * touch, mouse, or keyboard (Space on the handle, arrows, Space).
 */
export function StatusBoard({ rows, categories, locked, onMove, onBlocked, onToggleDone, onEdit, focusAreaNames = [], onPatch }: StatusBoardProps) {
  const [tiers, setTiers] = useState<Set<Priority>>(new Set(TIERS));
  const [subcategory, setSubcategory] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [prioritizing, setPrioritizing] = useState<Item | null>(null);
  /** iPhone: one column at a time (HIG: no sideways-scrolling page). Desktop shows all five. */
  const [phoneColumn, setPhoneColumn] = useState<BoardColumn>("todo");
  const kbTarget = useRef<string | null>(null);
  const keyboardDrag = useRef(false);

  const shown = (item: Item) =>
    tiers.has(tierOf(item)) &&
    (subcategory === "" || (subcategory === "none" ? item.category === null : item.category === subcategory));
  const dropOrder = statusDropOrder(rows);
  const active = activeId ? rows.find((r) => r.id === activeId) : undefined;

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

  /** Pointer: the smallest droppable under the pointer (a card beats its column). Keyboard: the chosen one. */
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
      const { x, y } = pointerCoordinates;
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const area = r.width * r.height;
      if (!best || area < best.area) best = { id: d.id, area };
    }
    return best ? [{ id: best.id }] : [];
  };

  function reset() {
    keyboardDrag.current = false;
    kbTarget.current = null;
    setActiveId(null);
    setOverId(null);
  }

  function onDragStart(e: DragStartEvent) {
    const id = String(e.active.id);
    keyboardDrag.current = typeof KeyboardEvent !== "undefined" && e.activatorEvent instanceof KeyboardEvent;
    kbTarget.current = statusCardId(id);
    setActiveId(id);
    setOverId(null);
  }

  function onDragOver(e: DragOverEvent) {
    setOverId(e.over ? String(e.over.id) : null);
  }

  function applyPlan(id: string, plan: StatusPlan) {
    if (!plan.ok) return onBlocked(plan.message);
    if (!plan.move) return;
    if ("prompt" in plan) return setPending({ id, move: plan.move, prompt: plan.prompt });
    onMove(id, plan.move);
  }

  function onDragEnd(e: DragEndEvent) {
    const id = String(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    reset();
    applyPlan(id, planStatusDrop(rows, id, parseStatusId(over)));
  }

  const preview = activeId && overId ? planStatusDrop(rows, activeId, parseStatusId(overId)) : null;
  const hintFor = (dropId: string): "ok" | "blocked" | undefined =>
    overId === dropId && preview ? (preview.ok ? "ok" : "blocked") : undefined;

  const usedRetired = categories.filter((c) => c.retired && rows.some((r) => r.category === c.id));
  const subChoices = [...categories.filter((c) => !c.retired), ...usedRetired];

  function toggleTier(t: Priority) {
    setTiers((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next.size === 0 ? new Set(TIERS) : next;
    });
  }

  return (
    <DndContext
      id="status-board"
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={reset}
    >
      <div role="group" aria-label="Board filters" className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm text-ink-muted">Priority</span>
        {TIERS.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tiers.has(t)}
            onClick={() => toggleTier(t)}
            className={`flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full border px-3 text-sm font-semibold ${
              tiers.has(t) ? "border-accent/40 bg-accent/10 text-accent" : "border-line bg-surface text-ink-muted line-through decoration-1"
            }`}
          >
            <span aria-hidden="true" className="text-xs">
              {tiers.has(t) ? "✓" : ""}
            </span>
            {t}
          </button>
        ))}
        <label className="ml-2 flex items-center gap-2 text-sm text-ink-muted">
          Subcategory
          <select
            value={subcategory}
            onChange={(e) => setSubcategory(e.target.value)}
            className="min-h-11 rounded-md border border-line bg-surface px-3 text-sm text-ink"
          >
            <option value="">All</option>
            <option value="none">None</option>
            {subChoices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
                {c.retired ? " (retired)" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div role="group" aria-label="Show column" className="mb-3 flex w-full rounded-[0.6rem] bg-ink/[0.07] p-0.5 md:hidden">
        {BOARD_COLUMNS.map((column) => (
          <PickerSegment
            key={column}
            column={column}
            count={columnCards(rows, column).length}
            selected={phoneColumn === column}
            hint={hintFor(statusPickerId(column))}
            onSelect={() => setPhoneColumn(column)}
          />
        ))}
      </div>

      <div className="pb-2 md:overflow-x-auto" data-testid="status-board">
        <div className="grid grid-cols-1 gap-3 md:min-w-[84rem] md:grid-cols-7">
          {BOARD_COLUMNS.map((column) => {
            const cards = columnCards(rows, column);
            const visible = cards.filter(shown);
            return (
              <Column
                key={column}
                column={column}
                count={cards.length}
                hint={hintFor(statusColumnId(column))}
                className={phoneColumn === column ? "" : "hidden md:flex"}
              >
                <ul aria-label={`${STAGE_LABEL[column]} items`} className="flex flex-col gap-2">
                  {visible.map((item) => (
                    <StatusCard
                      key={item.id}
                      item={item}
                      categories={categories}
                      locked={locked}
                      hint={hintFor(statusCardId(item.id))}
                      onToggleDone={onToggleDone}
                      onEdit={onEdit}
                      onPriority={() => setPrioritizing(item)}
                      onStatus={(c) => applyPlan(item.id, planStatusDrop(rows, item.id, { kind: "column", column: c }))}
                      onPatch={onPatch}
                      onMessage={onBlocked}
                    />
                  ))}
                </ul>
                {cards.length > visible.length && (
                  <p className="text-xs text-ink-muted">{cards.length - visible.length} hidden by filters</p>
                )}
                {cards.length === 0 && <EmptyHint column={column} />}
              </Column>
            );
          })}
        </div>
      </div>

      <DragOverlay dropAnimation={null}>
        {active ? (
          <div className="rounded-lg border-2 border-accent bg-surface px-3 py-2 text-sm font-medium shadow-sheet">
            <span className="mr-2 text-xs font-semibold text-ink-muted">{tierOf(active)}</span>
            {active.title}
          </div>
        ) : null}
      </DragOverlay>

      <Sheet
        open={pending !== null}
        onClose={() => setPending(null)}
        title={pending?.prompt.kind === "due_date" ? "Schedule it: pick a due date" : "Delegate it: who has it?"}
      >
        {pending && (
          <PromptForm
            prompt={pending.prompt}
            onCancel={() => setPending(null)}
            onSubmit={(value) => {
              const move: ItemMove =
                pending.prompt.kind === "due_date" ? { ...pending.move, due_date: value } : { ...pending.move, delegated_to: value };
              setPending(null);
              onMove(pending.id, move);
            }}
          />
        )}
      </Sheet>

      <Sheet open={prioritizing !== null} onClose={() => setPrioritizing(null)} title="Set priority">
        {prioritizing && (
          <PriorityPicker
            item={prioritizing}
            rows={rows}
            focusAreaNames={focusAreaNames}
            onPick={(to) => {
              const id = prioritizing.id;
              setPrioritizing(null);
              onMove(id, { to });
            }}
          />
        )}
      </Sheet>
    </DndContext>
  );
}

// ---------- pieces ----------

const HINT = {
  ok: "outline-2 outline-accent bg-accent/5",
  blocked: "outline-2 outline-danger bg-danger/5",
} as const;

function EmptyHint({ column }: { column: BoardColumn }) {
  const text: Record<BoardColumn, string> = {
    todo: "New items land here.",
    scheduled: "Drop a card here and pick a date.",
    delegated: "Drop a card here and say who has it.",
    in_progress: "Drop what you are working on now.",
    behind: "Drop what is slipping.",
    blocked: "Drop what is stuck.",
    done: "Drop a card here to mark it done.",
  };
  return <p className="rounded-lg border border-dashed border-line px-3 py-4 text-sm text-ink-muted">{text[column]}</p>;
}

function Column({
  column,
  count,
  hint,
  className = "",
  children,
}: {
  column: BoardColumn;
  count: number;
  hint?: "ok" | "blocked";
  className?: string;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: statusColumnId(column) });
  const labelId = `scol-${column}`;
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={labelId}
      className={`flex min-h-48 flex-col gap-2 rounded-xl bg-ink/[0.035] p-2 ${hint ? HINT[hint] : ""} ${className}`}
    >
      <div className="flex items-baseline justify-between gap-2 px-1">
        <h3 id={labelId} className="text-sm font-semibold">
          {STAGE_LABEL[column]}
        </h3>
        <span className="text-xs tabular-nums text-ink-muted">{count}</span>
      </div>
      {hint === "blocked" && (
        <p role="note" className="px-1 text-xs font-medium text-danger">
          Not allowed here
        </p>
      )}
      {children}
    </section>
  );
}

/** iPhone column picker segment: tap to show the column, or drop a card on it to move the card there. */
function PickerSegment({
  column,
  count,
  selected,
  hint,
  onSelect,
}: {
  column: BoardColumn;
  count: number;
  selected: boolean;
  hint?: "ok" | "blocked";
  onSelect: () => void;
}) {
  const { setNodeRef } = useDroppable({ id: statusPickerId(column) });
  return (
    <button
      ref={setNodeRef}
      type="button"
      aria-pressed={selected}
      aria-label={`Show ${STAGE_LABEL[column]} (${count})`}
      onClick={onSelect}
      className={`flex min-h-11 flex-1 flex-col items-center justify-center rounded-lg px-0.5 leading-tight ${
        selected ? "bg-surface-raised text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-ink-muted"
      } ${hint ? HINT[hint] : ""}`}
    >
      <span className="text-[11px] font-semibold">{STAGE_LABEL[column]}</span>
      <span className="text-[11px] tabular-nums">{count}</span>
    </button>
  );
}

function StatusCard({
  item,
  categories,
  locked,
  hint,
  onToggleDone,
  onEdit,
  onPriority,
  onStatus,
  onPatch,
  onMessage,
}: {
  item: Item;
  categories: CategoryDef[];
  locked: boolean;
  hint?: "ok" | "blocked";
  onToggleDone: (item: Item, done: boolean) => void;
  onEdit: (item: Item) => void;
  onPriority: () => void;
  onStatus: (column: BoardColumn) => void;
  onPatch?: (item: Item, patch: InlinePatch) => void;
  onMessage: (message: string) => void;
}) {
  const drag = useDraggable({ id: item.id, disabled: locked });
  const { setNodeRef: setDropRef } = useDroppable({ id: statusCardId(item.id) });
  const { setNodeRef, setActivatorNodeRef, listeners, attributes, isDragging } = drag;
  const done = item.status === "done";
  const badge = item.code ?? "C";
  const tier = tierOf(item);
  const column: BoardColumn = done ? "done" : item.stage;
  const sub = item.category === null ? null : categoryLabel(categories, item.category) ?? item.category;
  const meta = [
    getOrg(item.org).label,
    item.due_date ? dueLabel(item.due_date) : null,
    item.delegated_to ? `with ${item.delegated_to}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const body = (
    <>
      <span className="break-words text-[15px] font-medium leading-snug">{item.title}</span>
      {item.sub && <span className="break-words text-[13px] text-ink-muted">{item.sub}</span>}
      <span className="text-[13px] text-ink-muted">{meta}</span>
    </>
  );
  return (
    <li
      ref={(el) => {
        setNodeRef(el);
        setDropRef(el);
      }}
      {...listeners}
      aria-label={`${badge}: ${item.title}${done ? " (done)" : ""}`}
      data-tone={column}
      className={`flex select-none flex-col gap-1.5 rounded-xl border p-2 shadow-[0_1px_2px_rgba(0,0,0,0.06)] ${toneClass(item)} [-webkit-touch-callout:none] ${
        isDragging ? "opacity-40" : ""
      } ${hint ? HINT[hint] : ""}`}
    >
      <div className="flex items-start gap-1">
        <Checkbox
          label={<span className="sr-only">Mark done: {item.title}</span>}
          checked={done}
          disabled={locked}
          onChange={(e) => onToggleDone(item, e.target.checked)}
        />
        {locked ? (
          <div className={`flex min-w-0 flex-1 flex-col py-2 ${done ? "line-through opacity-60" : ""}`}>{body}</div>
        ) : (
          <button
            type="button"
            onClick={() => onEdit(item)}
            aria-label={`Edit: ${item.title}`}
            className={`flex min-h-11 min-w-0 flex-1 flex-col rounded-lg py-2 text-left hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent ${
              done ? "line-through opacity-60" : ""
            }`}
          >
            {body}
          </button>
        )}
        {locked ? (
          <span className="min-h-11 min-w-11 text-center text-xs font-semibold leading-[2.75rem] text-ink-muted">{tier}</span>
        ) : (
          <button
            type="button"
            onClick={onPriority}
            aria-label={`Priority ${badge}: change priority of ${item.title}`}
            className="min-h-11 min-w-11 rounded-lg text-xs font-bold text-accent hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-accent"
          >
            {tier}
          </button>
        )}
      </div>
      {onPatch && (
        <div className="pl-11">
          <InlineFields
            item={item}
            categories={categories}
            locked={locked}
            showStatus={false}
            onPatch={onPatch}
            onNeedDelegate={onEdit}
            onMessage={onMessage}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 pl-11">
        {sub && !onPatch && <Chip data-testid="subcategory-chip">{sub}</Chip>}
        {item.key_result_id && <Chip>KR</Chip>}
        {item.carried_from !== null && (
          <Chip>
            Carried · {item.carried_weeks} {item.carried_weeks === 1 ? "week" : "weeks"}
          </Chip>
        )}
        {!locked && (
          <span className="ml-auto flex items-center gap-1">
            <select
              value={column}
              onChange={(e) => onStatus(e.target.value as BoardColumn)}
              aria-label={`Status of ${item.title}`}
              className="min-h-11 rounded-lg bg-transparent px-1 text-[13px] text-ink-muted hover:bg-canvas"
            >
              {BOARD_COLUMNS.map((c) => (
                <option key={c} value={c}>
                  {STAGE_LABEL[c]}
                </option>
              ))}
            </select>
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...listeners}
              {...attributes}
              aria-label={`Pick up ${item.title}`}
              className="flex min-h-11 min-w-9 cursor-grab items-center justify-center rounded-lg text-ink-muted/70 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent"
            >
              ⠿
            </button>
          </span>
        )}
      </div>
    </li>
  );
}

function PromptForm({ prompt, onSubmit, onCancel }: { prompt: Prompt; onSubmit: (value: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(prompt.current ?? "");
  const isDate = prompt.kind === "due_date";
  function submit(e: FormEvent) {
    e.preventDefault();
    if (value.trim()) onSubmit(value.trim());
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-medium">
        {isDate ? "Due date" : "Delegated to"}
        <input
          autoFocus
          type={isDate ? "date" : "text"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={isDate ? undefined : "Name"}
          maxLength={isDate ? undefined : 80}
          required
          className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm"
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!value.trim()}>
          {isDate ? "Schedule" : "Delegate"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * Choose where a card ranks. Positions are shown by section and order only (their A1/B6 codes are
 * internal); each shows what holds it now. Taking a held spot inserts there and moves the others down.
 */
function PriorityPicker({
  item,
  rows,
  focusAreaNames,
  onPick,
}: {
  item: Item;
  rows: Item[];
  focusAreaNames: readonly string[];
  onPick: (to: Slot | "C") => void;
}) {
  const holder = (slot: Slot) => rows.find((r) => r.code === slot && r.id !== item.id);
  const reason = (slot: Slot): string | null => {
    const need = requiredOrgKind(slot);
    if (need && orgKind(item.org) !== need) return `${need} only`;
    const { lane } = laneOfSlot(slot);
    const used = rows.filter((r) => r.lane === lane && r.code !== null && r.id !== item.id).length;
    if (!lane.startsWith("a_") && item.lane !== lane && used >= laneCapacity(lane)) return "full";
    return null;
  };
  const areaName = (p: FocusAreaPosition) => focusAreaNames[p - 1]?.trim() || `Focus Area ${p}`;
  const sections: { title: string; slots: readonly Slot[] }[] = [
    { title: "Top Priorities · Professional", slots: BUSINESS_A_SLOTS },
    { title: "Top Priorities · Personal", slots: PERSONAL_A_SLOTS },
    { title: "Connections", slots: CONNECTION_SLOTS },
    ...([1, 2, 3] as const).map((p) => ({ title: `Focus Areas · ${areaName(p)}`, slots: slotsForFocusArea(p) })),
  ];
  const here = item.code ? sections.find((s) => s.slots.includes(item.code!)) : undefined;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-muted">
        Now in <strong className="text-ink">{here ? here.title : "Everything Else"}</strong>. Higher in a list ranks higher; picking a
        taken spot moves the others down one.
      </p>
      {sections.map((section) => (
        <div key={section.title} className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{section.title}</p>
          <div className="flex flex-col gap-1.5">
            {section.slots.map((slot) => {
              const why = reason(slot);
              const taken = holder(slot);
              const current = slot === item.code;
              return (
                <button
                  key={slot}
                  type="button"
                  disabled={why !== null || current}
                  onClick={() => onPick(slot)}
                  aria-label={`${slot}${taken ? `, now ${taken.title}` : ", empty"}${why ? ` (${why})` : ""}`}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 text-left text-sm hover:bg-canvas disabled:opacity-40"
                >
                  <span className={`min-w-0 truncate ${taken || current ? "" : "text-ink-muted"}`}>
                    {current ? item.title : taken ? taken.title : "Open"}
                  </span>
                  <span className="shrink-0 text-xs text-ink-muted">{current ? "here now" : (why ?? (taken ? "move here" : ""))}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <Button onClick={() => onPick("C")} disabled={item.code === null}>
        Move to Everything Else
      </Button>
    </div>
  );
}
