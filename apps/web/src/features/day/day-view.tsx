"use client";

import { useState, type FormEvent } from "react";
import { addDays, isOverdue } from "@planner/domain/dates";
import { entryDone, restOfDay, TOP_POSITIONS } from "@planner/domain/day";
import { getOrg } from "@planner/domain/orgs";
import type { DayPlan, DayPlanEntry, Item, TopPosition } from "@planner/domain/types";
import { Button, Card, Checkbox, Chip, Sheet, useListKeys } from "@/ui";
import {
  confirmDayAction,
  setItemDoneAction,
  setTextDoneAction,
  swapEntryAction,
  type DayActionOutcome,
  type DayItemOutcome,
} from "./actions";

export type DayViewProps = {
  date: string;
  /** The stored plan, or the suggested draft when nothing is stored. */
  plan: DayPlan;
  /** Every item the view may show: open ones plus any referenced by the plan. */
  items: Item[];
  onConfirm?: (input: { date: string }) => Promise<DayActionOutcome>;
  onSwap?: (input: {
    date: string;
    position: TopPosition;
    choice: { item_id: string } | { text: string };
  }) => Promise<DayActionOutcome>;
  onTextDone?: (input: { date: string; position: TopPosition; done: boolean }) => Promise<DayActionOutcome>;
  onItemDone?: (input: { id: string; done: boolean }) => Promise<DayItemOutcome>;
};

const FAILED = "Could not save that change.";

