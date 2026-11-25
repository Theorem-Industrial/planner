import { slotSchema, type Slot } from "@planner/domain/types";

/** Droppable id prefix for slots, and the id of the "clear" drop zone. */
export const SLOT_PREFIX = "slot:";
export const CLEAR_ZONE = "clear-zone";

export const slotDropId = (slot: Slot) => SLOT_PREFIX + slot;

export type DropCommand =
  | { type: "assign"; slot: Slot; id: string }
  | { type: "clear"; slot: Slot };

/**
 * Maps a finished drag to a store command.
 * - dropped on another slot   → assignSlot(target, dragged id); the store moves it out of the old slot and displaces the occupant
 * - dropped on the clear zone → clearSlot(source slot)
 * - dropped nowhere, or back on its own slot → nothing
 */
export function dropToCommand(input: {
  activeSlot: Slot;
  activeId: string;
  overId: string | null | undefined;
}): DropCommand | null {
  const { activeSlot, activeId, overId } = input;
  if (!overId) return null;
  if (overId === CLEAR_ZONE) return { type: "clear", slot: activeSlot };
  if (!overId.startsWith(SLOT_PREFIX)) return null;
  const parsed = slotSchema.safeParse(overId.slice(SLOT_PREFIX.length));
  if (!parsed.success || parsed.data === activeSlot) return null;
  return { type: "assign", slot: parsed.data, id: activeId };
}

/** Next droppable in keyboard order: down/right = forward, up/left = back. Clamped at the ends. */
export function nextDropId(order: readonly string[], current: string | null, key: string): string | null {
  const forward = key === "ArrowDown" || key === "ArrowRight";
  const back = key === "ArrowUp" || key === "ArrowLeft";
  if (!forward && !back) return null;
  const i = current ? order.indexOf(current) : -1;
  if (i === -1) return order[forward ? 0 : order.length - 1] ?? null;
  return order[Math.min(order.length - 1, Math.max(0, i + (forward ? 1 : -1)))] ?? null;
}
