/** Where a drag on Summary may land, and what it does. Pure, so the page and the tests share it. */
import type { Anchor, KeyResultMove, KpiMove, ObjectiveMove } from "@planner/domain/okr-order";
import type { OrgId } from "@planner/domain/orgs";
import type { SummaryLayout } from "@planner/domain/summary-layout";
import type { KeyResult, Kpi, Objective } from "@planner/domain/types";

/** A row, or `org`: a whole column. */
export type RowKind = "obj" | "kr" | "kpi";
export type DragKind = RowKind | "org";
export const dropId = (kind: DragKind | "col", id: string) => `${kind}:${id}`;
export function parseDrop(dropId: string): { kind: DragKind | "col"; id: string } {
  const i = dropId.indexOf(":");
  return { kind: dropId.slice(0, i) as DragKind | "col", id: dropId.slice(i + 1) };
}

/** What each kind can be dropped on. */
const TARGETS: Record<DragKind, readonly string[]> = { obj: ["obj", "col"], kr: ["kr", "obj", "col"], kpi: ["kpi", "col"], org: ["col"] };
export const canTarget = (activeId: string, overId: string) =>
  TARGETS[parseDrop(activeId).kind as DragKind].includes(parseDrop(overId).kind);

export type Lists = { objectives: readonly Objective[]; keyResults: readonly KeyResult[]; kpis: readonly Kpi[]; layout: SummaryLayout };
export type SummaryMove =
  | { kind: "org"; id: OrgId; anchor: Anchor }
  | ({ kind: "obj"; id: string } & ObjectiveMove)
  | ({ kind: "kr"; id: string } & KeyResultMove)
  | ({ kind: "kpi"; id: string } & KpiMove);
export type DropPlan = { ok: true; move: SummaryMove } | { ok: false; message: string } | null;

/** Over a neighbour below in the same list, land after it; otherwise take its place. */
function beside(list: readonly { id: string }[], id: string, target: string, sameGroup: boolean): Anchor {
  const at = (x: string) => list.findIndex((r) => r.id === x);
  return { id: target, side: sameGroup && at(id) < at(target) ? "after" : "before" };
}

/** The move a drop makes, a reason it can't, or null when nothing would change. */
export function planDrop({ objectives, keyResults, kpis, layout }: Lists, activeId: string, overId: string | null): DropPlan {
  if (!overId || overId === activeId || !canTarget(activeId, overId)) return null;
  const { kind, id } = parseDrop(activeId);
  const over = parseDrop(overId);

  if (kind === "org") {
    if (id === over.id) return null;
    return { ok: true, move: { kind, id: id as OrgId, anchor: beside(layout.order.map((o) => ({ id: o })), id, over.id, true) } };
  }
  if (kind === "obj") {
    const o = objectives.find((x) => x.id === id);
    if (!o) return null;
    if (over.kind === "col") return o.org === over.id ? null : { ok: true, move: { kind, id, org: over.id as OrgId, anchor: null } };
    const t = objectives.find((x) => x.id === over.id);
    if (!t) return null;
    if (t.period !== o.period) return { ok: false, message: "Objectives can only be reordered within the same year or quarter." };
    return { ok: true, move: { kind, id, org: t.org, anchor: beside(objectives, id, t.id, t.org === o.org) } };
  }
  if (kind === "kr") {
    const k = keyResults.find((x) => x.id === id);
    if (!k) return null;
    if (over.kind === "col") {
      const own = objectives.find((o) => o.id === k.objective_id)?.org === over.id;
      return own ? null : { ok: false, message: "Drop a key result on an objective." };
    }
    if (over.kind === "obj") return k.objective_id === over.id ? null : { ok: true, move: { kind, id, objective_id: over.id, anchor: null } };
    const t = keyResults.find((x) => x.id === over.id);
    return t ? { ok: true, move: { kind, id, objective_id: t.objective_id, anchor: beside(keyResults, id, t.id, t.objective_id === k.objective_id) } } : null;
  }
  const k = kpis.find((x) => x.id === id);
  if (!k) return null;
  if (over.kind === "col") return k.org === over.id ? null : { ok: true, move: { kind: "kpi", id, org: over.id as OrgId, anchor: null } };
  const t = kpis.find((x) => x.id === over.id);
  return t ? { ok: true, move: { kind: "kpi", id, org: t.org, anchor: beside(kpis, id, t.id, t.org === k.org) } } : null;
}

/** The stops the arrow keys visit, column by column. */
export function keyboardOrder({ objectives, keyResults, kpis, layout }: Lists, activeId: string, period: string): string[] {
  const { kind } = parseDrop(activeId);
  return layout.order.flatMap((org) => {
    const col = dropId("col", org);
    if (kind === "org") return [col];
    if (layout.minimized.includes(org)) return kind === "kr" ? [] : [col];
    if (kind === "kpi") return [...kpis.filter((k) => k.org === org).map((k) => dropId("kpi", k.id)), col];
    const own = objectives.filter((o) => o.org === org && o.period === period);
    if (kind === "obj") return [...own.map((o) => dropId("obj", o.id)), col];
    return own.flatMap((o) => [...keyResults.filter((k) => k.objective_id === o.id).map((k) => dropId("kr", k.id)), dropId("obj", o.id)]);
  });
}
