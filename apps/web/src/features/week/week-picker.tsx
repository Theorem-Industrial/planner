import Link from "next/link";
import { rangeLabel } from "./format";

export type WeekHistoryEntry = {
  start_date: string;
  end_date: string;
  /** Weekly signal in percent, or null when the week had no A items. */
  pct: number | null;
};

export type WeekPickerProps = {
  /** The open week. */
  current: { start_date: string; end_date: string };
  /** Sunday of the previous week, or null when there is none to open. */
  prev: string | null;
  /** Sunday of the next week, or null: nothing further ahead than next week. */
  next: string | null;
  /** Sunday of this calendar week; the "Back to this week" link shows whenever another week is open. */
  thisWeek: string;
  /** Existing weeks, newest first. */
  history: WeekHistoryEntry[];
};

const NAV = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-3 text-sm font-medium";

/** Previous/next arrows, a list of weeks with their signal, and a way back to this week. */
export function WeekPicker({ current, prev, next, thisWeek, history }: WeekPickerProps) {
  const viewingOther = current.start_date !== thisWeek;
  return (
    <nav aria-label="Week picker" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {prev ? (
          <Link href={`/week/${prev}`} className={`${NAV} border border-line`} aria-label="Previous week">
            ←
          </Link>
        ) : (
          <span className={`${NAV} border border-line opacity-40`} aria-disabled="true" aria-label="Previous week (none)">
            ←
          </span>
        )}
        <h2 className="flex-1 text-center text-lg font-semibold tracking-tight" aria-live="polite">
          {rangeLabel(current.start_date, current.end_date)}
        </h2>
        {next ? (
          <Link href={`/week/${next}`} className={`${NAV} border border-line`} aria-label="Next week">
            →
          </Link>
        ) : (
          <span className={`${NAV} border border-line opacity-40`} aria-disabled="true" aria-label="Next week (not available)">
            →
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {viewingOther && (
          <Link href={`/week/${thisWeek}`} className={`${NAV} bg-accent text-accent-ink`}>
            Back to this week
          </Link>
        )}
        <details className="text-sm">
          <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-line px-3 font-medium">
            All weeks
          </summary>
          <ul className="mt-2 flex flex-col divide-y divide-line rounded-xl border border-line bg-surface">
            {history.map((w) => (
              <li key={w.start_date}>
                <Link
                  href={`/week/${w.start_date}`}
                  aria-current={w.start_date === current.start_date ? "page" : undefined}
                  className="flex min-h-11 items-center justify-between gap-4 px-3 aria-[current=page]:font-semibold"
                >
                  <span>
                    {rangeLabel(w.start_date, w.end_date)}
                    {w.start_date === thisWeek ? " · this week" : ""}
                  </span>
                  <span className="tabular-nums text-ink-muted">{w.pct === null ? "no A items" : `${Math.round(w.pct)}%`}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </nav>
  );
}
