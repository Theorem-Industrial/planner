import type { StoreError } from "@planner/domain/store/planner-store";

/** Human wording for a store/slot rule error, shown inline. */
export function describeError(e: StoreError): string {
  switch (e.code) {
    case "wrong_org_kind":
      return `${e.slot} only takes ${e.required} items, and this one is ${e.actual}.`;
    case "item_not_open":
      return `That item is ${"status" in e ? e.status : "not open"}, so it can't hold a slot.`;
    case "lane_full":
      return `There is no room at ${e.slot}: its lane is full. Move one of its items out first.`;
    case "item_in_other_week":
      return "That item belongs to another week. Open items carry over when a week starts.";
    case "needs_due_date":
      return "Scheduled items need a due date. Pick one to schedule it.";
    case "needs_delegate":
      return "Delegated items need a name. Say who it is delegated to.";
    case "not_found":
      return "That item no longer exists.";
    case "invalid":
      return e.message;
    default:
      return "Could not save that change.";
  }
}
