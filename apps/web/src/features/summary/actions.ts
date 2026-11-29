"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { idSchema, objectiveKindSchema, objectiveLevelSchema, type KeyResult, type Objective } from "@planner/domain/types";
import { getStore } from "@/store";
import { describeError } from "@/features/week/messages";

/** Every OKR action returns the full lists, so the page re-renders from one source. */
export type OkrOutcome =
  | { ok: true; objectives: Objective[]; keyResults: KeyResult[] }
  | { ok: false; message: string };

async function done(): Promise<OkrOutcome> {
  const store = getStore();
  const [objectives, keyResults] = await Promise.all([store.listObjectives(), store.listKeyResults()]);
  revalidatePath("/summary");
  revalidatePath("/week", "layout");
  return { ok: true, objectives, keyResults };
}

const fail = (message: string): OkrOutcome => ({ ok: false, message });

const newObjective = z.object({
  level: objectiveLevelSchema,
  period: z.string().trim().min(4).max(7),
  title: z.string().trim().min(1, "Title is required").max(160),
  parent_id: idSchema.nullable().default(null),
  kind: objectiveKindSchema.default("committed"),
});

export async function createObjectiveAction(input: unknown): Promise<OkrOutcome> {
  const p = newObjective.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await getStore().createObjective(p.data);
  return r.ok ? done() : fail(describeError(r.error));
}

const objectivePatch = z.object({
  id: idSchema,
  title: z.string().trim().min(1, "Title is required").max(160).optional(),
  parent_id: idSchema.nullable().optional(),
  kind: objectiveKindSchema.optional(),
});

export async function updateObjectiveAction(input: unknown): Promise<OkrOutcome> {
  const p = objectivePatch.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const { id, ...patch } = p.data;
  const r = await getStore().updateObjective(id, patch);
  return r.ok ? done() : fail(describeError(r.error));
}

export async function deleteObjectiveAction(id: unknown): Promise<OkrOutcome> {
  const p = idSchema.safeParse(id);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await getStore().deleteObjective(p.data);
  return r.ok ? done() : fail(describeError(r.error));
}

const newKr = z.object({
  objective_id: idSchema,
  label: z.string().trim().min(1, "Label is required").max(160),
  target: z.number().finite().positive("Target must be above 0"),
  current: z.number().finite().default(0),
});

export async function createKeyResultAction(input: unknown): Promise<OkrOutcome> {
  const p = newKr.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await getStore().createKeyResult(p.data);
  return r.ok ? done() : fail(describeError(r.error));
}

const krPatch = z.object({
  id: idSchema,
  label: z.string().trim().min(1).max(160).optional(),
  current: z.number().finite().optional(),
  target: z.number().finite().positive("Target must be above 0").optional(),
});

export async function updateKeyResultAction(input: unknown): Promise<OkrOutcome> {
  const p = krPatch.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const { id, ...patch } = p.data;
  const r = await getStore().updateKeyResult(id, patch);
  return r.ok ? done() : fail(describeError(r.error));
}

export async function deleteKeyResultAction(id: unknown): Promise<OkrOutcome> {
  const p = idSchema.safeParse(id);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await getStore().deleteKeyResult(p.data);
  return r.ok ? done() : fail(describeError(r.error));
}
