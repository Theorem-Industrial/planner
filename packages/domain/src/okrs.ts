/**
 * Objectives and key results (DIRECTIVES §3a, §5). Pure rules for creating and
 * editing them; the stores hold the rows.
 *
 * - An annual objective's period is a year (`2026`); a quarterly one's is a
 *   quarter (`2026-Q4`). Only a quarterly objective has a parent, and the parent
 *   must be an annual objective of the same year.
 * - A key result's target must be positive; `current` is any finite number and
 *   is edited by hand. Progress caps at 100% (see `keyResultProgress`).
 * - Deleting a key result unlinks the items that supported it. Deleting an
 *   objective deletes its key results (unlinking their items) and clears the
 *   parent of any quarterly objective that pointed at it.
 */
import type { DomainContext } from "./events";
import { isOrgId, type OrgId } from "./orgs";
import { err, ok, type Result } from "./result";
import { OBJECTIVE_KINDS, type KeyResult, type KeyResultStep, type Objective, type ObjectiveKind, type ObjectiveLevel } from "./types";

export type OkrError = { code: "invalid"; message: string } | { code: "not_found"; id: string };

const invalid = (message: string): OkrError => ({ code: "invalid", message });

const YEAR = /^\d{4}$/;
const QUARTER = /^(\d{4})-Q([1-4])$/;

export const periodYear = (period: string): string => period.slice(0, 4);

/** `2026` for annual, `2026-Q4` for quarterly. */
export function checkPeriod(level: ObjectiveLevel, period: string): OkrError | null {
  if (level === "annual" && !YEAR.test(period)) return invalid("An annual objective's period is a year, like 2026.");
  if (level === "quarterly" && !QUARTER.test(period)) return invalid("A quarterly objective's period is a quarter, like 2026-Q4.");
  return null;
}

function checkParent(
  level: ObjectiveLevel,
  period: string,
  parent_id: string | null,
  objectives: readonly Objective[],
  selfId?: string,
): OkrError | null {
  if (parent_id === null) return null;
  if (level !== "quarterly") return invalid("Only a quarterly objective supports an annual one.");
  if (parent_id === selfId) return invalid("An objective cannot support itself.");
  const parent = objectives.find((o) => o.id === parent_id);
  if (!parent) return { code: "not_found", id: parent_id };
  if (parent.level !== "annual") return invalid("A quarterly objective supports an annual objective.");
  if (periodYear(parent.period) !== periodYear(period)) return invalid("The annual objective must be for the same year.");
  return null;
}

export type NewObjective = { org?: OrgId; level: ObjectiveLevel; period: string; title: string; parent_id?: string | null; kind?: ObjectiveKind };

const badKind = (kind: unknown) => kind !== undefined && !OBJECTIVE_KINDS.includes(kind as ObjectiveKind);

export function newObjective(
  input: NewObjective,
  objectives: readonly Objective[],
  ctx: DomainContext,
): Result<Objective, OkrError> {
  const title = input.title?.trim() ?? "";
  if (!title) return err(invalid("Title is required"));
  if (input.level !== "annual" && input.level !== "quarterly") return err(invalid("Level is annual or quarterly"));
  if (badKind(input.kind)) return err(invalid("Kind is committed or aspirational"));
  if (input.org !== undefined && !isOrgId(input.org)) return err(invalid("Unknown org"));
  const bad = checkPeriod(input.level, input.period) ?? checkParent(input.level, input.period, input.parent_id ?? null, objectives);
  if (bad) return err(bad);
  return ok({
    id: ctx.newId(),
    org: input.org ?? "truda",
    level: input.level,
    kind: input.kind ?? "committed",
    parent_id: input.parent_id ?? null,
    period: input.period,
    title,
    updated_at: ctx.now,
  });
}

export type ObjectivePatch = { org?: OrgId; title?: string; parent_id?: string | null; kind?: ObjectiveKind };

export function editObjective(
  current: Objective,
  patch: ObjectivePatch,
  objectives: readonly Objective[],
  ctx: DomainContext,
): Result<Objective, OkrError> {
  const title = patch.title === undefined ? current.title : patch.title.trim();
  if (!title) return err(invalid("Title is required"));
  const parent_id = patch.parent_id === undefined ? current.parent_id : patch.parent_id;
  if (badKind(patch.kind)) return err(invalid("Kind is committed or aspirational"));
  const kind = patch.kind ?? current.kind;
  const org = patch.org ?? current.org;
  if (!isOrgId(org)) return err(invalid("Unknown org"));
  const bad = checkParent(current.level, current.period, parent_id, objectives, current.id);
  if (bad) return err(bad);
  if (title === current.title && parent_id === current.parent_id && kind === current.kind && org === current.org) return ok(current);
  return ok({ ...current, org, title, parent_id, kind, updated_at: ctx.now });
}

function checkNumbers(current: number, target: number): OkrError | null {
  if (!Number.isFinite(current)) return invalid("Current must be a number");
  if (!Number.isFinite(target) || target <= 0) return invalid("Target must be a number above 0");
  return null;
}

