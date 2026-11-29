"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { OFF_FOCUS_THRESHOLD, type WeeklySignal } from "@planner/domain/signal";
import {
  countHint,
  KIND_EXPECTATION,
  keyResultScore,
  meetsExpectation,
  objectiveScore,
  SCORE_BAND_LABEL,
  scoreBand,
  type ScoreBand,
} from "@planner/domain/okrs";
import type { Bar, SummarySection } from "@planner/domain/summary";
import type { KeyResult, Objective, ObjectiveKind, ObjectiveLevel } from "@planner/domain/types";
import { Button, Card } from "@/ui";
import {
  createKeyResultAction,
  createObjectiveAction,
  deleteKeyResultAction,
  deleteObjectiveAction,
  updateKeyResultAction,
  updateObjectiveAction,
  type OkrOutcome,
} from "./actions";

export type SummaryActions = {
  createObjective: (input: { level: ObjectiveLevel; period: string; title: string; parent_id: string | null; kind: ObjectiveKind }) => Promise<OkrOutcome>;
  updateObjective: (input: { id: string; title?: string; parent_id?: string | null; kind?: ObjectiveKind }) => Promise<OkrOutcome>;
  deleteObjective: (id: string) => Promise<OkrOutcome>;
  createKeyResult: (input: { objective_id: string; label: string; target: number; current: number }) => Promise<OkrOutcome>;
  updateKeyResult: (input: { id: string; label?: string; current?: number; target?: number }) => Promise<OkrOutcome>;
  deleteKeyResult: (id: string) => Promise<OkrOutcome>;
};

const DEFAULT_ACTIONS: SummaryActions = {
  createObjective: createObjectiveAction,
  updateObjective: updateObjectiveAction,
  deleteObjective: deleteObjectiveAction,
  createKeyResult: createKeyResultAction,
  updateKeyResult: updateKeyResultAction,
  deleteKeyResult: deleteKeyResultAction,
};

export type SummaryViewProps = {
  annual: SummarySection;
  quarter: SummarySection;
  /** This week's signal (done A / total A), or null when the week has not started. */
  week?: WeeklySignal | null;
  objectives: Objective[];
  keyResults: KeyResult[];
  /** "2026" */
  year: string;
  /** "2026-Q4" */
  quarterLabel: string;
  actions?: Partial<SummaryActions>;
};

const FIELD = "min-h-11 rounded-md border border-line bg-surface px-3 text-sm text-ink";
const score = (n: number | null) => (n === null ? "–" : n.toFixed(1));
const KIND_LABEL: Record<ObjectiveKind, string> = { committed: "Committed", aspirational: "Aspirational" };
const BAND_TEXT: Record<ScoreBand, string> = { green: "text-success", yellow: "text-warning", red: "text-danger" };
const BAND_BG: Record<ScoreBand, string> = { green: "bg-success", yellow: "bg-warning", red: "bg-danger" };
const fmt = (pct: number | null) => (pct === null ? "–" : `${Math.round(pct)}%`);
const num = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 2 }));

/**
 * Summary (first tab), in the Measure What Matters format: KPIs (the focus signal) up top,
 * then this quarter's OKRs and the year's, each objective scored 0.0–1.0 from its key results.
 */
