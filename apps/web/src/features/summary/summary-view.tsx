"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { kpiBand } from "@planner/domain/kpis";
import { keyResultScore, KIND_EXPECTATION, objectiveScore, SCORE_BAND_LABEL, scoreBand, type ScoreBand } from "@planner/domain/okrs";
import { getOrg, ORGS, type OrgId } from "@planner/domain/orgs";
import { OFF_FOCUS_THRESHOLD, type WeeklySignal } from "@planner/domain/signal";
import type { Bar, SummarySection } from "@planner/domain/summary";
import { DEFAULT_SUMMARY_LAYOUT, moveColumn, toggleColumn, type SummaryLayout } from "@planner/domain/summary-layout";
import { moveKeyResult, moveKpi, moveObjective, type KeyResultMove, type KpiMove, type ObjectiveMove } from "@planner/domain/okr-order";
import type { KeyResult, KeyResultStep, Kpi, KpiBetter, KpiUnit, Objective, ObjectiveKind, ObjectiveLevel } from "@planner/domain/types";
import { Button, Card, SegmentedControl } from "@/ui";
import { ORG_STYLE } from "@/ui/org-style";
import {
  createKeyResultAction,
  createKpiAction,
  createObjectiveAction,
  deleteKeyResultAction,
  deleteKpiAction,
  deleteObjectiveAction,
  moveKeyResultAction,
  moveKpiAction,
  moveObjectiveAction,
  saveLayoutAction,
  updateKeyResultAction,
  updateKpiAction,
  updateObjectiveAction,
  type LayoutOutcome,
  type OkrOutcome,
} from "./actions";
import type { SummaryMove } from "./drop-model";
import { SummaryDnd, useColumn, useMovable } from "./summary-dnd";

type KpiFields = { label: string; unit: KpiUnit; better: KpiBetter; current: number | null; target: number | null };
type KrFields = { label: string; target: number; current: number; steps: KeyResultStep[] };

export type SummaryActions = {
  createObjective: (input: { org: OrgId; level: ObjectiveLevel; period: string; title: string; parent_id: string | null; kind: ObjectiveKind }) => Promise<OkrOutcome>;
  updateObjective: (input: { id: string; org?: OrgId; title?: string; parent_id?: string | null; kind?: ObjectiveKind }) => Promise<OkrOutcome>;
  deleteObjective: (id: string) => Promise<OkrOutcome>;
  createKeyResult: (input: { objective_id: string } & KrFields) => Promise<OkrOutcome>;
  updateKeyResult: (input: { id: string } & Partial<KrFields>) => Promise<OkrOutcome>;
  deleteKeyResult: (id: string) => Promise<OkrOutcome>;
  createKpi: (input: { org: OrgId } & KpiFields) => Promise<OkrOutcome>;
  updateKpi: (input: { id: string } & Partial<KpiFields>) => Promise<OkrOutcome>;
  deleteKpi: (id: string) => Promise<OkrOutcome>;
  moveObjective: (input: { id: string } & ObjectiveMove) => Promise<OkrOutcome>;
  moveKeyResult: (input: { id: string } & KeyResultMove) => Promise<OkrOutcome>;
  moveKpi: (input: { id: string } & KpiMove) => Promise<OkrOutcome>;
  saveLayout: (layout: SummaryLayout) => Promise<LayoutOutcome>;
};

const DEFAULT_ACTIONS: SummaryActions = {
  createObjective: createObjectiveAction,
  updateObjective: updateObjectiveAction,
  deleteObjective: deleteObjectiveAction,
  createKeyResult: createKeyResultAction,
  updateKeyResult: updateKeyResultAction,
  deleteKeyResult: deleteKeyResultAction,
  createKpi: createKpiAction,
  updateKpi: updateKpiAction,
  deleteKpi: deleteKpiAction,
  moveObjective: moveObjectiveAction,
  moveKeyResult: moveKeyResultAction,
  moveKpi: moveKpiAction,
  saveLayout: saveLayoutAction,
};

export type SummaryViewProps = {
  annual: SummarySection;
  quarter: SummarySection;
  /** This week's signal (done A / total A), or null when the week has not started. */
  week?: WeeklySignal | null;
  objectives: Objective[];
  keyResults: KeyResult[];
  kpis: Kpi[];
  /** Column order and which columns are minimized. */
  layout?: SummaryLayout;
  /** "2026" */
  year: string;
  /** "2026-Q4" */
  quarterLabel: string;
  actions?: Partial<SummaryActions>;
};

