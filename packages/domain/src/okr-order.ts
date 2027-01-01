/**
 * Moving objectives, key results and KPIs on Summary. Pure rules; each returns the whole list in
 * its new order, and the stores save that order.
 *
 * - An objective moves within its period, in its own org's column or another's. Its key results go with it.
 * - A key result moves within its objective or to another one, and keeps its numbers, steps and linked items.
 * - A KPI moves within its org or to another one.
 */
import type { DomainContext } from "./events";
import type { OkrError } from "./okrs";
import { isOrgId, type OrgId } from "./orgs";
import { err, ok, type Result } from "./result";
import type { KeyResult, Kpi, Objective } from "./types";

/** Where to land: next to another row of the destination, or null for the end of it. */
export type Anchor = { id: string; side: "before" | "after" } | null;
export type ObjectiveMove = { org: OrgId; anchor: Anchor };
export type KeyResultMove = { objective_id: string; anchor: Anchor };
export type KpiMove = { org: OrgId; anchor: Anchor };

const notFound = (id: string): Result<never, OkrError> => err({ code: "not_found", id });
const invalid = (message: string): Result<never, OkrError> => err({ code: "invalid", message });

function place<T extends { id: string }>(list: readonly T[], moved: T, anchor: Anchor, belongs: (row: T) => boolean): Result<T[], OkrError> {
  if (anchor?.id === moved.id) return ok(list.map((r) => (r.id === moved.id ? moved : r)));
  const rest = list.filter((r) => r.id !== moved.id);
  if (!anchor) return ok([...rest, moved]);
  const at = rest.findIndex((r) => r.id === anchor.id);
  if (at === -1) return notFound(anchor.id);
  if (!belongs(rest[at]!)) return invalid("That spot is in a different list");
  rest.splice(anchor.side === "before" ? at : at + 1, 0, moved);
  return ok(rest);
}

export function moveObjective(list: readonly Objective[], id: string, to: ObjectiveMove, ctx: Pick<DomainContext, "now">): Result<Objective[], OkrError> {
  const o = list.find((x) => x.id === id);
  if (!o) return notFound(id);
  if (!isOrgId(to.org)) return invalid("Unknown org");
  const moved = o.org === to.org ? o : { ...o, org: to.org, updated_at: ctx.now };
  return place(list, moved, to.anchor, (r) => r.org === to.org && r.period === o.period);
}

export function moveKeyResult(
  list: readonly KeyResult[],
  objectives: readonly Objective[],
  id: string,
  to: KeyResultMove,
  ctx: Pick<DomainContext, "now">,
): Result<KeyResult[], OkrError> {
  const k = list.find((x) => x.id === id);
  if (!k) return notFound(id);
  if (!objectives.some((o) => o.id === to.objective_id)) return notFound(to.objective_id);
  const moved = k.objective_id === to.objective_id ? k : { ...k, objective_id: to.objective_id, updated_at: ctx.now };
  return place(list, moved, to.anchor, (r) => r.objective_id === to.objective_id);
}

export function moveKpi(list: readonly Kpi[], id: string, to: KpiMove, ctx: Pick<DomainContext, "now">): Result<Kpi[], OkrError> {
  const k = list.find((x) => x.id === id);
  if (!k) return notFound(id);
  if (!isOrgId(to.org)) return invalid("Unknown org");
  const moved = k.org === to.org ? k : { ...k, org: to.org, updated_at: ctx.now };
  return place(list, moved, to.anchor, (r) => r.org === to.org);
}