export function SummaryView({ annual, quarter, week = null, objectives: initialObjectives, keyResults: initialKeyResults, year, quarterLabel, actions }: SummaryViewProps) {
  const act = { ...DEFAULT_ACTIONS, ...actions };
  const [objectives, setObjectives] = useState(initialObjectives);
  const [keyResults, setKeyResults] = useState(initialKeyResults);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  /** Run an OKR action; resolves true when it saved. */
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
          resolve(true);
        } catch {
          setError("Could not save that change.");
          resolve(false);
        }
      });
    });
  }

  const annualObjectives = objectives.filter((o) => o.level === "annual" && o.period === year);
  const quarterObjectives = objectives.filter((o) => o.level === "quarterly" && o.period === quarterLabel);
  const otherObjectives = objectives.filter((o) => !annualObjectives.includes(o) && !quarterObjectives.includes(o));
  const titleOf = (id: string | null) => objectives.find((o) => o.id === id)?.title ?? null;

  const card = (o: Objective) => (
    <ObjectiveCard
      key={o.id}
      objective={o}
      keyResults={keyResults.filter((k) => k.objective_id === o.id)}
      parentTitle={titleOf(o.parent_id)}
      parents={objectives.filter((p) => p.level === "annual" && p.period.slice(0, 4) === o.period.slice(0, 4))}
      run={run}
      act={act}
    />
  );

  return (
    <div className="flex flex-col gap-8">
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      <section aria-labelledby="kpis" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="kpis" className="text-lg font-semibold tracking-tight">
            KPIs
          </h2>
          <p className="text-xs text-ink-muted">Focus signal: done A items ÷ all A items. Under {OFF_FOCUS_THRESHOLD}% is off focus.</p>
        </div>
        <div className="grid grid-cols-3 gap-2 md:gap-4">
          <KpiTile id="week" label="This week" pct={week?.pct ?? null} detail={week && week.total > 0 ? `${week.done} of ${week.total} A done` : "No A items yet"} />
          <KpiTile id="quarter-kpi" label={quarter.period.replace("-", " ")} pct={quarter.signal.pct} detail={`${quarter.signal.weeks} ${quarter.signal.weeks === 1 ? "week" : "weeks"}`} />
          <KpiTile id="year-kpi" label={annual.period} pct={annual.signal.pct} detail={`${annual.signal.weeks} ${annual.signal.weeks === 1 ? "week" : "weeks"}`} />
        </div>
      </section>

      <OkrSection
        id="quarter-objectives"
        title={`${quarterLabel.replace("-", " ")} OKRs`}
        empty="No objectives for this quarter yet. Add 3–5 below."
        objectives={quarterObjectives}
        card={card}
      />

      <OkrSection
        id="annual-objectives"
        title={`${year} OKRs`}
        empty={`No annual objectives for ${year} yet.`}
        objectives={annualObjectives}
        card={card}
      />

      <ScoreLegend />

      <NewObjectiveForm year={year} quarterLabel={quarterLabel} objectives={objectives} run={run} act={act} />

      <section aria-labelledby="signal-trend" className="flex flex-col gap-3">
        <h2 id="signal-trend" className="text-lg font-semibold tracking-tight">
          Signal trend
        </h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <SignalSection id="quarter" title={`${quarter.period.replace("-", " ")} · quarter to date`} subtitle="By week" section={quarter} />
          <SignalSection id="annual" title={`${annual.period} · year to date`} subtitle="By quarter" section={annual} />
        </div>
      </section>

      {otherObjectives.length > 0 && (
        <details className="rounded-xl border border-line bg-surface p-4">
          <summary className="min-h-11 cursor-pointer text-sm font-semibold leading-[2.75rem]">
            Other periods ({otherObjectives.length})
          </summary>
          <div className="mt-3 grid gap-4 md:grid-cols-2">{otherObjectives.map(card)}</div>
        </details>
      )}
    </div>
  );
}

// ---------- KPIs and OKR sections ----------

function KpiTile({ id, label, pct, detail }: { id: string; label: string; pct: number | null; detail: string }) {
  const off = pct !== null && pct < OFF_FOCUS_THRESHOLD;
  return (
    <Card role="group" aria-label={`Signal ${label}`} className="flex min-w-0 flex-col gap-1 !p-3 md:!p-4">
      <p className="truncate text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</p>
      <p className={`text-2xl font-semibold tabular-nums md:text-3xl ${off ? "text-danger" : ""}`} data-testid={`${id}-signal`}>
        {fmt(pct)}
      </p>
      <p className={`truncate text-xs ${off ? "font-medium text-danger" : "text-ink-muted"}`}>{off ? "Off focus" : detail}</p>
    </Card>
  );
}

function OkrSection({
  id,
  title,
  empty,
  objectives,
  card,
}: {
  id: string;
  title: string;
  empty: string;
  objectives: Objective[];
  card: (o: Objective) => ReactNode;
}) {
  const hint = countHint(objectives.length, "objectives");
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {objectives.length === 0 && <p className="text-sm text-ink-muted">{empty}</p>}
      {hint && <p className="text-xs text-warning">{hint}</p>}
      <div className="grid gap-4 md:grid-cols-2">{objectives.map(card)}</div>
    </section>
  );
}

function ScoreLegend() {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted" aria-label="How OKRs are scored">
      <span className="font-semibold">Scoring 0.0–1.0</span>
      <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2 rounded-full bg-success" />0.7–1.0 on track</span>
      <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2 rounded-full bg-warning" />0.4–0.6 progress</span>
      <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2 rounded-full bg-danger" />0.0–0.3 off track</span>
      <span>Committed expects 1.0 · aspirational 0.7 is a win</span>
    </p>
  );
}