type Run = (call: () => Promise<OkrOutcome>) => Promise<boolean>;
type Ctx = { run: Run; act: SummaryActions; objectives: Objective[]; keyResults: KeyResult[] };

const FIELD = "min-h-11 w-full min-w-0 rounded-md border border-line bg-surface px-2.5 text-sm text-ink md:min-h-9";
const LABEL = "flex min-w-0 flex-col gap-1 text-xs text-ink-muted";
const SMALL = "!px-3 md:!min-h-9";
/** Full-height rows for touch, tight rows on a desktop. */
const ROW = "min-h-11 md:min-h-7";
/** Long-press drags on touch, so no text selection or callout there. */
const GRAB = "select-none [-webkit-touch-callout:none]";
const ADD = `${ROW} self-start rounded-md px-1.5 text-xs font-medium text-ink-muted hover:bg-ink/5 hover:text-ink`;
const BAND_TEXT: Record<ScoreBand, string> = { green: "text-success", yellow: "text-warning", red: "text-danger" };
const BAND_BG: Record<ScoreBand, string> = { green: "bg-success", yellow: "bg-warning", red: "bg-danger" };

const score = (n: number | null) => (n === null ? "–" : n.toFixed(1));
const fmt = (pct: number | null) => (pct === null ? "–" : `${Math.round(pct)}%`);
const weeksText = (n: number) => `${n} ${n === 1 ? "week" : "weeks"}`;
/** 2M and 60K keep big numbers on one line; anything under 10,000 is written out. */
const num = (n: number) =>
  Math.abs(n) >= 10_000
    ? n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 })
    : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const kpiNum = (n: number | null, unit: KpiUnit) => (n === null ? "–" : unit === "usd" ? `$${num(n)}` : unit === "percent" ? `${num(n)}%` : num(n));
const toNumber = (s: string): number | null => (s.trim() === "" || !Number.isFinite(Number(s)) ? null : Number(s));

/**
 * Summary (first tab): the focus signal in one strip, then a column per org with that org's
 * objectives, key results and KPIs. Rows are one line each; click one to edit it in place,
 * drag it to reorder it or move it to another objective or column.
 */
