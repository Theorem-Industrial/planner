import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getStore } from "@/store";
import { addCategoryAction, renameCategoryAction, retireCategoryAction } from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe("subcategory server actions", () => {
  const saved = { s: process.env.PLANNER_STORE, f: process.env.PLANNER_DATA_FILE };
  beforeEach(() => {
    process.env.PLANNER_STORE = "file";
    process.env.PLANNER_DATA_FILE = join(mkdtempSync(join(tmpdir(), "settings-actions-")), "planner.json");
  });
  afterEach(() => {
    for (const [k, v] of [["PLANNER_STORE", saved.s], ["PLANNER_DATA_FILE", saved.f]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("adds, renames and retires, returning the new list each time", async () => {
    const added = await addCategoryAction("  Partnerships ");
    expect(added.ok && added.categories.at(-1)).toEqual({ id: "partnerships", label: "Partnerships", retired: false });
    const renamed = await renameCategoryAction("partnerships", "Alliances");
    expect(renamed.ok && renamed.categories.find((c) => c.id === "partnerships")!.label).toBe("Alliances");
    const retired = await retireCategoryAction("partnerships", true);
    expect(retired.ok && retired.categories.find((c) => c.id === "partnerships")!.retired).toBe(true);
    expect((await getStore().listCategories()).find((c) => c.id === "partnerships")).toEqual({ id: "partnerships", label: "Alliances", retired: true });
  });

  it("validates input at the boundary and says why a change is refused", async () => {
    expect(await addCategoryAction("   ")).toEqual({ ok: false, message: expect.stringContaining("needs a name") });
    expect(await addCategoryAction("x".repeat(41))).toEqual({ ok: false, message: expect.stringContaining("40 characters") });
    expect(await addCategoryAction(42)).toMatchObject({ ok: false });
    expect(await addCategoryAction("Sales")).toEqual({ ok: false, message: '"Sales" already exists.' });
    expect(await renameCategoryAction("self", "Sales")).toEqual({ ok: false, message: '"Sales" already exists.' });
    expect(await renameCategoryAction("nope", "X")).toEqual({ ok: false, message: "That subcategory does not exist." });
    expect(await retireCategoryAction("nope", true)).toEqual({ ok: false, message: "That subcategory does not exist." });
    expect(await retireCategoryAction("self", "yes")).toMatchObject({ ok: false });
    expect((await getStore().listCategories()).length).toBe(7);
  });
});
