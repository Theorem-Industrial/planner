"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { idSchema, isoDateSchema, topPositionSchema, type DayPlan, type Item } from "@planner/domain/types";
import { getStore } from "@/store";
import { describeError } from "../week/messages";

export type DayActionOutcome = { ok: true; plan: DayPlan } | { ok: false; message: string };
export type DayItemOutcome = { ok: true; item: Item } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });

const dateInput = z.object({ date: isoDateSchema });

/** Server action: confirm the day's top 3 (the suggested draft if nothing is stored). */
export async function confirmDayAction(input: unknown): Promise<DayActionOutcome> {
  const p = dateInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await getStore().confirmDayPlan(p.data.date);
  if (!r.ok) return fail(describeError(r.error));
  revalidatePath("/day", "layout");
  return { ok: true, plan: r.value };
}

const swapInput = z.object({
  date: isoDateSchema,
  position: topPositionSchema,
  choice: z.union([
    z.object({ item_id: idSchema }),
    z.object({ text: z.string().trim().min(1, "Type something first").max(200) }),
  ]),
});

/** Server action: put an open item or free text at a top-3 position. */
export async function swapEntryAction(input: unknown): Promise<DayActionOutcome> {
  const p = swapInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await getStore().swapDayPlanEntry(p.data.date, p.data.position, p.data.choice);
  if (!r.ok) return fail(describeError(r.error));
  revalidatePath("/day", "layout");
  return { ok: true, plan: r.value };
}

const textDoneInput = z.object({ date: isoDateSchema, position: topPositionSchema, done: z.boolean() });

/** Server action: tick a free-text top-3 entry. */
export async function setTextDoneAction(input: unknown): Promise<DayActionOutcome> {
  const p = textDoneInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await getStore().setDayPlanTextDone(p.data.date, p.data.position, p.data.done);
  if (!r.ok) return fail(describeError(r.error));
  revalidatePath("/day", "layout");
  return { ok: true, plan: r.value };
}

const itemDoneInput = z.object({ id: idSchema, done: z.boolean() });

/** Server action: tick or untick an item (open ⇄ done). */
export async function setItemDoneAction(input: unknown): Promise<DayItemOutcome> {
  const p = itemDoneInput.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await getStore().updateItem(p.data.id, { status: p.data.done ? "done" : "open" });
  if (!r.ok) return fail(describeError(r.error));
  revalidatePath("/day", "layout");
  revalidatePath("/items", "layout");
  return { ok: true, item: r.value };
}