/** Trimmed steps with the blank lines dropped. */
const cleanSteps = (steps: readonly KeyResultStep[]): KeyResultStep[] =>
  steps.map((s) => ({ text: s.text.trim(), done: s.done })).filter((s) => s.text !== "");

export type NewKeyResult = { objective_id: string; label: string; target: number; current?: number; steps?: KeyResultStep[] };

export function newKeyResult(
  input: NewKeyResult,
  objectives: readonly Objective[],
  ctx: DomainContext,
): Result<KeyResult, OkrError> {
  if (!objectives.some((o) => o.id === input.objective_id)) return err({ code: "not_found", id: input.objective_id });
  const label = input.label?.trim() ?? "";
  if (!label) return err(invalid("Label is required"));
  const current = input.current ?? 0;
  const bad = checkNumbers(current, input.target);
  if (bad) return err(bad);
  return ok({ id: ctx.newId(), objective_id: input.objective_id, label, current, target: input.target, steps: cleanSteps(input.steps ?? []), updated_at: ctx.now });
}

export type KeyResultPatch = { label?: string; current?: number; target?: number; steps?: KeyResultStep[] };

export function editKeyResult(current: KeyResult, patch: KeyResultPatch, ctx: DomainContext): Result<KeyResult, OkrError> {
  const label = patch.label === undefined ? current.label : patch.label.trim();
  if (!label) return err(invalid("Label is required"));
  const cur = patch.current ?? current.current;
  const target = patch.target ?? current.target;
  const bad = checkNumbers(cur, target);
  if (bad) return err(bad);
  const steps = patch.steps === undefined ? current.steps : cleanSteps(patch.steps);
  const sameSteps = JSON.stringify(steps) === JSON.stringify(current.steps);
  if (label === current.label && cur === current.current && target === current.target && sameSteps) return ok(current);
  return ok({ ...current, label, current: cur, target, steps, updated_at: ctx.now });
}

/** What deleting an objective removes: its key results, and the parent links pointing at it. */
export function objectiveCascade(id: string, objectives: readonly Objective[], keyResults: readonly KeyResult[]) {
  return {
    keyResultIds: keyResults.filter((k) => k.objective_id === id).map((k) => k.id),
    orphanIds: objectives.filter((o) => o.parent_id === id).map((o) => o.id),
  };
}

/** Objectives for a period, in creation order. */
export const objectivesFor = (objectives: readonly Objective[], period: string) =>
  objectives.filter((o) => o.period === period);

// ---------- Measure What Matters scoring ----------

/** Doerr's grading bands: 0.7–1.0 green, 0.4–0.6 yellow, 0.0–0.3 red. */
export type ScoreBand = "green" | "yellow" | "red";

export const SCORE_BAND_LABEL: Record<ScoreBand, string> = {
  green: "On track",
  yellow: "Progress, short of target",
  red: "Off track",
};

/** What a successful score is for each kind. */
export const KIND_EXPECTATION: Record<ObjectiveKind, number> = { committed: 1, aspirational: 0.7 };

/** A key result's score, 0.0–1.0 in tenths: current / target, capped. A target of 0 or less scores 0. */
export function keyResultScore(kr: Pick<KeyResult, "current" | "target">): number {
  if (!(kr.target > 0) || !Number.isFinite(kr.current)) return 0;
  const ratio = Math.min(Math.max(kr.current / kr.target, 0), 1);
  return Math.floor(ratio * 10 + 1e-9) / 10;
}

/** An objective's score: the average of its key results' scores, in tenths, or null with none. */
export function objectiveScore(objective: Pick<Objective, "id">, keyResults: readonly KeyResult[]): number | null {
  const own = keyResults.filter((k) => k.objective_id === objective.id);
  if (own.length === 0) return null;
  const avg = own.reduce((sum, k) => sum + keyResultScore(k), 0) / own.length;
  return Math.round(avg * 10) / 10;
}

export function scoreBand(score: number): ScoreBand {
  if (score >= 0.7) return "green";
  if (score >= 0.4) return "yellow";
  return "red";
}

/** Whether the score meets what the kind expects (1.0 committed, 0.7 aspirational). */
export const meetsExpectation = (kind: ObjectiveKind, score: number) => score >= KIND_EXPECTATION[kind];

/** Measure What Matters guidance: 3–5 objectives per period and 3–5 key results per objective. */
export const OKR_GUIDANCE = { min: 3, max: 5 } as const;

/** A gentle nudge when a period or objective is outside 3–5, or null. */
export function countHint(count: number, what: "objectives" | "key results"): string | null {
  if (count === 0) return null;
  if (count > OKR_GUIDANCE.max) return `${count} ${what}: Measure What Matters suggests at most ${OKR_GUIDANCE.max}. Fewer means more focus.`;
  if (count < OKR_GUIDANCE.min && what === "key results") return `Add ${OKR_GUIDANCE.min - count} more: 3–5 key results make progress measurable.`;
  return null;
}
