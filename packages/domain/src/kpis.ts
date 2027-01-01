/**
 * KPIs: the numbers watched per org between OKR check-ins. Pure rules; the stores hold the rows.
 *
 * - `current` is null until the first reading, `target` is null when the number is only watched.
 * - Percent KPIs are stored as shown (60 means 60%).
 * - Health compares current with target, inverted when lower is better: 90%+ green, 70%+ yellow.
 */
import type { DomainContext } from "./events";
import type { ScoreBand } from "./okrs";
import { isOrgId, type OrgId } from "./orgs";
import { err, ok, type Result } from "./result";
import { KPI_BETTER, KPI_UNITS, type Kpi, type KpiBetter, type KpiUnit } from "./types";

export type KpiError = { code: "invalid"; message: string } | { code: "not_found"; id: string };

export type NewKpi = { org: OrgId; label: string; unit?: KpiUnit; better?: KpiBetter; current?: number | null; target?: number | null };
export type KpiPatch = Partial<Omit<NewKpi, "org">>;

function check(k: Kpi): Result<Kpi, KpiError> {
  const bad = (message: string) => err({ code: "invalid" as const, message });
  if (!isOrgId(k.org)) return bad("Unknown org");
  if (!k.label) return bad("Label is required");
  if (!KPI_UNITS.includes(k.unit)) return bad("Unit is number, usd or percent");
  if (!KPI_BETTER.includes(k.better)) return bad("Better is higher or lower");
  if (k.current !== null && !Number.isFinite(k.current)) return bad("Current must be a number");
  if (k.target !== null && (!Number.isFinite(k.target) || k.target <= 0)) return bad("Target must be a number above 0");
  return ok(k);
}

export function newKpi(input: NewKpi, ctx: DomainContext): Result<Kpi, KpiError> {
  return check({
    id: ctx.newId(),
    org: input.org,
    label: input.label?.trim() ?? "",
    unit: input.unit ?? "number",
    better: input.better ?? "higher",
    current: input.current ?? null,
    target: input.target ?? null,
    updated_at: ctx.now,
  });
}

export function editKpi(current: Kpi, patch: KpiPatch, ctx: DomainContext): Result<Kpi, KpiError> {
  return check({
    ...current,
    label: patch.label === undefined ? current.label : patch.label.trim(),
    unit: patch.unit ?? current.unit,
    better: patch.better ?? current.better,
    current: patch.current === undefined ? current.current : patch.current,
    target: patch.target === undefined ? current.target : patch.target,
    updated_at: ctx.now,
  });
}

/** How close a KPI is to its target as a ratio (1 = on target), or null without both numbers. */
export function kpiRatio(k: Pick<Kpi, "current" | "target" | "better">): number | null {
  if (k.current === null || k.target === null || k.target <= 0) return null;
  if (k.better === "lower") return k.current <= 0 ? 1 : k.target / k.current;
  return Math.max(k.current / k.target, 0);
}

export function kpiBand(k: Pick<Kpi, "current" | "target" | "better">): ScoreBand | null {
  const r = kpiRatio(k);
  if (r === null) return null;
  return r >= 0.9 ? "green" : r >= 0.7 ? "yellow" : "red";
}