export function SummaryView({
  annual,
  quarter,
  week = null,
  objectives: initialObjectives,
  keyResults: initialKeyResults,
  kpis: initialKpis,
  layout: initialLayout = DEFAULT_SUMMARY_LAYOUT,
  year,
  quarterLabel,
  actions,
}: SummaryViewProps) {
  const act = { ...DEFAULT_ACTIONS, ...actions };
  const [objectives, setObjectives] = useState(initialObjectives);
  const [keyResults, setKeyResults] = useState(initialKeyResults);
  const [kpis, setKpis] = useState(initialKpis);
  const [period, setPeriod] = useState(year);
  const [layout, setLayout] = useState(initialLayout);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  /** Run an action; resolves true when it saved. */
  function run(call: () => Promise<OkrOutcome>): Promise<boolean> {
    setError(null);
    return new Promise((resolve) => {
      startTransition(async () => {
        try {
          const r = await call();
          if (!r.ok) {
            setError(r.message);
            return resolve(false);
          }
          setObjectives(r.objectives);
          setKeyResults(r.keyResults);
          setKpis(r.kpis);
          resolve(true);
        } catch {
          setError("Could not save that change.");
          resolve(false);
        }
      });
    });
  }

  /** Show the new column layout at once, then save it; put it back if it does not save. */
  function arrange(next: SummaryLayout) {
    const before = layout;
    setError(null);
    setLayout(next);
    startTransition(async () => {
      const r = await act.saveLayout(next).catch(() => ({ ok: false as const, message: "Could not save that change." }));
      if (r.ok) return;
      setLayout(before);
      setError(r.message);
    });
  }

  /** Show the move at once, then save it; put everything back if it does not save. */
  async function move(m: SummaryMove) {
    if (m.kind === "org") return arrange(moveColumn(layout, m.id, m.anchor));
    const before = { objectives, keyResults, kpis };
    const now = { now: new Date().toISOString() };
    let save: () => Promise<OkrOutcome>;
    if (m.kind === "obj") {
      const { id, org, anchor } = m;
      const to = { org, anchor };
      const r = moveObjective(objectives, id, to, now);
      if (r.ok) setObjectives(r.value);
      save = () => act.moveObjective({ id, ...to });
    } else if (m.kind === "kr") {
      const { id, objective_id, anchor } = m;
      const to = { objective_id, anchor };
      const r = moveKeyResult(keyResults, objectives, id, to, now);
      if (r.ok) setKeyResults(r.value);
      save = () => act.moveKeyResult({ id, ...to });
    } else {
      const { id, org, anchor } = m;
      const to = { org, anchor };
      const r = moveKpi(kpis, id, to, now);
      if (r.ok) setKpis(r.value);
      save = () => act.moveKpi({ id, ...to });
    }
    if (!(await run(save))) {
      setObjectives(before.objectives);
      setKeyResults(before.keyResults);
      setKpis(before.kpis);
    }
  }

  const ctx: Ctx = { run, act, objectives, keyResults };
  const periods = [year, ...[1, 2, 3, 4].map((q) => `${year}-Q${q}`)];
  const others = objectives.filter((o) => !periods.includes(o.period));

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      <SignalStrip week={week} quarter={quarter} annual={annual} />

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <SegmentedControl
          label="Period"
          value={period}
          onChange={setPeriod}
          segments={periods.map((p) => ({ id: p, label: p === year ? year : p.slice(5), name: p.replace("-", " ") + (p === quarterLabel ? ", this quarter" : "") }))}
        />
        <ScoreLegend />
      </div>

      <SummaryDnd
        lists={{ objectives, keyResults, kpis, layout }}
        period={period}
        onMove={(m) => void move(m)}
        onBlocked={setError}
      >
      <div className="flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-start">
        {layout.order.map((org) => (
          <OrgColumn
            key={`${org}:${period}`}
            org={org}
            label={getOrg(org).label}
            minimized={layout.minimized.includes(org)}
            onToggle={() => arrange(toggleColumn(layout, org))}
            period={period}
            objectives={objectives.filter((x) => x.org === org && x.period === period)}
            kpis={kpis.filter((k) => k.org === org)}
            ctx={ctx}
          />
        ))}
      </div>

      {others.length > 0 && (
        <details className="rounded-lg border border-line bg-surface px-4">
          <summary className="min-h-11 cursor-pointer text-sm font-semibold leading-[2.75rem]">Other years ({others.length})</summary>
          <div className="grid gap-x-8 pb-3 md:grid-cols-2">
            {others.map((o) => (
              <ObjectiveBlock key={o.id} objective={o} ctx={ctx} showPeriod />
            ))}
          </div>
        </details>
      )}
      </SummaryDnd>
    </div>
  );
}

// ---------- focus signal ----------

function SignalStrip({ week, quarter, annual }: { week: WeeklySignal | null; quarter: SummarySection; annual: SummarySection }) {
  return (
    <Card role="region" aria-label="Focus signal" className="flex flex-col gap-4 !p-3 md:flex-row md:items-center md:gap-6">
      <div className="grid flex-1 grid-cols-3 gap-4 md:max-w-md">
        <Signal id="week" label="This week" pct={week?.pct ?? null} detail={week && week.total > 0 ? `${week.done} of ${week.total} A done` : "No A items yet"} />
        <Signal id="quarter" label={quarter.period.replace("-", " ")} pct={quarter.signal.pct} detail={weeksText(quarter.signal.weeks)} />
        <Signal id="annual" label={annual.period} pct={annual.signal.pct} detail={weeksText(annual.signal.weeks)} />
      </div>
      <div className="flex min-w-0 flex-1 gap-6 md:border-l md:border-line md:pl-6">
        <Bars label="Signal by week" bars={quarter.bars} empty="No weeks with A items this quarter yet." />
        <Bars label="Signal by quarter" bars={annual.bars} />
      </div>
    </Card>
  );
}

