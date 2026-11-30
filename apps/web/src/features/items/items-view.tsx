"use client";

import Link from "next/link";
import type React from "react";
import { startTransition, useOptimistic, useState } from "react";
import { categoryLabel, type CategoryDef } from "@planner/domain/categories";
import { isOverdue } from "@planner/domain/dates";
import { getOrg, ORGS, type OrgId } from "@planner/domain/orgs";
import type { Item, ItemEvent } from "@planner/domain/types";
import { Button, Checkbox, useListKeys } from "@/ui";
import { addTaskAction, markDoneAction, dropItemAction, type AddTaskOutcome, type ItemActionOutcome } from "./actions";
import { AddItemForm } from "@/features/week/add-item-form";
import { GROUPS, groupByCategory, groupItems } from "./group";
import { boardColumnOf, STAGE_LABEL } from "@planner/domain/stages";
import { dueLabel } from "@/features/week/format";
import { ChevronRight } from "@/ui/icons";
import { ORG_STYLE } from "@/ui/org-style";
import { toneClass } from "@/features/week/stage-tone";
import { ItemDetail, type KeyResultOption } from "./item-detail";

export type ItemsViewProps = {
  items: Item[];
  /** Current org filter; undefined = overall. */
  org?: OrgId;
  today: string;
  /** Events by item id, oldest first, for the detail panel. */
  events?: Record<string, ItemEvent[]>;
  onDone?: (id: string) => Promise<ItemActionOutcome>;
  onDrop?: (id: string) => Promise<ItemActionOutcome>;
  /** Adds a task (backlog or this week); defaults to the server action. */
  onAddTask?: (input: unknown) => Promise<AddTaskOutcome>;
  /** The subcategory list (retired ones included). */
  categories?: CategoryDef[];
  /** Key results an item can link to (Summary page OKRs). */
  keyResults?: KeyResultOption[];
  /** Subcategory filter: "none", or an id. */
  category?: string;
  /** Group by subcategory instead of by priority. */
  groupBy?: "category";
};

const GROUP_LABEL = { A: "A · Top priorities", B: "B · Focus", C: "C · Everything else" } as const;

