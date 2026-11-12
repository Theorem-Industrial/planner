/**
 * ItemEvent construction. Domain functions stay pure: the caller passes a
 * `DomainContext` with the current time and an id generator, so tests can use
 * a fixed clock and counter ids.
 */
import type { ItemEvent, ItemEventKind } from "./types";

export type DomainContext = {
  /** ISO 8601 timestamp used for `at`, `updated_at`, `completed_at`. */
  now: string;
  /** Returns a fresh unique id for each call. */
  newId: () => string;
};

export function itemEvent(
  ctx: DomainContext,
  item_id: string,
  kind: ItemEventKind,
  from: string | null,
  to: string | null,
): ItemEvent {
  return { id: ctx.newId(), item_id, kind, from, to, at: ctx.now };
}
