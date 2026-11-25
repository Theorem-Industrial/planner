"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { CategoryDef } from "@planner/domain/categories";
import { getStore } from "@/store";

export type CategoryOutcome = { ok: true; categories: CategoryDef[] } | { ok: false; message: string };

const label = z.string().trim().min(1, "A subcategory needs a name.").max(40, "Keep the name to 40 characters.");
const id = z.string().min(1);

async function finish(
  run: (store: ReturnType<typeof getStore>) => ReturnType<ReturnType<typeof getStore>["addCategory"]>,
): Promise<CategoryOutcome> {
  const r = await run(getStore());
  if (!r.ok) return { ok: false, message: "message" in r.error ? r.error.message : "That subcategory does not exist." };
  for (const path of ["/settings", "/week", "/items"]) revalidatePath(path, "layout");
  return { ok: true, categories: r.value };
}

/** Server action: add a subcategory at the end of the list. */
export async function addCategoryAction(input: unknown): Promise<CategoryOutcome> {
  const p = label.safeParse(input);
  if (!p.success) return { ok: false, message: z.prettifyError(p.error) };
  return finish((store) => store.addCategory(p.data));
}

/** Server action: rename a subcategory (its id, which items hold, stays). */
export async function renameCategoryAction(categoryId: unknown, name: unknown): Promise<CategoryOutcome> {
  const i = id.safeParse(categoryId);
  const n = label.safeParse(name);
  if (!i.success || !n.success) return { ok: false, message: n.success ? "Unknown subcategory." : z.prettifyError(n.error) };
  return finish((store) => store.renameCategory(i.data, n.data));
}

/** Server action: retire or restore a subcategory. Items that have it keep it. */
export async function retireCategoryAction(categoryId: unknown, retired: unknown): Promise<CategoryOutcome> {
  const i = id.safeParse(categoryId);
  const r = z.boolean().safeParse(retired);
  if (!i.success || !r.success) return { ok: false, message: "Unknown subcategory." };
  return finish((store) => store.setCategoryRetired(i.data, r.data));
}
