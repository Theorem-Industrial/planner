import { isOffFocus, OFF_FOCUS_THRESHOLD, type WeeklySignal } from "@planner/domain/signal";
import { SCORE_BAND_LABEL, scoreBand } from "@planner/domain/okrs";
import { Card } from "@/ui";
import { rangeLabel } from "./format";

/** A quarterly objective and its Measure What Matters score (0.0–1.0), or null with no key results. */
export type OkrBar = { id: string; title: string; score: number | null };

const BAND_TEXT = { green: "text-success", yellow: "text-warning", red: "text-danger" } as const;
const BAND_BG = { green: "bg-success", yellow: "bg-warning", red: "bg-danger" } as const;

/** This week's signal: done A items / total A items, with a bar and a note. Under 50% is "off focus". */
export function SignalCard({ signal, start, end }: { signal: WeeklySignal; start: string; end: string }) {
  const pct = signal.pct;
  const off = isOffFocus(pct);
  const note =
    pct === null
      ? "No A items in this week yet."
      : off
        ? `Off focus: under ${OFF_FOCUS_THRESHOLD}% of the A items are done.`
        : `On focus: ${signal.done} of ${signal.total} A items done.`;
  return (
    <Card role="region" aria-labelledby="signal-title" className="flex flex-col gap-2">
      <h3 id="signal-title" className="text-sm font-semibold text-ink-muted">
        Signal · {rangeLabel(start, end)}
      </h3>
      <p className="text-3xl font-semibold tabular-nums" data-testid="signal-value">
        {pct === null ? "–" : `${Math.round(pct)}%`}
      </p>
      <div
        role="progressbar"
        aria-label="Weekly signal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct === null ? undefined : Math.round(pct)}
        className="h-2 overflow-hidden rounded-full bg-ink/10"
      >
        <div className={`h-full ${off ? "bg-danger" : "bg-accent"}`} style={{ width: `${pct ?? 0}%` }} />
      </div>
      <p className={`text-sm ${off ? "font-medium text-danger" : "text-ink-muted"}`} data-testid="signal-note">
        {note}
      </p>
    </Card>
  );
}

/** Current-quarter OKR scores, one bar per quarterly objective. Always the current state, whichever week is open. */
export function OkrCard({ objectives }: { objectives: OkrBar[] }) {
  return (
    <Card role="region" aria-labelledby="okr-title" className="flex flex-col gap-2">
      <h3 id="okr-title" className="text-sm font-semibold text-ink-muted">
        Quarter OKRs
      </h3>
      {objectives.length === 0 ? (
        <p className="text-sm text-ink-muted">No quarterly objectives yet. They are added on the Summary page.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {objectives.map((o) => {
            const band = o.score === null ? null : scoreBand(o.score);
            return (
              <li key={o.id} className="flex flex-col gap-1 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="font-medium">{o.title}</span>
                  <span className={`tabular-nums font-semibold ${band ? BAND_TEXT[band] : "font-normal text-ink-muted"}`}>
                    {o.score === null ? "no key results" : o.score.toFixed(1)}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`${o.title} score`}
                  aria-valuemin={0}
                  aria-valuemax={1}
                  aria-valuenow={o.score ?? undefined}
                  aria-valuetext={o.score === null ? "No key results" : `${o.score.toFixed(1)}, ${SCORE_BAND_LABEL[band!]}`}
                  className="h-2 overflow-hidden rounded-full bg-ink/10"
                >
                  <div className={`h-full ${band ? BAND_BG[band] : ""}`} style={{ width: `${(o.score ?? 0) * 100}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