/** A score with its band shown by colour and words (never colour alone). */
function ScoreBadge({ value, label, size = "sm" }: { value: number | null; label: string; size?: "sm" | "lg" }) {
  const band = value === null ? null : scoreBand(value);
  return (
    <span className="flex shrink-0 flex-col items-end" aria-label={`${label} score ${score(value)}${band ? `, ${SCORE_BAND_LABEL[band]}` : ""}`}>
      <span className={`font-semibold tabular-nums ${size === "lg" ? "text-2xl" : "text-sm"} ${band ? BAND_TEXT[band] : "text-ink-muted"}`}>{score(value)}</span>
      {band && size === "lg" && <span className={`text-[11px] font-medium ${BAND_TEXT[band]}`}>{SCORE_BAND_LABEL[band]}</span>}
    </span>
  );
}

// ---------- signal sections ----------

function SignalSection({ id, title, subtitle, section }: { id: string; title: string; subtitle: string; section: SummarySection }) {
  const pct = section.signal.pct;
  const off = section.signal.offFocus;
  return (
    <Card role="region" aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h3 id={`${id}-title`} className="text-sm font-semibold text-ink-muted">
        Signal · {title}
      </h3>
      <div className="flex items-baseline gap-3">
        <p className="text-3xl font-semibold tabular-nums" data-testid={`${id}-signal`}>
          {fmt(pct)}
        </p>
        <p className={`text-sm ${off ? "font-medium text-danger" : "text-ink-muted"}`}>
          {pct === null
            ? "No weeks with A items yet."
            : off
              ? `Off focus (under ${OFF_FOCUS_THRESHOLD}%) · ${section.signal.weeks} ${section.signal.weeks === 1 ? "week" : "weeks"}`
              : `On focus · ${section.signal.weeks} ${section.signal.weeks === 1 ? "week" : "weeks"}`}
        </p>
      </div>
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{subtitle}</p>
      {section.bars.length === 0 ? (
        <p className="text-sm text-ink-muted">No weeks yet.</p>
      ) : (
        <ul aria-label={`${title} bars`} className="flex items-end gap-2 overflow-x-auto pb-1">
          {section.bars.map((b) => (
            <BarItem key={b.key} bar={b} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function BarItem({ bar }: { bar: Bar }) {
  const height = bar.pct === null ? 0 : Math.max(bar.pct, 3);
  const text = bar.future ? "not started" : bar.pct === null ? "no A items" : `${Math.round(bar.pct)}%${bar.offFocus ? ", off focus" : ""}`;
  return (
    <li aria-label={`${bar.label}: ${text}`} className="flex min-w-11 flex-1 flex-col items-center gap-1">
      <span className={`text-xs tabular-nums ${bar.offFocus ? "font-semibold text-danger" : "text-ink-muted"}`}>
        {bar.pct === null ? "–" : `${Math.round(bar.pct)}%`}
      </span>
      <div className="flex h-24 w-full items-end overflow-hidden rounded-md bg-ink/5">
        <div className={`w-full ${bar.offFocus ? "bg-danger" : "bg-accent"}`} style={{ height: `${height}%` }} />
      </div>
      <span className="text-xs text-ink-muted">{bar.label}</span>
      {bar.offFocus && <span className="text-[10px] font-semibold uppercase text-danger">Off focus</span>}
    </li>
  );
}

// ---------- objectives ----------

type Run = (call: () => Promise<OkrOutcome>) => Promise<boolean>;

/** A 0.0–1.0 score as a bar in its band's colour. */
function ScoreBar({ label, value }: { label: string; value: number | null }) {
  const band = value === null ? null : scoreBand(value);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={value ?? undefined}
      aria-valuetext={value === null ? "No key results" : `${score(value)}, ${SCORE_BAND_LABEL[band!]}`}
      className="h-2 overflow-hidden rounded-full bg-ink/10"
    >
      <div className={`h-full ${band ? BAND_BG[band] : ""}`} style={{ width: `${(value ?? 0) * 100}%` }} />
    </div>
  );
}

function ObjectiveCard({
  objective,
  keyResults,
  parentTitle,
  parents,
  run,
  act,
}: {
  objective: Objective;
  keyResults: KeyResult[];
  parentTitle: string | null;
  parents: Objective[];
  run: Run;
  act: SummaryActions;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(objective.title);
  const [parent, setParent] = useState(objective.parent_id ?? "");
  const [kind, setKind] = useState<ObjectiveKind>(objective.kind);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const value = objectiveScore(objective, keyResults);
  const krHint = countHint(keyResults.length, "key results");
  const met = value !== null && meetsExpectation(objective.kind, value);

  async function save(e: FormEvent) {
    e.preventDefault();
    const ok = await run(() => act.updateObjective({ id: objective.id, title, kind, ...(objective.level === "quarterly" ? { parent_id: parent || null } : {}) }));
    if (ok) setEditing(false);
  }

  return (
    <Card role="article" aria-label={objective.title} className="flex flex-col gap-3">
      {editing ? (
        <form onSubmit={save} className="flex flex-col gap-2" aria-label={`Edit objective ${objective.title}`}>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink-muted">
            Objective
            <input className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
          </label>
          <KindSelect value={kind} onChange={setKind} />
          {objective.level === "quarterly" && (
            <label className="flex flex-col gap-1 text-sm font-medium text-ink-muted">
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
          <div className="flex gap-2">
            <Button type="submit" variant="primary">
              Save
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
              <span className={objective.kind === "committed" ? "text-accent" : ""}>{KIND_LABEL[objective.kind]}</span>
              {" · "}
              {objective.level === "annual" ? `Annual ${objective.period}` : objective.period.replace("-", " ")}
            </p>
            <h3 className="break-words font-semibold">{objective.title}</h3>
            {parentTitle && <p className="text-xs text-ink-muted">Supports “{parentTitle}”</p>}
          </div>
          <ScoreBadge value={value} label={objective.title} size="lg" />
        </div>
      )}
      <ScoreBar label={`${objective.title} score`} value={value} />
      <p className="text-xs text-ink-muted">
        {value === null
          ? `${KIND_LABEL[objective.kind]}: add 3–5 measurable key results.`
          : met
            ? `${KIND_LABEL[objective.kind]} target of ${KIND_EXPECTATION[objective.kind].toFixed(1)} met.`
            : `${KIND_LABEL[objective.kind]}: ${KIND_EXPECTATION[objective.kind].toFixed(1)} is the target.`}
      </p>

      <ul aria-label={`Key results of ${objective.title}`} className="flex flex-col gap-3">
        {keyResults.map((k, i) => (
          <KeyResultRow key={`${k.id}:${k.current}:${k.target}:${k.label}`} kr={k} index={i + 1} run={run} act={act} />
        ))}
        {keyResults.length === 0 && <li className="text-sm text-ink-muted">No key results yet.</li>}
      </ul>
      {krHint && <p className="text-xs text-warning">{krHint}</p>}

      <NewKeyResultForm objective={objective} run={run} act={act} />

      {!editing && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-2">
          <Button variant="ghost" onClick={() => setEditing(true)} aria-label={`Edit objective: ${objective.title}`}>
            Edit
          </Button>
          {confirmDelete ? (
            <>
              <Button variant="danger" onClick={() => run(() => act.deleteObjective(objective.id))}>
                Delete it and its key results
              </Button>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </>
          ) : (
            <Button variant="destructive" onClick={() => setConfirmDelete(true)} aria-label={`Delete objective: ${objective.title}`}>
              Delete
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function KeyResultRow({ kr, index, run, act }: { kr: KeyResult; index: number; run: Run; act: SummaryActions }) {
  const [current, setCurrent] = useState(String(kr.current));
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(kr.label);
  const [target, setTarget] = useState(String(kr.target));
  const value = keyResultScore(kr);
  const changed = current.trim() !== "" && Number(current) !== kr.current;

  function saveCurrent(e: FormEvent) {
    e.preventDefault();
    const n = Number(current);
    if (current.trim() === "" || !Number.isFinite(n)) return;
    void run(() => act.updateKeyResult({ id: kr.id, current: n }));
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    const ok = await run(() => act.updateKeyResult({ id: kr.id, label, target: Number(target) }));
    if (ok) setEditing(false);
  }

  return (
    <li className="flex flex-col gap-1 text-sm" aria-label={`KR${index}: ${kr.label}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 break-words">
          <span className="mr-1 text-xs font-semibold text-ink-muted">KR{index}</span>
          {kr.label}
        </span>
        <span className="flex shrink-0 items-baseline gap-2">
          <span className="tabular-nums text-ink-muted">
            {num(kr.current)} of {num(kr.target)}
          </span>
          <ScoreBadge value={value} label={`KR${index}`} />
        </span>
      </div>
      <ScoreBar label={`KR${index} score`} value={value} />
      {editing ? (
        <form onSubmit={saveEdit} className="flex flex-wrap items-end gap-2" aria-label={`Edit KR${index}`}>
          <label className="flex flex-1 flex-col gap-1 text-xs text-ink-muted">
            Label
            <input className={FIELD} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={160} />
          </label>
          <label className="flex w-28 flex-col gap-1 text-xs text-ink-muted">
            Target
            <input className={FIELD} type="number" step="any" min="0" value={target} onChange={(e) => setTarget(e.target.value)} />
          </label>
          <Button type="submit" variant="primary">
            Save
          </Button>
          <Button variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <form onSubmit={saveCurrent} className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            Current
            <input
              className={`${FIELD} w-28`}
              type="number"
              step="any"
              inputMode="decimal"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              aria-label={`Current value for KR${index}: ${kr.label}`}
            />
          </label>
          <Button type="submit" variant={changed ? "primary" : "secondary"} disabled={!changed}>
            Update
          </Button>
          <Button variant="ghost" onClick={() => setEditing(true)} aria-label={`Edit KR${index}`}>
            Edit
          </Button>
          <Button variant="destructive" onClick={() => run(() => act.deleteKeyResult(kr.id))} aria-label={`Delete KR${index}`}>
            Delete
          </Button>
        </form>
      )}
    </li>
  );
}

function NewKeyResultForm({ objective, run, act }: { objective: Objective; run: Run; act: SummaryActions }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [target, setTarget] = useState("");
  const [current, setCurrent] = useState("0");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await run(() =>
      act.createKeyResult({ objective_id: objective.id, label, target: Number(target), current: Number(current || 0) }),
    );
    if (ok) {
      setLabel("");
      setTarget("");
      setCurrent("0");
      setOpen(false);
    }
  }

  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)} aria-label={`Add key result to ${objective.title}`}>
        + Key result
      </Button>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-lg border border-line p-2" aria-label={`New key result for ${objective.title}`}>
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        Key result
        <input className={FIELD} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Signed pilots" maxLength={160} required />
      </label>
      <div className="flex gap-2">
        <label className="flex flex-1 flex-col gap-1 text-xs text-ink-muted">
          Current
          <input className={FIELD} type="number" step="any" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label className="flex flex-1 flex-col gap-1 text-xs text-ink-muted">
          Target
          <input className={FIELD} type="number" step="any" min="0" value={target} onChange={(e) => setTarget(e.target.value)} required />
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" variant="primary">
          Add key result
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function NewObjectiveForm({
  year,
  quarterLabel,
  objectives,
  run,
  act,
}: {
  year: string;
  quarterLabel: string;
  objectives: Objective[];
  run: Run;
  act: SummaryActions;
}) {
  const [level, setLevel] = useState<ObjectiveLevel>("quarterly");
  const [period, setPeriod] = useState(quarterLabel);
  const [title, setTitle] = useState("");
  const [parent, setParent] = useState("");
  const [kind, setKind] = useState<ObjectiveKind>("committed");
  const parents = objectives.filter((o) => o.level === "annual" && o.period === period.slice(0, 4));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await run(() => act.createObjective({ level, period, title, kind, parent_id: level === "quarterly" ? parent || null : null }));
    if (ok) {
      setTitle("");
      setParent("");
    }
  }

  return (
    <Card role="region" aria-labelledby="new-objective" className="flex flex-col gap-3">
      <h2 id="new-objective" className="text-sm font-semibold text-ink-muted">
        Add an objective
      </h2>
      <form onSubmit={submit} aria-label="New objective" className="grid gap-2 sm:grid-cols-3 sm:items-end">
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Level
          <select
            className={FIELD}
            value={level}
            onChange={(e) => {
              const next = e.target.value as ObjectiveLevel;
              setLevel(next);
              setPeriod(next === "annual" ? year : quarterLabel);
            }}
          >
            <option value="quarterly">Quarterly</option>
            <option value="annual">Annual</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Period
          <input
            className={FIELD}
            value={period}
            onChange={(e) => setPeriod(e.target.value.toUpperCase())}
            placeholder={level === "annual" ? "2026" : "2026-Q4"}
            pattern={level === "annual" ? "\\d{4}" : "\\d{4}-Q[1-4]"}
            required
          />
        </label>
        <KindSelect value={kind} onChange={setKind} />
        <label className="flex flex-col gap-1 text-xs text-ink-muted sm:col-span-3">
          Objective
          <input className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} required placeholder="Qualitative and inspiring: what, not how much" />
        </label>
        {level === "quarterly" ? (
          <label className="flex flex-col gap-1 text-xs text-ink-muted sm:col-span-2">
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
        ) : (
          <span className="hidden sm:col-span-2 sm:block" />
        )}
        <Button type="submit" variant="primary">
          Add objective
        </Button>
      </form>
    </Card>
  );
}

function KindSelect({ value, onChange }: { value: ObjectiveKind; onChange: (k: ObjectiveKind) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-ink-muted">
      Kind
      <select className={FIELD} value={value} onChange={(e) => onChange(e.target.value as ObjectiveKind)}>
        <option value="committed">Committed (expect 1.0)</option>
        <option value="aspirational">Aspirational (0.7 is a win)</option>
      </select>
    </label>
  );
}
