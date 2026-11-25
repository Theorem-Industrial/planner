import { describe, expect, it } from "vitest";
import {
  activeCategories,
  addCategory,
  categoryLabel,
  checkItemCategory,
  DEFAULT_CATEGORIES,
  renameCategory,
  setCategoryRetired,
  slugify,
  type CategoryDef,
} from "./categories";

const list = (): CategoryDef[] => DEFAULT_CATEGORIES.map((c) => ({ ...c }));
const value = <T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

describe("categories", () => {
  it("starts with the seven seeded subcategories, in order, all active", () => {
    expect(DEFAULT_CATEGORIES.map((c) => c.id)).toEqual(["fundraising", "executive", "finance", "sales", "product", "family", "self"]);
    expect(DEFAULT_CATEGORIES.map((c) => c.label)).toEqual(["Fundraising", "Executive", "Finance", "Sales", "Product", "Family", "Self"]);
    expect(DEFAULT_CATEGORIES.every((c) => !c.retired)).toBe(true);
  });

  it("slugifies a label", () => {
    expect(slugify("Business Dev & Ops")).toBe("business-dev-ops");
    expect(slugify("  Café  ")).toBe("cafe");
    expect(slugify("!!!")).toBe("");
  });

  it("adds a category at the end with a unique id", () => {
    const added = value(addCategory(list(), " Partnerships "));
    expect(added.at(-1)).toEqual({ id: "partnerships", label: "Partnerships", retired: false });
    expect(added).toHaveLength(8);
    const twice = value(addCategory(added.map((c) => (c.id === "partnerships" ? { ...c, label: "Old name" } : c)), "Partnerships"));
    expect(twice.at(-1)!.id).toBe("partnerships-2");
  });

  it("refuses an empty, over-long, symbol-only or duplicate name (case-insensitive, retired included)", () => {
    expect(addCategory(list(), "  ")).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(addCategory(list(), "x".repeat(41))).toMatchObject({ ok: false });
    expect(addCategory(list(), "???")).toMatchObject({ ok: false });
    expect(addCategory(list(), "SALES")).toEqual({ ok: false, error: { code: "invalid", message: '"Sales" already exists.' } });
    const retired = value(setCategoryRetired(list(), "sales", true));
    expect(addCategory(retired, "sales")).toMatchObject({ ok: false, error: { message: expect.stringContaining("retired") } });
  });

  it("renames the label but never the id, and refuses a clash or an unknown id", () => {
    const renamed = value(renameCategory(list(), "self", "Personal growth"));
    expect(renamed.find((c) => c.id === "self")).toEqual({ id: "self", label: "Personal growth", retired: false });
    expect(value(renameCategory(list(), "self", "SELF")).find((c) => c.id === "self")!.label).toBe("SELF"); // same name, new case
    expect(renameCategory(list(), "self", "Sales")).toMatchObject({ ok: false });
    expect(renameCategory(list(), "nope", "X")).toEqual({ ok: false, error: { code: "not_found", id: "nope" } });
  });

  it("retires and restores without removing anything", () => {
    const retired = value(setCategoryRetired(list(), "finance", true));
    expect(retired).toHaveLength(7);
    expect(retired.find((c) => c.id === "finance")!.retired).toBe(true);
    expect(activeCategories(retired).map((c) => c.id)).not.toContain("finance");
    expect(value(setCategoryRetired(retired, "finance", false)).find((c) => c.id === "finance")!.retired).toBe(false);
    expect(setCategoryRetired(list(), "nope", true)).toMatchObject({ ok: false });
  });

  it("does not mutate its input", () => {
    const l = list();
    const copy = structuredClone(l);
    addCategory(l, "New");
    renameCategory(l, "self", "Me");
    setCategoryRetired(l, "self", true);
    expect(l).toEqual(copy);
  });

  it("labels an id, falling back to the id when the category is gone", () => {
    expect(categoryLabel(list(), "sales")).toBe("Sales");
    expect(categoryLabel(list(), "gone")).toBe("gone");
    expect(categoryLabel(list(), null)).toBeNull();
  });

  it("checks what an item may be set to: clear, unchanged, or an active category", () => {
    const l = value(setCategoryRetired(list(), "finance", true));
    expect(checkItemCategory(l, "sales", null)).toBeNull();
    expect(checkItemCategory(l, null, "sales")).toBeNull();
    expect(checkItemCategory(l, "finance", "finance")).toBeNull(); // keeps a retired one
    expect(checkItemCategory(l, null, "finance")).toMatchObject({ code: "invalid", message: expect.stringContaining("retired") });
    expect(checkItemCategory(l, "sales", "finance")).not.toBeNull();
    expect(checkItemCategory(l, null, "nope")).toMatchObject({ code: "invalid" });
  });
});
