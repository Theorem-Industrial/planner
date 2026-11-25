"use client";

import { useState, type FormEvent } from "react";
import type { CategoryDef } from "@planner/domain/categories";
import { Button, Chip } from "@/ui";
import { addCategoryAction, renameCategoryAction, retireCategoryAction, type CategoryOutcome } from "./actions";

export type CategorySettingsProps = {
  categories: CategoryDef[];
  /** How many items hold each subcategory id, to show what retiring affects. */
  usage?: Record<string, number>;
  onAdd?: (label: string) => Promise<CategoryOutcome>;
  onRename?: (id: string, label: string) => Promise<CategoryOutcome>;
  onRetire?: (id: string, retired: boolean) => Promise<CategoryOutcome>;
};

const FIELD = "min-h-11 min-w-0 flex-1 rounded-md border border-line bg-surface px-3 text-sm text-ink";

/** Add, rename and retire subcategories. Retired ones stay on the items that have them. */
export function CategorySettings({
  categories: initial,
  usage = {},
  onAdd = addCategoryAction,
  onRename = renameCategoryAction,
  onRetire = retireCategoryAction,
}: CategorySettingsProps) {
  const [categories, setCategories] = useState(initial);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [newLabel, setNewLabel] = useState("");

  async function apply(run: () => Promise<CategoryOutcome>, okText: string): Promise<boolean> {
    setMessage(null);
    try {
      const outcome = await run();
      if (!outcome.ok) {
        setMessage({ kind: "error", text: outcome.message });
        return false;
      }
      setCategories(outcome.categories);
      setMessage({ kind: "ok", text: okText });
      return true;
    } catch {
      setMessage({ kind: "error", text: "Could not save that change." });
      return false;
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await apply(() => onAdd(newLabel), `Added "${newLabel.trim()}".`)) setNewLabel("");
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-ink-muted">
        A subcategory is a second label on an item (for example Fundraising or Family), separate from its category
        (Truda, Theorem, Arena, Personal). Renaming changes the name everywhere. Retiring hides it from new choices;
        items that already have it keep it.
      </p>

      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={`rounded-lg px-3 py-2 text-sm ${message.kind === "error" ? "bg-danger/10 text-danger" : "bg-ink/5 text-ink-muted"}`}
        >
          {message.text}
        </p>
      )}

      <ul aria-label="Subcategories" className="flex flex-col gap-2">
        {categories.map((c) => (
          <CategoryRow
            key={`${c.id}:${c.label}`}
            category={c}
            count={usage[c.id] ?? 0}
            onRename={(label) => apply(() => onRename(c.id, label), `Renamed to "${label.trim()}".`)}
            onRetire={(retired) =>
              apply(() => onRetire(c.id, retired), retired ? `Retired "${c.label}".` : `Restored "${c.label}".`)
            }
          />
        ))}
      </ul>

      <form onSubmit={add} aria-label="Add subcategory" className="flex gap-2">
        <label className="sr-only" htmlFor="new-category">
          New subcategory
        </label>
        <input
          id="new-category"
          className={FIELD}
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="New subcategory"
          maxLength={40}
        />
        <Button type="submit" variant="primary">
          Add
        </Button>
      </form>
    </div>
  );
}

function CategoryRow({
  category,
  count,
  onRename,
  onRetire,
}: {
  category: CategoryDef;
  count: number;
  onRename: (label: string) => Promise<boolean>;
  onRetire: (retired: boolean) => Promise<boolean>;
}) {
  const [value, setValue] = useState(category.label);
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-2">
      <form
        className="flex min-w-0 flex-1 items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (value.trim() !== category.label && !(await onRename(value))) setValue(category.label);
        }}
      >
        <label className="sr-only" htmlFor={`cat-${category.id}`}>
          Name of {category.label}
        </label>
        <input
          id={`cat-${category.id}`}
          className={`${FIELD} ${category.retired ? "text-ink-muted line-through" : ""}`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={40}
        />
        <Button type="submit" variant="ghost" aria-label={`Save name of ${category.label}`}>
          Save
        </Button>
      </form>
      <span className="text-xs tabular-nums text-ink-muted">
        {count} {count === 1 ? "item" : "items"}
      </span>
      {category.retired && <Chip>retired</Chip>}
      <Button variant="ghost" onClick={() => onRetire(!category.retired)} aria-label={`${category.retired ? "Restore" : "Retire"} ${category.label}`}>
        {category.retired ? "Restore" : "Retire"}
      </Button>
    </li>
  );
}