export function DayView({
  date,
  plan: initialPlan,
  items: initialItems,
  onConfirm = confirmDayAction,
  onSwap = swapEntryAction,
  onTextDone = setTextDoneAction,
  onItemDone = setItemDoneAction,
}: DayViewProps) {
  useListKeys();
  const [plan, setPlan] = useState(initialPlan);
  const [items, setItems] = useState(initialItems);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<TopPosition | null>(null);

  const byId = new Map(items.map((i) => [i.id, i]));
  const confirmed = plan.status === "confirmed";
  const groups = restOfDay(items, plan, date);

  async function applyPlan(run: () => Promise<DayActionOutcome>): Promise<boolean> {
    setError(null);
    try {
      const r = await run();
      if (!r.ok) {
        setError(r.message);
        return false;
      }
      setPlan(r.plan);
      return true;
    } catch {
      setError(FAILED);
      return false;
    }
  }

  async function setItemDone(id: string, done: boolean) {
    setError(null);
    try {
      const r = await onItemDone({ id, done });
      if (!r.ok) return setError(r.message);
      setItems((prev) => prev.map((i) => (i.id === id ? r.item : i)));
    } catch {
      setError(FAILED);
    }
  }

  const entryAt = (p: TopPosition) => plan.entries.find((e) => e.position === p);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4 pb-24 md:pb-8">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{formatDay(date)}</h1>
          <p className="text-sm text-ink-muted">{date}</p>
        </div>
        <nav aria-label="Day navigation" className="flex gap-1">
          <a className="inline-flex min-h-11 items-center rounded-md px-3 text-sm hover:bg-ink/5" href={`/day/${addDays(date, -1)}`}>
            ← Previous
          </a>
          <a className="inline-flex min-h-11 items-center rounded-md px-3 text-sm hover:bg-ink/5" href={`/day/${addDays(date, 1)}`}>
            Next →
          </a>
        </nav>
      </header>

      {error && (
        <p role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      <section aria-labelledby="top3-heading" className="flex flex-col gap-3">
        <div className="flex min-h-11 items-center justify-between gap-2">
          <h2 id="top3-heading" className="text-lg font-semibold">
            Top 3
          </h2>
          {confirmed ? (
            <Chip>Confirmed</Chip>
          ) : (
            <div className="flex items-center gap-2">
              <Chip>Draft</Chip>
              <Button
                variant="primary"
                disabled={plan.entries.length === 0}
                onClick={() => void applyPlan(() => onConfirm({ date }))}
              >
                Confirm
              </Button>
            </div>
          )}
        </div>
        <ol className="flex flex-col gap-2">
          {TOP_POSITIONS.map((position) => {
            const entry = entryAt(position);
            return (
              <li key={position} data-nav-row tabIndex={-1} className="rounded-lg">
                <Card className="flex items-center gap-3 p-3">
                  <span aria-hidden="true" className="w-5 text-center text-sm font-semibold text-ink-muted">
                    {position}
                  </span>
                  <div className="min-w-0 flex-1">
                    {entry ? (
                      <EntryRow
                        entry={entry}
                        date={date}
                        item={entry.item_id ? byId.get(entry.item_id) : undefined}
                        items={items}
                        onToggle={(done) =>
                          entry.item_id
                            ? void setItemDone(entry.item_id, done)
                            : void applyPlan(() => onTextDone({ date, position, done }))
                        }
                      />
                    ) : (
                      <p className="text-sm text-ink-muted">Nothing here yet</p>
                    )}
                  </div>
                  <Button variant="ghost" onClick={() => setPicking(position)} aria-label={`${entry ? "Swap" : "Pick"} position ${position}`}>
                    {entry ? "Swap" : "Pick"}
                  </Button>
                </Card>
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="rest-heading" className="flex flex-col gap-4">
        <h2 id="rest-heading" className="text-lg font-semibold">
          Rest of the day
        </h2>
        {groups.length === 0 && <p className="text-sm text-ink-muted">Nothing else is due.</p>}
        {groups.map((g) => (
          <section key={g.org} aria-label={getOrg(g.org).label} className="flex flex-col gap-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Chip org={g.org} />
              <span className="text-ink-muted">{g.items.length}</span>
            </h3>
            <ul className="flex flex-col">
              {g.items.map((item) => (
                <li key={item.id} data-nav-row tabIndex={-1} className="flex items-center justify-between gap-2 border-b border-line last:border-0">
                  <Checkbox
                    label={item.title}
                    checked={false}
                    onChange={() => void setItemDone(item.id, true)}
                  />
                  {item.due_date && (
                    <Chip tone={isOverdue(item.due_date, date) ? "danger" : "neutral"}>{item.due_date}</Chip>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>

      <SwapSheet
        position={picking}
        items={items}
        plan={plan}
        onClose={() => setPicking(null)}
        onChoose={async (position, choice) => {
          const ok = await applyPlan(() => onSwap({ date, position, choice }));
          if (ok) setPicking(null);
        }}
      />
    </div>
  );
}

function EntryRow({
  entry,
  item,
  items,
  date,
  onToggle,
}: {
  entry: DayPlanEntry;
  item: Item | undefined;
  items: Item[];
  date: string;
  onToggle: (done: boolean) => void;
}) {
  const title = entry.item_id ? (item?.title ?? "Missing item") : entry.text;
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <Checkbox label={title} checked={entryDone(entry, items, date)} onChange={(e) => onToggle(e.target.checked)} />
      {item ? <Chip org={item.org} /> : <Chip>Free text</Chip>}
    </div>
  );
}

function SwapSheet({
  position,
  items,
  plan,
  onClose,
  onChoose,
}: {
  position: TopPosition | null;
  items: Item[];
  plan: DayPlan;
  onClose: () => void;
  onChoose: (position: TopPosition, choice: { item_id: string } | { text: string }) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  if (position === null) return null;
  const q = query.trim();
  const taken = new Set(plan.entries.filter((e) => e.position !== position).flatMap((e) => (e.item_id ? [e.item_id] : [])));
  const matches = items
    .filter((i) => i.status === "open" && !taken.has(i.id) && i.title.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 20);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (q) void onChoose(position!, { text: q });
  }

  return (
    <Sheet open title={`Position ${position}`} onClose={() => { setQuery(""); onClose(); }}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <input
          aria-label="Search items or type free text"
          placeholder="Search items or type free text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-h-11 rounded-md border border-line bg-surface px-3 text-sm"
        />
        <ul className="flex flex-col">
          {matches.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                onClick={() => void onChoose(position, { item_id: i.id })}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-sm hover:bg-ink/5"
              >
                <span>{i.title}</span>
                <Chip org={i.org} />
              </button>
            </li>
          ))}
          {matches.length === 0 && <li className="px-2 py-2 text-sm text-ink-muted">No matching open items.</li>}
        </ul>
        <Button type="submit" variant="primary" disabled={!q}>
          {q ? `Use “${q}” as free text` : "Use as free text"}
        </Button>
      </form>
    </Sheet>
  );
}

function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}
