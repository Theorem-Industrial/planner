"use client";

import Link from "next/link";
import { startTransition, useOptimistic, useState } from "react";
import { categoryLabel, type CategoryDef } from "@planner/domain/categories";
import { isOverdue } from "@planner/domain/dates";
import { ORGS, type OrgId } from "@planner/domain/orgs";
import type { Item, ItemEvent } from "@planner/domain/types";
import { Button, Checkbox, Chip, useListKeys } from "@/ui";
import { markDoneAction, dropItemAction, type ItemActionOutcome } from "./actions";
import { GROUPS, groupByCategory, groupItems } from "./group";
import { STAGE_LABEL } from "@planner/domain/stages";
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
  categories = [],
  keyResults = [],
  category,
  groupBy,
}: ItemsViewProps) {
  useListKeys();
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  // Done/dropped items leave the open lists immediately.
  const [shown, removeItem] = useOptimistic(items, (state, id: string) => state.filter((i) => i.id !== id));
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

  const row = (item: Item) => (
    <li key={item.id} data-nav-row tabIndex={-1} className="flex items-center gap-2 px-3 py-1">
      <Checkbox
        label={<span className="font-medium">{item.title}</span>}
        checked={false}
        onChange={() => run(item.id, onDone)}
        className="flex-1"
        aria-label={`Mark done: ${item.title}`}
      />
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <Chip org={item.org} />
        {item.category !== null && (
          <Chip data-testid="subcategory-chip">{categoryLabel(categories, item.category)}</Chip>
        )}
        {item.due_date && (
          <Chip tone={isOverdue(item.due_date, today) ? "danger" : "neutral"} data-testid="target-chip">
            {item.due_date}
          </Chip>
        )}
        {item.move_count > 0 && <Chip aria-label={`Moved ${item.move_count} times`}>↻{item.move_count}</Chip>}
        {item.key_result_id !== null && (
          <Chip data-testid="kr-tag" title={keyResults.find((k) => k.id === item.key_result_id)?.label}>
            KR
          </Chip>
        )}
        {item.stage !== "todo" && item.status === "open" && <Chip>{STAGE_LABEL[item.stage]}</Chip>}
      </div>
      <Button variant="ghost" onClick={() => setSelected(item)} aria-label={`Details: ${item.title}`}>
        Details
      </Button>
      <Button variant="ghost" onClick={() => run(item.id, onDrop)} aria-label={`Drop: ${item.title}`}>
        Drop
      </Button>
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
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
              <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">{g.items.map(row)}</ul>
            </section>
          ))
        : GROUPS.map((g) =>
            groups[g].length === 0 ? null : (
              <section key={g} aria-labelledby={`group-${g}`}>
                <h2 id={`group-${g}`} className="mb-2 text-sm font-semibold text-ink-muted">
                  {GROUP_LABEL[g]}
                </h2>
                <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">{groups[g].map(row)}</ul>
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
        />
      )}
    </div>
  );
}