function Signal({ id, label, pct, detail }: { id: string; label: string; pct: number | null; detail: string }) {
  const off = pct !== null && pct < OFF_FOCUS_THRESHOLD;
  return (
    <div role="group" aria-label={`Signal ${label}`} className="min-w-0">
      <p className="truncate text-xs font-medium text-ink-muted">{label}</p>
      <p className={`text-xl font-semibold tabular-nums ${off ? "text-danger" : ""}`} data-testid={`${id}-signal`}>
        {fmt(pct)}
      </p>
      <p className={`truncate text-xs ${off ? "font-medium text-danger" : "text-ink-muted"}`}>{off ? "Off focus" : detail}</p>
    </div>
  );
}

function Bars({ label, bars, empty }: { label: string; bars: Bar[]; empty?: string }) {
  if (bars.length === 0) return <p className="flex-1 self-center text-xs text-ink-muted">{empty}</p>;
  return (
    <ul aria-label={label} className="flex min-w-0 flex-1 items-end gap-1.5">
      {bars.map((b) => {
        const text = b.future ? "not started" : b.pct === null ? "no A items" : `${Math.round(b.pct)}%${b.offFocus ? ", off focus" : ""}`;
        return (
          <li key={b.key} aria-label={`${b.label}: ${text}`} title={`${b.label}: ${text}`} className="flex min-w-0 flex-1 flex-col items-center gap-0.5">
            <div className="flex h-9 w-full items-end overflow-hidden rounded-sm bg-ink/5">
              <div className={`w-full ${b.offFocus ? "bg-danger" : "bg-accent"}`} style={{ height: `${b.pct === null ? 0 : Math.max(b.pct, 4)}%` }} />
            </div>
            <span className="w-full truncate text-center text-[10px] text-ink-muted">{b.label}</span>
          </li>
        );
      })}
    </ul>
  );
}

function ScoreLegend() {
  const dot = (c: string, t: string) => (
    <span className="inline-flex items-center gap-1">
      <span aria-hidden="true" className={`size-2 rounded-full ${c}`} />
      {t}
    </span>
  );
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted" aria-label="How OKRs are scored">
      {dot("bg-success", "0.7–1.0 on track")}
      {dot("bg-warning", "0.4–0.6 progress")}
      {dot("bg-danger", "0.1–0.3 off track")}
      {dot("bg-ink/20", "not started")}
    </p>
  );
}

// ---------- org column ----------

