import { isOffFocus, OFF_FOCUS_THRESHOLD, type WeeklySignal } from "@planner/domain/signal";
import { Card } from "@/ui";
import { rangeLabel } from "./format";

export type OkrBar = { id: string; title: string; progress: number | null };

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

/** Current-quarter OKR progress, one bar per quarterly objective. Always the current state, whichever week is open. */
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
          {objectives.map((o) => (
            <li key={o.id} className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between gap-2">
                <span className="font-medium">{o.title}</span>
                <span className="tabular-nums text-ink-muted">{o.progress === null ? "no key results" : `${Math.round(o.progress)}%`}</span>
              </div>
              <div
                role="progressbar"
                aria-label={`${o.title} progress`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={o.progress === null ? undefined : Math.round(o.progress)}
                className="h-2 overflow-hidden rounded-full bg-ink/10"
              >
                <div className="h-full bg-accent" style={{ width: `${o.progress ?? 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
