import type { StoreError } from "@/store/planner-store";

/** Human wording for a store/slot rule error, shown inline. */
export function describeError(e: StoreError): string {
  switch (e.code) {
    case "wrong_org_kind":
      return `${e.slot} only takes ${e.required} items, and this one is ${e.actual}.`;
    case "item_not_open":
      return `That item is ${"status" in e ? e.status : "not open"}, so it can't hold a slot.`;
    case "connection_slot_needs_connection":
      return `${e.slot} is for connections, not items.`;
    case "item_slot_needs_item":
      return `${e.slot} is for items, not connections.`;
    case "not_found":
      return "That item no longer exists.";
    case "duplicate_item":
      return `That item is already in top 3 position ${e.position}.`;
    case "empty_text":
      return "Type something first.";
    case "empty_plan":
      return "There's nothing to confirm yet. Pick at least one item.";
    case "invalid":
      return e.message;
    default:
      return "Could not save that change.";
  }
}