function OrgColumn({ org, label, minimized, onToggle, period, objectives, kpis, ctx }: { org: OrgId; label: string; minimized: boolean; onToggle: () => void; period: string; objectives: Objective[]; kpis: Kpi[]; ctx: Ctx }) {
  const [adding, setAdding] = useState<"objective" | "kpi" | null>(null);
  const { setNode, listeners, columnClass, line, handle } = useColumn(org);

  if (minimized) {
    return (
      <div ref={setNode} {...listeners} className={`relative lg:w-11 lg:self-stretch ${GRAB} ${columnClass}`}>
        {line}
        <Card role="region" aria-label={label} className="flex items-center !p-0 lg:h-full lg:min-h-48 lg:flex-col">
          {handle("h-11 w-6 shrink-0 lg:h-7 lg:w-full")}
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={false}
            aria-label={`Expand ${label}`}
            title={`Expand ${label}`}
            className="flex min-h-11 flex-1 items-center gap-2 rounded-lg pr-3 text-[15px] font-semibold hover:bg-ink/5 lg:w-full lg:flex-col lg:pr-0 lg:pt-1"
          >
            <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${ORG_STYLE[org].dot}`} />
            <span className="lg:[writing-mode:vertical-rl]">{label}</span>
            <span aria-hidden="true" className="ml-auto text-ink-muted lg:mb-3 lg:ml-0 lg:mt-auto">
              +
            </span>
          </button>
        </Card>
      </div>
    );
  }

  return (
    <div ref={setNode} className={`relative min-w-0 lg:flex-[1_1_17rem] ${columnClass}`}>
    {line}
    <Card role="region" aria-label={label} className="flex min-w-0 flex-col gap-3 !p-3">
      <div {...listeners} className={`relative flex items-center gap-1 ${GRAB}`}>
        {handle("absolute -left-3 top-0 h-full w-3")}
        <h3 className="mr-auto flex cursor-grab items-center gap-2 text-[15px] font-semibold">
          <span aria-hidden="true" className={`size-2.5 rounded-full ${ORG_STYLE[org].dot}`} />
          {label}
        </h3>
        <button type="button" className={ADD} onClick={() => setAdding("objective")} aria-label={`Add ${label} objective`}>
          + Objective
        </button>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded
          aria-label={`Minimize ${label}`}
          title={`Minimize ${label}`}
          className={`${ROW} min-w-11 rounded-md text-base text-ink-muted hover:bg-ink/5 hover:text-ink md:min-w-7`}
        >
          –
        </button>
      </div>

      {objectives.length === 0 && adding !== "objective" && <p className="text-sm text-ink-muted">No objectives for {period.replace("-", " ")} yet.</p>}
      {objectives.map((o) => (
        <ObjectiveBlock key={o.id} objective={o} ctx={ctx} />
      ))}
      {adding === "objective" && (
        <ObjectiveForm
          name={`New ${label} objective`}
          org={org}
          period={period}
          ctx={ctx}
          onClose={() => setAdding(null)}
          onSave={({ title, kind, parent_id }) =>
            ctx.act.createObjective({ org, level: period.length === 4 ? "annual" : "quarterly", period, title, kind, parent_id })
          }
        />
      )}

      <div className="flex flex-col border-t border-line pt-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-ink-muted">KPIs</h4>
          <button type="button" className={ADD} onClick={() => setAdding("kpi")} aria-label={`Add ${label} KPI`}>
            + KPI
          </button>
        </div>
        {kpis.length > 0 && (
          <ul aria-label={`${label} KPIs`} className="flex flex-col">
            {kpis.map((k) => (
              <KpiRow key={k.id} kpi={k} ctx={ctx} />
            ))}
          </ul>
        )}
        {adding === "kpi" && <KpiForm name={`New ${label} KPI`} ctx={ctx} onClose={() => setAdding(null)} onSave={(f) => ctx.act.createKpi({ org, ...f })} />}
      </div>
    </Card>
    </div>
  );
}

// ---------- objectives ----------

function ObjectiveBlock({ objective, ctx, showPeriod = false }: { objective: Objective; ctx: Ctx; showPeriod?: boolean }) {
  const [mode, setMode] = useState<"edit" | "add" | null>(null);
  const own = ctx.keyResults.filter((k) => k.objective_id === objective.id);
  const value = objectiveScore(objective, own);
  const started = own.some((k) => k.current !== 0);
  const parent = ctx.objectives.find((o) => o.id === objective.parent_id)?.title;
  const meta = [
    showPeriod && objective.period.replace("-", " "),
    objective.kind === "aspirational" && `Aspirational, ${KIND_EXPECTATION.aspirational} is a win`,
    parent && `Supports “${parent}”`,
  ].filter(Boolean);

  // Rows under "Other years" keep their order; their key results can still be dragged out.
  const { setNode, listeners, dragClass, line, handle } = useMovable("obj", objective.id, objective.title, showPeriod || mode === "edit");

  return (
    <article ref={setNode} aria-label={objective.title} className={`relative flex min-w-0 flex-col ${dragClass}`}>
      {line}
      {handle}
      {mode === "edit" ? (
        <ObjectiveForm
          name={`Edit objective ${objective.title}`}
          org={objective.org}
          period={objective.period}
          initial={objective}
          ctx={ctx}
          onClose={() => setMode(null)}
          onSave={(f) => ctx.act.updateObjective({ id: objective.id, ...f })}
          onDelete={() => ctx.act.deleteObjective(objective.id)}
        />
      ) : (
        <div {...listeners} className={`flex items-start gap-1 ${GRAB}`}>
          <button
            type="button"
            onClick={() => setMode("edit")}
            aria-label={`Edit objective: ${objective.title}`}
            className={`${ROW} -ml-1.5 min-w-0 flex-1 rounded-md px-1.5 py-1 text-left hover:bg-ink/5`}
          >
            <span className="block break-words text-sm font-semibold">{objective.title}</span>
            {meta.length > 0 && <span className="block text-xs text-ink-muted">{meta.join(" · ")}</span>}
          </button>
          <button
            type="button"
            onClick={() => setMode("add")}
            aria-label={`Add key result to ${objective.title}`}
            title="Add a key result"
            className={`${ROW} min-w-11 shrink-0 rounded-md text-base text-ink-muted hover:bg-ink/5 hover:text-ink md:min-w-7`}
          >
            +
          </button>
          <span className="pt-3 md:pt-[3px]">
            <Score value={value} started={started} label={objective.title} strong />
          </span>
        </div>
      )}

      <ul aria-label={`Key results of ${objective.title}`} className="flex flex-col">
        {own.map((k, i) => (
          <KeyResultRow key={k.id} kr={k} index={i + 1} ctx={ctx} />
        ))}
      </ul>
      {mode === "add" && (
        <KeyResultForm
          name={`New key result for ${objective.title}`}
          ctx={ctx}
          onClose={() => setMode(null)}
          onSave={(f) => ctx.act.createKeyResult({ objective_id: objective.id, ...f })}
        />
      )}
    </article>
  );
}

/** A 0.0–1.0 score coloured by band and named for screen readers; grey until there is any progress. */
function Score({ value, started, label, strong = false }: { value: number | null; started: boolean; label: string; strong?: boolean }) {
  const band = value === null || !started ? null : scoreBand(value);
  const words = value === null ? "no key results" : band ? SCORE_BAND_LABEL[band] : "Not started";
  return (
    <span
      aria-label={`${label} score ${score(value)}, ${words}`}
      title={words}
      className={`inline-block w-7 shrink-0 text-right tabular-nums ${strong ? "text-[15px] font-semibold" : "text-[13px] font-medium"} ${band ? BAND_TEXT[band] : "text-ink-muted"}`}
    >
      {score(value)}
    </span>
  );
}

function KeyResultRow({ kr, index, ctx }: { kr: KeyResult; index: number; ctx: Ctx }) {
  const [editing, setEditing] = useState(false);
  const value = keyResultScore(kr);
  const started = kr.current !== 0;
  const band = scoreBand(value);
  const { setNode, listeners, dragClass, line, handle } = useMovable("kr", kr.id, kr.label, editing);

  const toggle = (i: number) =>
    void ctx.run(() => ctx.act.updateKeyResult({ id: kr.id, steps: kr.steps.map((s, j) => (j === i ? { ...s, done: !s.done } : s)) }));

  return (
    <li ref={setNode} {...listeners} aria-label={`KR${index}: ${kr.label}`} className={`relative flex flex-col ${editing ? "" : GRAB} ${dragClass}`}>
      {line}
      {handle}
      {editing ? (
        <KeyResultForm
          name={`Edit KR${index}`}
          initial={kr}
          ctx={ctx}
          onClose={() => setEditing(false)}
          onSave={(f) => ctx.act.updateKeyResult({ id: kr.id, ...f })}
          onDelete={() => ctx.act.deleteKeyResult(kr.id)}
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label={`Edit KR${index}: ${kr.label}`}
          className={`${ROW} -mx-1.5 flex flex-col justify-center gap-1 rounded-md px-1.5 py-1 text-left hover:bg-ink/5`}
        >
          <span className="flex items-baseline gap-2 text-[13px] leading-[1.15rem]">
            <span className="min-w-0 flex-1 break-words">{kr.label}</span>
            <span className="shrink-0 text-xs tabular-nums text-ink-muted">
              {num(kr.current)} / {num(kr.target)}
            </span>
            <Score value={value} started={started} label={`KR${index}`} />
          </span>
          <span aria-hidden="true" className="block h-[3px] overflow-hidden rounded-full bg-ink/10">
            <span className={`block h-full ${BAND_BG[band]}`} style={{ width: `${value * 100}%` }} />
          </span>
        </button>
      )}
      {!editing && kr.steps.length > 0 && (
        <ul aria-label={`Steps of KR${index}`} className="mb-1 flex flex-col pl-1">
          {kr.steps.map((s, i) => (
            <li key={`${i}:${s.text}`}>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs md:min-h-6">
                <input type="checkbox" checked={s.done} onChange={() => toggle(i)} className="size-3.5 shrink-0 accent-accent" />
                <span className={s.done ? "text-ink-muted line-through" : "text-ink-muted"}>{s.text}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

// ---------- KPIs ----------

function KpiRow({ kpi, ctx }: { kpi: Kpi; ctx: Ctx }) {
  const [editing, setEditing] = useState(false);
  const band = kpiBand(kpi);
  const { setNode, listeners, dragClass, line, handle } = useMovable("kpi", kpi.id, kpi.label, editing);
  if (editing) {
    return (
      <li>
        <KpiForm
          name={`Edit ${kpi.label}`}
          initial={kpi}
          ctx={ctx}
          onClose={() => setEditing(false)}
          onSave={(f) => ctx.act.updateKpi({ id: kpi.id, ...f })}
          onDelete={() => ctx.act.deleteKpi(kpi.id)}
        />
      </li>
    );
  }
  return (
    <li ref={setNode} {...listeners} className={`relative ${GRAB} ${dragClass}`}>
      {line}
      {handle}
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={`Edit KPI ${kpi.label}: ${kpiNum(kpi.current, kpi.unit)}${kpi.target === null ? "" : ` against ${kpi.better === "lower" ? "at most " : ""}${kpiNum(kpi.target, kpi.unit)}`}${band ? `, ${SCORE_BAND_LABEL[band]}` : ""}`}
        className={`${ROW} -mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-md px-1.5 text-left text-[13px] hover:bg-ink/5`}
      >
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${band ? BAND_BG[band] : "bg-ink/20"}`} />
        <span className="min-w-0 flex-1 truncate">{kpi.label}</span>
        <span className="shrink-0 font-medium tabular-nums">{kpiNum(kpi.current, kpi.unit)}</span>
        {kpi.target !== null && (
          <span className="shrink-0 text-xs tabular-nums text-ink-muted">
            / {kpi.better === "lower" && "≤ "}
            {kpiNum(kpi.target, kpi.unit)}
          </span>
        )}
      </button>
    </li>
  );
}

