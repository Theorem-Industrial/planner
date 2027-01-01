"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  idSchema,
  keyResultStepSchema,
  kpiBetterSchema,
  kpiUnitSchema,
  objectiveKindSchema,
  objectiveLevelSchema,
  orgIdSchema,
  type KeyResult,
  type Kpi,
  type Objective,
} from "@planner/domain/types";
import type { StoreResult } from "@planner/domain/store/planner-store";
import { describeError } from "@/features/week/messages";
import { getStore } from "@/store";

/** Every Summary action returns the full lists, so the page re-renders from one source. */
export type OkrOutcome =
  | { ok: true; objectives: Objective[]; keyResults: KeyResult[]; kpis: Kpi[] }
  | { ok: false; message: string };

export type LayoutOutcome = { ok: true } | { ok: false; message: string };

const layoutInput = z.object({ order: z.array(orgIdSchema).max(10), minimized: z.array(orgIdSchema).max(10) });

const fail = (message: string): OkrOutcome => ({ ok: false, message });

/** Validate the input, run the store call, then return the fresh lists. */
async function act<T>(schema: z.ZodType<T>, input: unknown, call: (data: T) => Promise<StoreResult<unknown>>): Promise<OkrOutcome> {
  const p = schema.safeParse(input);
  if (!p.success) return fail(z.prettifyError(p.error));
  const r = await call(p.data);
  if (!r.ok) return fail(describeError(r.error));
  const store = getStore();
  const [objectives, keyResults, kpis] = await Promise.all([store.listObjectives(), store.listKeyResults(), store.listKpis()]);
  revalidatePath("/summary");
  revalidatePath("/week", "layout");
  return { ok: true, objectives, keyResults, kpis };
}

const title = z.string().trim().min(1, "Title is required").max(160);
const label = z.string().trim().min(1, "Label is required").max(160);
const target = z.number().finite().positive("Target must be above 0");
const steps = z.array(keyResultStepSchema).max(12, "At most 12 steps");
const reading = z.number().finite().nullable();

const newObjective = z.object({
  org: orgIdSchema,
  level: objectiveLevelSchema,
  period: z.string().trim().min(4).max(7),
  title,
  parent_id: idSchema.nullable().default(null),
  kind: objectiveKindSchema.default("committed"),
});
const objectivePatch = z.object({
  id: idSchema,
  org: orgIdSchema.optional(),
  title: title.optional(),
  parent_id: idSchema.nullable().optional(),
  kind: objectiveKindSchema.optional(),
});
const newKr = z.object({ objective_id: idSchema, label, target, current: z.number().finite().default(0), steps: steps.default([]) });
const krPatch = z.object({ id: idSchema, label: label.optional(), current: z.number().finite().optional(), target: target.optional(), steps: steps.optional() });
const newKpi = z.object({ org: orgIdSchema, label, unit: kpiUnitSchema, better: kpiBetterSchema, current: reading, target: target.nullable() });
const kpiPatch = z.object({
  id: idSchema,
  label: label.optional(),
  unit: kpiUnitSchema.optional(),
  better: kpiBetterSchema.optional(),
  current: reading.optional(),
  target: target.nullable().optional(),
});

/** Save the column order and which columns are minimized. */
export async function saveLayoutAction(input: unknown): Promise<LayoutOutcome> {
  const p = layoutInput.safeParse(input);
  if (!p.success) return { ok: false, message: z.prettifyError(p.error) };
  const r = await getStore().saveSummaryLayout(p.data);
  if (!r.ok) return { ok: false, message: describeError(r.error) };
  revalidatePath("/summary");
  return { ok: true };
}

const anchor = z.object({ id: idSchema, side: z.enum(["before", "after"]) }).nullable();
const orgMove = z.object({ id: idSchema, org: orgIdSchema, anchor });
const krMove = z.object({ id: idSchema, objective_id: idSchema, anchor });

export async function moveObjectiveAction(input: unknown): Promise<OkrOutcome> {
  return act(orgMove, input, ({ id, ...to }) => getStore().moveObjective(id, to));
}
export async function moveKeyResultAction(input: unknown): Promise<OkrOutcome> {
  return act(krMove, input, ({ id, ...to }) => getStore().moveKeyResult(id, to));
}
export async function moveKpiAction(input: unknown): Promise<OkrOutcome> {
  return act(orgMove, input, ({ id, ...to }) => getStore().moveKpi(id, to));
}
export async function createObjectiveAction(input: unknown): Promise<OkrOutcome> {
  return act(newObjective, input, (d) => getStore().createObjective(d));
}
export async function updateObjectiveAction(input: unknown): Promise<OkrOutcome> {
  return act(objectivePatch, input, ({ id, ...patch }) => getStore().updateObjective(id, patch));
}
export async function deleteObjectiveAction(id: unknown): Promise<OkrOutcome> {
  return act(idSchema, id, (d) => getStore().deleteObjective(d));
}
export async function createKeyResultAction(input: unknown): Promise<OkrOutcome> {
  return act(newKr, input, (d) => getStore().createKeyResult(d));
}
export async function updateKeyResultAction(input: unknown): Promise<OkrOutcome> {
  return act(krPatch, input, ({ id, ...patch }) => getStore().updateKeyResult(id, patch));
}
export async function deleteKeyResultAction(id: unknown): Promise<OkrOutcome> {
  return act(idSchema, id, (d) => getStore().deleteKeyResult(d));
}
export async function createKpiAction(input: unknown): Promise<OkrOutcome> {
  return act(newKpi, input, (d) => getStore().createKpi(d));
}
export async function updateKpiAction(input: unknown): Promise<OkrOutcome> {
  return act(kpiPatch, input, ({ id, ...patch }) => getStore().updateKpi(id, patch));
}
export async function deleteKpiAction(id: unknown): Promise<OkrOutcome> {
  return act(idSchema, id, (d) => getStore().deleteKpi(d));
}
