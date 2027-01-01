"use client";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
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
} from "@dnd-kit/core";
import type { OrgId } from "@planner/domain/orgs";
import { BOARD_SENSOR_OPTIONS } from "@/features/week/board";
import { nextDropId } from "@/features/week/board-model";
import { canTarget, dropId, keyboardOrder, parseDrop, planDrop, type DragKind, type Lists, type SummaryMove } from "./drop-model";

type Hint = "before" | "after" | "into" | "blocked";
const HintContext = createContext<{ over: string | null; hint: Hint | null }>({ over: null, hint: null });

/** Drag and drop for Summary, with the same sensors as Weekly Focus: mouse, long-press, or Space and arrows on the handle. */
export function SummaryDnd({
  lists,
  orgs,
  period,
  onMove,
  onBlocked,
  children,
}: {
  lists: Lists;
  /** The columns on screen, left to right. */
  orgs: readonly OrgId[];
  period: string;
  onMove: (move: SummaryMove) => void;
  onBlocked: (message: string) => void;
  children: ReactNode;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const kbTarget = useRef<string | null>(null);
  const keyboardDrag = useRef(false);

  const sensors = useSensors(
    useSensor(MouseSensor, BOARD_SENSOR_OPTIONS.mouse),
    useSensor(TouchSensor, BOARD_SENSOR_OPTIONS.touch),
    useSensor(KeyboardSensor, {
      coordinateGetter: (event, { active, context: { droppableRects, droppableContainers } }) => {
        const next = nextDropId(keyboardOrder(lists, String(active), orgs, period), kbTarget.current, event.key);
        if (!next) return undefined;
        event.preventDefault();
        kbTarget.current = next;
        const rect = droppableRects.get(next) ?? droppableContainers.get(next)?.rect.current;
        return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : undefined;
      },
    }),
  );

  /** Pointer: the smallest allowed target under the pointer (a row beats its objective, which beats its column). */
  const collisionDetection: CollisionDetection = ({ active, droppableContainers, pointerCoordinates, droppableRects }) => {
    if (keyboardDrag.current) {
      const c = droppableContainers.find((d) => String(d.id) === kbTarget.current);
      return c ? [{ id: c.id }] : [];
    }
    if (!pointerCoordinates) return [];
    const { x, y } = pointerCoordinates;
    let best: { id: string | number; area: number } | null = null;
    for (const d of droppableContainers) {
      const r = droppableRects.get(d.id);
      if (!r || !canTarget(String(active.id), String(d.id))) continue;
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

  const preview = activeId ? planDrop(lists, activeId, overId) : null;
  const hint: Hint | null = !preview ? null : !preview.ok ? "blocked" : (preview.move.anchor?.side ?? "into");

  return (
    <DndContext
      id="summary"
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={(e) => {
        const id = String(e.active.id);
        keyboardDrag.current = typeof KeyboardEvent !== "undefined" && e.activatorEvent instanceof KeyboardEvent;
        kbTarget.current = id;
        setActiveId(id);
        setOverId(null);
      }}
      onDragOver={(e) => setOverId(e.over ? String(e.over.id) : null)}
      onDragEnd={(e) => {
        const plan = planDrop(lists, String(e.active.id), e.over ? String(e.over.id) : null);
        reset();
        if (plan?.ok) onMove(plan.move);
        else if (plan) onBlocked(plan.message);
      }}
      onDragCancel={reset}
    >
      <HintContext.Provider value={{ over: overId, hint }}>{children}</HintContext.Provider>
      <DragOverlay dropAnimation={null}>
        {activeId ? (
          <div className="truncate rounded-lg border-2 border-accent bg-surface px-3 py-1.5 text-sm font-medium shadow-sheet">{labelOf(lists, activeId)}</div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function labelOf({ objectives, keyResults, kpis }: Lists, activeId: string) {
  const { kind, id } = parseDrop(activeId);
  if (kind === "obj") return objectives.find((o) => o.id === id)?.title;
  return (kind === "kr" ? keyResults : kpis).find((k) => k.id === id)?.label;
}

function useHint(id: string) {
  const { over, hint } = useContext(HintContext);
  const mine = over === id ? hint : null;
  return {
    className: mine === "into" ? "rounded-md bg-accent/5 outline-2 outline-accent" : mine === "blocked" ? "rounded-md bg-danger/5 outline-2 outline-danger" : "",
    line:
      mine === "before" || mine === "after" ? (
        <span aria-hidden="true" data-testid="drop-line" className={`pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded-full bg-accent ${mine === "before" ? "-top-px" : "-bottom-px"}`} />
      ) : null,
  };
}

/** An org column: takes objectives and KPIs from other columns. */
export function useColumnDrop(org: OrgId) {
  const id = dropId("col", org);
  const { setNodeRef } = useDroppable({ id });
  return { setNode: setNodeRef, dropClass: useHint(id).className };
}

/**
 * A row that can be picked up and dropped on. Put `setNode` and `dragClass` on a `relative` element,
 * `listeners` on the part that starts a drag, and render `handle` and `line` inside it.
 */
export function useMovable(kind: DragKind, rowId: string, name: string, disabled = false) {
  const id = dropId(kind, rowId);
  const { setNodeRef: setDrag, setActivatorNodeRef, listeners, attributes, isDragging } = useDraggable({ id, disabled });
  const { setNodeRef: setDrop } = useDroppable({ id });
  const hint = useHint(id);
  return {
    setNode: (el: HTMLElement | null) => {
      setDrag(el);
      setDrop(el);
    },
    listeners: disabled ? undefined : listeners,
    dragClass: `${isDragging ? "opacity-40" : ""} ${hint.className}`,
    line: hint.line,
    handle: disabled ? null : (
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...listeners}
        {...attributes}
        aria-label={`Pick up ${name}`}
        title="Drag to move"
        className="absolute -left-3 top-0 z-10 flex h-7 w-3 cursor-grab select-none items-center justify-center rounded text-[11px] text-ink-muted/50 hover:text-ink focus-visible:text-ink focus-visible:outline-2 focus-visible:outline-accent"
      >
        ⠿
      </button>
    ),
  };
}
