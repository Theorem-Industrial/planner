"use client";

import { useState, useTransition, type FormEvent } from "react";
import { keyResultProgress, objectiveProgress, OFF_FOCUS_THRESHOLD } from "@planner/domain/signal";
import type { Bar, SummarySection } from "@planner/domain/summary";
import type { KeyResult, Objective, ObjectiveLevel } from "@planner/domain/types";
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
  createObjective: (input: { level: ObjectiveLevel; period: string; title: string; parent_id: string | null }) => Promise<OkrOutcome>;
  updateObjective: (input: { id: string; title?: string; parent_id?: string | null }) => Promise<OkrOutcome>;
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
  objectives: Objective[];
  keyResults: KeyResult[];
  /** "2026" */
  year: string;
  /** "2026-Q4" */
  quarterLabel: string;
  actions?: Partial<SummaryActions>;
};

const FIELD = "min-h-11 rounded-md border border-line bg-surface px-3 text-sm text-ink";
const fmt = (pct: number | null) => (pct === null ? "–" : `${Math.round(pct)}%`);
const num = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 2 }));

/** Summary (first tab): annual and current-quarter signal with bars, then objectives and key results. */
export function SummaryView({ annual, quarter, objectives: initialObjectives, keyResults: initialKeyResults, year, quarterLabel, actions }: SummaryViewProps) {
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

      <div className="grid gap-4 lg:grid-cols-2">
        <SignalSection id="annual" title={`${annual.period} · year to date`} subtitle="By quarter" section={annual} />
        <SignalSection id="quarter" title={`${quarter.period.replace("-", " ")} · quarter to date`} subtitle="By week" section={quarter} />
      </div>

      <section aria-labelledby="annual-objectives" className="flex flex-col gap-3">
        <h2 id="annual-objectives" className="text-lg font-semibold tracking-tight">
          {year} objectives
        </h2>
        {annualObjectives.length === 0 && <p className="text-sm text-ink-muted">No annual objectives for {year} yet.</p>}
        <div className="grid gap-4 md:grid-cols-2">{annualObjectives.map(card)}</div>
      </section>

      <section aria-labelledby="quarter-objectives" className="flex flex-col gap-3">
        <h2 id="quarter-objectives" className="text-lg font-semibold tracking-tight">
          {quarterLabel.replace("-", " ")} objectives
        </h2>
        {quarterObjectives.length === 0 && <p className="text-sm text-ink-muted">No quarterly objectives for this quarter yet.</p>}
        <div className="grid gap-4 md:grid-cols-2">{quarterObjectives.map(card)}</div>
      </section>

      <NewObjectiveForm year={year} quarterLabel={quarterLabel} objectives={objectives} run={run} act={act} />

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

function ProgressBar({ label, pct }: { label: string; pct: number | null }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct === null ? undefined : Math.round(pct)}
      className="h-2 overflow-hidden rounded-full bg-ink/10"
    >
      <div className="h-full bg-accent" style={{ width: `${pct ?? 0}%` }} />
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const progress = objectiveProgress(objective, keyResults);

  async function save(e: FormEvent) {
    e.preventDefault();
    const ok = await run(() => act.updateObjective({ id: objective.id, title, ...(objective.level === "quarterly" ? { parent_id: parent || null } : {}) }));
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
            <h3 className="break-words font-semibold">{objective.title}</h3>
            <p className="text-xs text-ink-muted">
              {objective.level === "annual" ? `Annual · ${objective.period}` : `Quarterly · ${objective.period.replace("-", " ")}`}
              {parentTitle && ` · supports “${parentTitle}”`}
            </p>
          </div>
          <span className="shrink-0 text-sm font-semibold tabular-nums">{progress === null ? "–" : `${Math.round(progress)}%`}</span>
        </div>
      )}
      <ProgressBar label={`${objective.title} progress`} pct={progress} />

      <ul aria-label={`Key results of ${objective.title}`} className="flex flex-col gap-3">
        {keyResults.map((k, i) => (
          <KeyResultRow key={`${k.id}:${k.current}:${k.target}:${k.label}`} kr={k} index={i + 1} run={run} act={act} />
        ))}
        {keyResults.length === 0 && <li className="text-sm text-ink-muted">No key results yet.</li>}
      </ul>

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
  const pct = keyResultProgress(kr);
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
        <span className="shrink-0 tabular-nums text-ink-muted">
          {num(kr.current)} of {num(kr.target)}
        </span>
      </div>
      <ProgressBar label={`KR${index} progress`} pct={pct} />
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
  const parents = objectives.filter((o) => o.level === "annual" && o.period === period.slice(0, 4));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await run(() => act.createObjective({ level, period, title, parent_id: level === "quarterly" ? parent || null : null }));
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
      <form onSubmit={submit} aria-label="New objective" className="grid gap-2 md:grid-cols-[auto_auto_1fr_auto_auto] md:items-end">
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
            className={`${FIELD} w-28`}
            value={period}
            onChange={(e) => setPeriod(e.target.value.toUpperCase())}
            placeholder={level === "annual" ? "2026" : "2026-Q4"}
            pattern={level === "annual" ? "\\d{4}" : "\\d{4}-Q[1-4]"}
            required
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Objective
          <input className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} required />
        </label>
        {level === "quarterly" ? (
          <label className="flex flex-col gap-1 text-xs text-ink-muted">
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
          <span />
        )}
        <Button type="submit" variant="primary">
          Add objective
        </Button>
      </form>
    </Card>
  );
}
