/**
 * Subcategories (the `category` field of an item): a user-editable list kept in
 * settings. Items store the category's stable `id`; the `label` can be renamed
 * without touching any item. A category can be retired: it can no longer be
 * chosen for new work, but items that already have it keep it and still show it.
 *
 * Not to be confused with the org (Truda, Theorem, Arena, Personal), which
 * DIRECTIVES also calls the "category" of an item.
 */
import { z } from "zod";
import { err, ok, type Result } from "./result";

export const categoryDefSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(40),
  retired: z.boolean(),
});
export type CategoryDef = z.infer<typeof categoryDefSchema>;
export const categoryListSchema = z.array(categoryDefSchema);

export type CategoryError = { code: "invalid"; message: string } | { code: "not_found"; id: string };

/** The list a fresh install starts with. */
export const DEFAULT_CATEGORIES: readonly CategoryDef[] = [
  ["fundraising", "Fundraising"],
  ["executive", "Executive"],
  ["finance", "Finance"],
  ["sales", "Sales"],
  ["product", "Product"],
  ["family", "Family"],
  ["self", "Self"],
].map(([id, label]) => ({ id: id!, label: label!, retired: false }));

/** `Business Dev & Ops` → `business-dev-ops`. */
export function slugify(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function checkLabel(list: readonly CategoryDef[], label: string, exceptId?: string): CategoryError | null {
  const trimmed = label.trim();
  if (!trimmed) return { code: "invalid", message: "A subcategory needs a name." };
  if (trimmed.length > 40) return { code: "invalid", message: "Keep the name to 40 characters." };
  if (slugify(trimmed) === "") return { code: "invalid", message: "Use letters or numbers in the name." };
  const clash = list.find((c) => c.id !== exceptId && c.label.toLowerCase() === trimmed.toLowerCase());
  if (clash) {
    return {
      code: "invalid",
      message: clash.retired
        ? `"${clash.label}" already exists but is retired. Restore it instead.`
        : `"${clash.label}" already exists.`,
    };
  }
  return null;
}

/** Add a category at the end. Its id is a slug of the label, made unique if needed. */
export function addCategory(list: readonly CategoryDef[], label: string): Result<CategoryDef[], CategoryError> {
  const bad = checkLabel(list, label);
  if (bad) return err(bad);
  const base = slugify(label);
  let id = base;
  for (let n = 2; list.some((c) => c.id === id); n++) id = `${base}-${n}`;
  return ok([...list.map((c) => ({ ...c })), { id, label: label.trim(), retired: false }]);
}

/** Change a category's label. Its id (what items store) never changes. */
export function renameCategory(list: readonly CategoryDef[], id: string, label: string): Result<CategoryDef[], CategoryError> {
  if (!list.some((c) => c.id === id)) return err({ code: "not_found", id });
  const bad = checkLabel(list, label, id);
  if (bad) return err(bad);
  return ok(list.map((c) => (c.id === id ? { ...c, label: label.trim() } : { ...c })));
}

/** Retire (or restore) a category. Items keep it either way. */
export function setCategoryRetired(list: readonly CategoryDef[], id: string, retired: boolean): Result<CategoryDef[], CategoryError> {
  if (!list.some((c) => c.id === id)) return err({ code: "not_found", id });
  return ok(list.map((c) => (c.id === id ? { ...c, retired } : { ...c })));
}

export const activeCategories = (list: readonly CategoryDef[]): CategoryDef[] => list.filter((c) => !c.retired);

/** The label for an id, falling back to the id itself for one that is no longer in the list. */
export function categoryLabel(list: readonly CategoryDef[], id: string | null): string | null {
  if (id === null) return null;
  return list.find((c) => c.id === id)?.label ?? id;
}

/**
 * May an item go from `current` to `next`? Clearing is always fine, an unchanged value is
 * always fine (even when retired), and a new value must be an existing, active category.
 */
export function checkItemCategory(
  list: readonly CategoryDef[],
  current: string | null,
  next: string | null,
): CategoryError | null {
  if (next === null || next === current) return null;
  const def = list.find((c) => c.id === next);
  if (!def) return { code: "invalid", message: "Unknown subcategory." };
  if (def.retired) return { code: "invalid", message: `"${def.label}" is retired, so it can't be chosen for more items.` };
  return null;
}