// ---------- forms ----------

/** Save, Cancel and a two-step Delete, shared by every in-place form. */
function EditForm({
  name,
  ctx,
  onSubmit,
  onDelete,
  onClose,
  deleteLabel = "Delete",
  children,
}: {
  name: string;
  ctx: Ctx;
  /** The action to run, or null when the fields are not valid yet. */
  onSubmit: () => Promise<OkrOutcome> | null;
  onDelete?: () => Promise<OkrOutcome>;
  onClose: () => void;
  deleteLabel?: string;
  children: ReactNode;
}) {
  const [confirm, setConfirm] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await ctx.run(() => onSubmit() ?? Promise.resolve({ ok: false, message: "Enter a number for current and a target above 0." }));
    if (ok) onClose();
  }
  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      aria-label={name}
      className="my-1 flex flex-col gap-2 rounded-md border border-line bg-canvas p-2.5"
    >
      {children}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button type="submit" variant="primary" className={SMALL}>
          Save
        </Button>
        <Button variant="ghost" className={SMALL} onClick={onClose}>
          Cancel
        </Button>
        {onDelete && (
          <Button
            variant={confirm ? "danger" : "destructive"}
            className={`${SMALL} ml-auto`}
            onClick={() => (confirm ? void ctx.run(onDelete) : setConfirm(true))}
          >
            {confirm ? `Confirm: ${deleteLabel.toLowerCase()}` : "Delete"}
          </Button>
        )}
      </div>
    </form>
  );
}

