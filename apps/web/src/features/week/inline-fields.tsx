"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { CategoryDef } from "@planner/domain/categories";
import { ORGS, orgKind, type OrgId } from "@planner/domain/orgs";
import { requiredOrgKind } from "@planner/domain/slots";
import { BOARD_COLUMNS, STAGE_LABEL, type BoardColumn } from "@planner/domain/stages";
import type { Item, ItemStage } from "@planner/domain/types";

/** A change made right on the card. The parent saves it (updateItem) and reports errors. */
export type InlinePatch =
  | { status: "done" }
  | { status: "open"; stage: ItemStage }
  | { due_date: string | null }
  | { org: OrgId }
  | { category: string | null };

const FIELD =
  "min-h-11 rounded-md border border-line bg-surface px-1.5 text-xs text-ink md:min-h-8 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";

/** Keep pointer and key presses in the fields from starting a card drag. */
const stop = (e: PointerEvent | KeyboardEvent) => e.stopPropagation();

/**
 * Status, due date, category and subcategory, editable right on a card (no Edit panel).
 * Scheduled needs a due date and Delegated needs a name: those open the date field or the Edit panel.
 */
export function InlineFields({
  item,
  categories,
  locked,
  showStatus = true,
  onPatch,
  onNeedDelegate,
  onMessage,
}: {
  item: Item;
  categories: readonly CategoryDef[];
  locked: boolean;
  showStatus?: boolean;
  onPatch: (item: Item, patch: InlinePatch) => void;
  /** Delegated without a name: open the Edit panel to ask who. */
  onNeedDelegate: (item: Item) => void;
  onMessage: (message: string) => void;
}) {
  const dateRef = useRef<HTMLInputElement>(null);
  const status: BoardColumn = item.status === "done" ? "done" : item.stage;
  // A card in Top Priorities keeps its business/personal rule, so only matching categories are offered.
  const need = item.code ? requiredOrgKind(item.code) : null;
  const orgs = ORGS.filter((o) => !need || o.kind === need || o.id === item.org);
  const subs = categories.filter((c) => !c.retired || c.id === item.category);

  function setStatus(next: BoardColumn) {
    if (next === status) return;
    if (next === "done") return onPatch(item, { status: "done" });
    if (next === "scheduled" && !item.due_date) {
      onMessage("Pick a due date to schedule it.");
      dateRef.current?.focus();
      dateRef.current?.showPicker?.();
      return;
    }
    if (next === "delegated" && !item.delegated_to) return onNeedDelegate(item);
    onPatch(item, { status: "open", stage: next });
  }

  return (
    <div className="flex flex-wrap items-center gap-1" onPointerDown={stop} onKeyDown={stop} data-testid="inline-fields">
      {showStatus && (
        <select
          aria-label={`Status of ${item.title}`}
          className={FIELD}
          value={status}
          disabled={locked}
          onChange={(e) => setStatus(e.target.value as BoardColumn)}
        >
          {BOARD_COLUMNS.map((c) => (
            <option key={c} value={c}>
              {STAGE_LABEL[c]}
            </option>
          ))}
        </select>
      )}
      <input
        ref={dateRef}
        type="date"
        aria-label={`Due date of ${item.title}`}
        className={`${FIELD} w-[8.5rem]`}
        value={item.due_date ?? ""}
        disabled={locked}
        onChange={(e) => onPatch(item, { due_date: e.target.value || null })}
      />
      <select
        aria-label={`Category of ${item.title}`}
        className={FIELD}
        value={item.org}
        disabled={locked}
        onChange={(e) => {
          const org = e.target.value as OrgId;
          if (need && orgKind(org) !== need) return onMessage(`This spot only takes ${need} items.`);
          onPatch(item, { org });
        }}
      >
        {orgs.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <select
        aria-label={`Subcategory of ${item.title}`}
        className={FIELD}
        value={item.category ?? ""}
        disabled={locked}
        onChange={(e) => onPatch(item, { category: e.target.value || null })}
      >
        <option value="">No subcategory</option>
        {subs.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
            {c.retired ? " (retired)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
