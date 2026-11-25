"use client";

import Link from "next/link";
import { startTransition, useOptimistic, useState } from "react";
import { isOverdue } from "@planner/domain/dates";
import { ORGS, type OrgId } from "@planner/domain/orgs";
import type { Item, ItemEvent } from "@planner/domain/types";
import { Button, Checkbox, Chip, useListKeys } from "@/ui";
import { markDoneAction, dropItemAction, type ItemActionOutcome } from "./actions";
import { GROUPS, groupItems } from "./group";
import { ItemDetail } from "./item-detail";

export type ItemsViewProps = {
  items: Item[];
  /** Current org filter; undefined = overall. */
  org?: OrgId;
  today: string;
  /** Events by item id, oldest first, for the detail panel. */
  events?: Record<string, ItemEvent[]>;
  onDone?: (id: string) => Promise<ItemActionOutcome>;
  onDrop?: (id: string) => Promise<ItemActionOutcome>;
};

const GROUP_LABEL = { A: "A · Top priorities", B: "B · Focus", C: "C · Everything else" } as const;

export function ItemsView({
  items,
  org,
  today,
  events = {},
  onDone = markDoneAction,
  onDrop = dropItemAction,
}: ItemsViewProps) {
  useListKeys();
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  // Done/dropped items leave the open lists immediately.
  const [shown, removeItem] = useOptimistic(items, (state, id: string) => state.filter((i) => i.id !== id));
  const groups = groupItems(shown, org);
  const total = GROUPS.reduce((n, g) => n + groups[g].length, 0);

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

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Category filter" className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {[{ id: undefined, label: "All" }, ...ORGS].map((o) => {
          const active = o.id === org;
          return (
            <Link
              key={o.id ?? "all"}
              href={o.id ? `/items/${o.id}` : "/items"}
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

      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      {total === 0 && <p className="text-sm text-ink-muted">Nothing open here.</p>}

      {GROUPS.map((g) =>
        groups[g].length === 0 ? null : (
          <section key={g} aria-labelledby={`group-${g}`}>
            <h2 id={`group-${g}`} className="mb-2 text-sm font-semibold text-ink-muted">
              {GROUP_LABEL[g]}
            </h2>
            <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
              {groups[g].map((item) => (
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
                    {item.due_date && (
                      <Chip tone={isOverdue(item.due_date, today) ? "danger" : "neutral"} data-testid="target-chip">
                        {item.due_date}
                      </Chip>
                    )}
                    {item.move_count > 0 && (
                      <Chip aria-label={`Moved ${item.move_count} times`}>↻{item.move_count}</Chip>
                    )}
                  </div>
                  <Button variant="ghost" onClick={() => setSelected(item)} aria-label={`Details: ${item.title}`}>
                    Details
                  </Button>
                  <Button variant="ghost" onClick={() => run(item.id, onDrop)} aria-label={`Drop: ${item.title}`}>
                    Drop
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ),
      )}

      {selected && (
        <ItemDetail
          key={selected.id}
          item={selected}
          events={events[selected.id] ?? []}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