type ObjectiveFields = { title: string; kind: ObjectiveKind; parent_id: string | null; org?: OrgId };

function ObjectiveForm({
  name,
  org: initialOrg,
  period,
  initial,
  ctx,
  onSave,
  onDelete,
  onClose,
}: {
  name: string;
  org: OrgId;
  period: string;
  initial?: Objective;
  ctx: Ctx;
  onSave: (f: ObjectiveFields) => Promise<OkrOutcome>;
  onDelete?: () => Promise<OkrOutcome>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [kind, setKind] = useState<ObjectiveKind>(initial?.kind ?? "committed");
  const [parent, setParent] = useState(initial?.parent_id ?? "");
  const [org, setOrg] = useState<OrgId>(initialOrg);
  const quarterly = period.length > 4;
  const parents = ctx.objectives.filter((o) => o.level === "annual" && o.period === period.slice(0, 4) && o.org === org);
  return (
    <EditForm
      name={name}
      ctx={ctx}
      onClose={onClose}
      onDelete={onDelete}
      deleteLabel="Delete it and its key results"
      onSubmit={() => onSave({ title, kind, parent_id: quarterly ? parent || null : null, ...(initial ? { org } : {}) })}
    >
      <label className={LABEL}>
        Objective
        <input className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} required autoFocus placeholder="What you want, without the number" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className={LABEL}>
          Kind
          <select className={FIELD} value={kind} onChange={(e) => setKind(e.target.value as ObjectiveKind)}>
            <option value="committed">Committed</option>
            <option value="aspirational">Aspirational</option>
          </select>
        </label>
        {initial && (
          <label className={LABEL}>
            Column
            <select className={FIELD} value={org} onChange={(e) => setOrg(e.target.value as OrgId)}>
              {ORGS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {quarterly && (
          <label className={`${LABEL} ${initial ? "col-span-2" : ""}`}>
            Supports
            <select className={FIELD} value={parent} onChange={(e) => setParent(e.target.value)}>
              <option value="">No annual objective</option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </EditForm>
  );
}

function KeyResultForm({
  name,
  initial,
  ctx,
  onSave,
  onDelete,
  onClose,
}: {
  name: string;
  initial?: KeyResult;
  ctx: Ctx;
  onSave: (f: KrFields) => Promise<OkrOutcome>;
  onDelete?: () => Promise<OkrOutcome>;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(initial?.label ?? "");
  const [current, setCurrent] = useState(String(initial?.current ?? 0));
  const [target, setTarget] = useState(initial ? String(initial.target) : "");
  const [steps, setSteps] = useState((initial?.steps ?? []).map((s) => s.text).join("\n"));
  const done = new Set((initial?.steps ?? []).filter((s) => s.done).map((s) => s.text));
  return (
    <EditForm
      name={name}
      ctx={ctx}
      onClose={onClose}
      onDelete={onDelete}
      onSubmit={() => {
        const c = toNumber(current);
        const t = toNumber(target);
        if (c === null || t === null || t <= 0) return null;
        const lines = steps.split("\n").map((s) => s.trim()).filter(Boolean);
        return onSave({ label, current: c, target: t, steps: lines.map((text) => ({ text, done: done.has(text) })) });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <label className={LABEL}>
          Current
          <input className={FIELD} type="number" step="any" inputMode="decimal" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus={!!initial} />
        </label>
        <label className={LABEL}>
          Target
          <input className={FIELD} type="number" step="any" min="0" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} required />
        </label>
      </div>
      <label className={LABEL}>
        Key result
        <input className={FIELD} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={160} required autoFocus={!initial} />
      </label>
      <label className={LABEL}>
        Steps, one per line
        <textarea className={`${FIELD} py-1.5`} rows={Math.max(2, steps.split("\n").length)} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </label>
    </EditForm>
  );
}

function KpiForm({
  name,
  initial,
  ctx,
  onSave,
  onDelete,
  onClose,
}: {
  name: string;
  initial?: Kpi;
  ctx: Ctx;
  onSave: (f: KpiFields) => Promise<OkrOutcome>;
  onDelete?: () => Promise<OkrOutcome>;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(initial?.label ?? "");
  const [current, setCurrent] = useState(initial?.current == null ? "" : String(initial.current));
  const [target, setTarget] = useState(initial?.target == null ? "" : String(initial.target));
  const [unit, setUnit] = useState<KpiUnit>(initial?.unit ?? "number");
  const [better, setBetter] = useState<KpiBetter>(initial?.better ?? "higher");
  return (
    <EditForm name={name} ctx={ctx} onClose={onClose} onDelete={onDelete} onSubmit={() => onSave({ label, unit, better, current: toNumber(current), target: toNumber(target) })}>
      <div className="grid grid-cols-2 gap-2">
        <label className={LABEL}>
          Current
          <input className={FIELD} type="number" step="any" inputMode="decimal" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus={!!initial} />
        </label>
        <label className={LABEL}>
          Target
          <input className={FIELD} type="number" step="any" min="0" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
      </div>
      <label className={LABEL}>
        KPI
        <input className={FIELD} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={160} required autoFocus={!initial} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className={LABEL}>
          Unit
          <select className={FIELD} value={unit} onChange={(e) => setUnit(e.target.value as KpiUnit)}>
            <option value="number">Number</option>
            <option value="usd">Dollars</option>
            <option value="percent">Percent</option>
          </select>
        </label>
        <label className={LABEL}>
          Better when
          <select className={FIELD} value={better} onChange={(e) => setBetter(e.target.value as KpiBetter)}>
            <option value="higher">Higher</option>
            <option value="lower">Lower</option>
          </select>
        </label>
      </div>
    </EditForm>
  );
}