export function ItemsView({
  items,
  org,
  today,
  events = {},
  onDone = markDoneAction,
  onDrop = dropItemAction,
  onAddTask = addTaskAction,
  categories = [],
  keyResults = [],
  category,
  groupBy,
}: ItemsViewProps) {
  useListKeys();
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  // Done/dropped items leave the open lists immediately.
  const [added, setAdded] = useState<Item[]>([]);
  const [deleted, setDeleted] = useState<string[]>([]);
  const all = [...items, ...added.filter((a) => !items.some((i) => i.id === a.id))].filter((i) => !deleted.includes(i.id));
  const [shown, removeItem] = useOptimistic(all, (state, id: string) => state.filter((i) => i.id !== id));
  const groups = groupItems(shown, org, category);
  const total = GROUPS.reduce((n, g) => n + groups[g].length, 0);
  const byCategory = groupBy === "category" ? groupByCategory(shown, categories, org, category) : null;
  /** Links keep the other choices: category (org), subcategory filter, grouping. */
  const href = (nextOrg: OrgId | undefined, nextCat: string | undefined, nextGroup: "category" | undefined) => {
    const q = new URLSearchParams();
    if (nextCat) q.set("cat", nextCat);
    if (nextGroup) q.set("group", nextGroup);
    const qs = q.toString();
    return `${nextOrg ? `/items/${nextOrg}` : "/items"}${qs ? `?${qs}` : ""}`;
  };
  const usedRetired = categories.filter((c) => c.retired && items.some((i) => i.category === c.id));

  function run(id: string, action: (id: string) => Promise<ItemActionOutcome>) {
    setError(null);
    startTransition(async () => {
      removeItem(id);
      try {
        const outcome = await action(id);
        if (!outcome.ok) setError(outcome.message);
      } catch {
        setError("Could not save that change.");
      }
    });
  }

  /**
   * HIG list row: the title is primary, details sit on one secondary line, and the row
   * itself opens the item. Drop is destructive, so it is red and kept apart from the row.
   */
  const row = (item: Item) => {
    const overdue = item.due_date !== null && isOverdue(item.due_date, today);
    return (
      <li
        key={item.id}
        data-nav-row
        tabIndex={-1}
        data-tone={boardColumnOf(item) ?? "todo"}
        className={`flex items-center gap-1 rounded-xl border py-1 pl-3 pr-1 ${toneClass(item)}`}
      >
        <Checkbox
          label={null}
          checked={false}
          onChange={() => run(item.id, onDone)}
          aria-label={`Mark done: ${item.title}`}
        />
        <button
          type="button"
          onClick={() => setSelected(item)}
          aria-label={`Details: ${item.title}`}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="break-words text-[15px] font-medium leading-snug">{item.title}</span>
            <span className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <span aria-hidden="true" className={`size-2 rounded-full ${ORG_STYLE[item.org].dot}`} />
                {getOrg(item.org).label}
              </span>
              {item.category !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span data-testid="subcategory-chip">{categoryLabel(categories, item.category)}</span>
                </>
              )}
              {item.due_date && (
                <span data-testid="target-chip" className={overdue ? "font-medium text-danger" : ""}>
                  · {overdue ? "Overdue · " : ""}
                  {dueLabel(item.due_date)}
                </span>
              )}
              {item.move_count > 0 && <span aria-label={`Moved ${item.move_count} times`}>· ↻{item.move_count}</span>}
              {item.key_result_id !== null && (
                <span data-testid="kr-tag" title={keyResults.find((k) => k.id === item.key_result_id)?.label}>
                  · KR
                </span>
              )}
              {item.stage !== "todo" && item.status === "open" && <span>· {STAGE_LABEL[item.stage]}</span>}
            </span>
          </span>
          <span aria-hidden="true" className="text-ink-muted/60">
            <ChevronRight />
          </span>
        </button>
        <Button variant="destructive" onClick={() => run(item.id, onDrop)} aria-label={`Drop: ${item.title}`} className="px-2">
          Drop
        </Button>
      </li>
    );
  };

  function addTask(input: Parameters<NonNullable<React.ComponentProps<typeof AddItemForm>["onAddTask"]>>[0]) {
    return onAddTask(input).then((outcome) => {
      if (!outcome.ok) return outcome.message;
      setAdded((a) => [...a, outcome.item]);
      return null;
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <AddItemForm categories={categories} onAddTask={addTask} defaultOrg={org} placeholder="Add a task" />
      <nav aria-label="Category filter" className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {[{ id: undefined, label: "All" }, ...ORGS].map((o) => {
          const active = o.id === org;
          return (
            <Link
              key={o.id ?? "all"}
              href={href(o.id, category, groupBy)}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium ${
                active ? "bg-accent text-accent-ink" : "bg-ink/5 text-ink-muted"
              }`}
            >
              {o.label}
            </Link>
          );
        })}
      </nav>

      <nav aria-label="Subcategory filter" className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {[
          { id: undefined, label: "Any subcategory" },
          { id: "none", label: "None" },
          ...categories.filter((c) => !c.retired).map((c) => ({ id: c.id, label: c.label })),
          ...usedRetired.map((c) => ({ id: c.id, label: `${c.label} (retired)` })),
        ].map((c) => {
          const active = c.id === category;
          return (
            <Link
              key={c.id ?? "any"}
              href={href(org, c.id, groupBy)}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-medium ${
                active ? "bg-accent text-accent-ink" : "bg-ink/5 text-ink-muted"
              }`}
            >
              {c.label}
            </Link>
          );
        })}
        <Link
          href={href(org, category, groupBy ? undefined : "category")}
          aria-pressed={groupBy === "category"}
          className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium ${
            groupBy === "category" ? "border-accent text-accent" : "border-line text-ink-muted"
          }`}
        >
          {groupBy === "category" ? "Grouped by subcategory" : "Group by subcategory"}
        </Link>
      </nav>

      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      {total === 0 && <p className="text-sm text-ink-muted">Nothing open here.</p>}

      {byCategory
        ? byCategory.map((g) => (
            <section key={g.key} aria-labelledby={`cat-${g.key}`}>
              <h2 id={`cat-${g.key}`} className="mb-2 text-sm font-semibold text-ink-muted">
                {g.label}
              </h2>
              <ul className="flex flex-col gap-1.5">{g.items.map(row)}</ul>
            </section>
          ))
        : GROUPS.map((g) =>
            groups[g].length === 0 ? null : (
              <section key={g} aria-labelledby={`group-${g}`}>
                <h2 id={`group-${g}`} className="mb-2 text-sm font-semibold text-ink-muted">
                  {GROUP_LABEL[g]}
                </h2>
                <ul className="flex flex-col gap-1.5">{groups[g].map(row)}</ul>
              </section>
            ),
          )}

      {selected && (
        <ItemDetail
          key={selected.id}
          item={selected}
          events={events[selected.id] ?? []}
          categories={categories}
          keyResults={keyResults}
          onClose={() => setSelected(null)}
          onDeleted={(id) => setDeleted((d) => [...d, id])}
        />
      )}
    </div>
  );
}
