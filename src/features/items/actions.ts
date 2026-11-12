"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { idSchema } from "@/domain/types";
import { getStore } from "@/store";

export type ItemActionOutcome = { ok: true } | { ok: false; message: string };

async function setStatus(raw: unknown, status: "done" | "dropped"): Promise<ItemActionOutcome> {
  const parsed = idSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: z.prettifyError(parsed.error) };
  const result = await getStore().updateItem(parsed.data, { status });
  if (!result.ok) {
    const e = result.error;
    return { ok: false, message: "message" in e ? e.message : "Could not update the item" };
  }
  revalidatePath("/items", "layout");
  return { ok: true };
}

/** Server action: mark an item done. */
export async function markDoneAction(id: unknown): Promise<ItemActionOutcome> {
  return setStatus(id, "done");
}

/** Server action: drop an item. */
export async function dropItemAction(id: unknown): Promise<ItemActionOutcome> {
  return setStatus(id, "dropped");
}
