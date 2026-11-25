import Link from "next/link";
import { addDays } from "@planner/domain/dates";
import { FLAG_THRESHOLD, recentWeekAverages, weekTrend } from "@planner/domain/day";
import type { DayPlan, Item, Week } from "@planner/domain/types";
import { Card, Chip } from "@/ui";

export type ReviewViewProps = {
  sunday: string;
  /** Day plans covering at least the last 8 weeks up to the end of this week. */
  plans: DayPlan[];
  items: Item[];
  weeks: Week[];
};

const pct = (v: number | null) => (v === null ? "no plan" : `${Math.round(v * 100)}%`);
const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const W = 336;
const H = 140;
const BASE = 120;
const BAR_H = 100;
const SLOT = W / 7;
const BAR_W = 28;

export function ReviewView({ sunday, plans, items, weeks }: ReviewViewProps) {
  const trend = weekTrend(plans, sunday, items);
  const recent = recentWeekAverages(plans, sunday, items);
  const history = weeks
    .filter((w) => w.board_check !== null)
    .sort((a, b) => b.start_date.localeCompare(a.start_date));

  return (
    <div className="flex flex-col gap-8">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight">Review · week of {sunday}</h2>
        <nav aria-label="Review navigation" className="flex gap-1">
          <Link href={`/review/${addDays(sunday, -7)}`} className="inline-flex min-h-11 items-center px-3 text-sm">
            ← Prev
          </Link>
          <Link href={`/review/${addDays(sunday, 7)}`} className="inline-flex min-h-11 items-center px-3 text-sm">
            Next →
          </Link>
        </nav>
      </header>

      <section aria-labelledby="sn-title" className="flex flex-col gap-3">
        <h3 id="sn-title" className="text-sm font-semibold text-ink-muted">
          Signal:noise
        </h3>
        <Card className="flex flex-col gap-3">
          <p className="text-sm">
            Weekly average: <strong data-testid="week-average">{pct(trend.average)}</strong>
          </p>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label="Signal:noise by day"
            className="w-full max-w-md"
          >
            <line x1={0} x2={W} y1={BASE} y2={BASE} className="stroke-line" />
            <line
              x1={0}
              x2={W}
              y1={BASE - BAR_H * FLAG_THRESHOLD}
              y2={BASE - BAR_H * FLAG_THRESHOLD}
              strokeDasharray="4 4"
              className="stroke-line"
            />
            {trend.days.map((d, i) => {
              const x = i * SLOT + (SLOT - BAR_W) / 2;
              const label = `${DAY_LABELS[i]} ${d.date}: ${
                d.value === null ? "no plan" : `${pct(d.value)}${d.flagged ? ", flagged" : ""}`
              }`;
              const h = d.value === null ? 0 : Math.max(BAR_H * d.value, 2);
              return (
                <g key={d.date} data-testid={`bar-${d.date}`} data-state={d.value === null ? "none" : d.flagged ? "flagged" : "ok"}>
                  <title>{label}</title>
                  {d.value === null ? (
                    <rect x={x} y={BASE - 6} width={BAR_W} height={6} rx={2} className="fill-ink-muted opacity-30" />
                  ) : (
                    <rect
                      x={x}
                      y={BASE - h}
                      width={BAR_W}
                      height={h}
                      rx={3}
                      className={d.flagged ? "fill-danger" : "fill-accent"}
                    />
                  )}
                  <text x={x + BAR_W / 2} y={BASE + 16} textAnchor="middle" className="fill-ink-muted text-[10px]">
                    {DAY_LABELS[i]}
                  </text>
                </g>
              );
            })}
          </svg>
          <ul className="grid grid-cols-7 gap-1 text-center text-xs">
            {trend.days.map((d, i) => (
              <li
                key={d.date}
                className={d.value === null ? "text-ink-muted opacity-60" : d.flagged ? "font-semibold text-danger" : ""}
              >
                <span className="sr-only">{DAY_LABELS[i]} </span>
                {pct(d.value)}
              </li>
            ))}
          </ul>
          <p className="text-sm text-ink-muted">
            {trend.flagged.length === 0
              ? "No flagged days."
              : `Flagged (under 50%): ${trend.flagged.join(", ")}`}
          </p>
        </Card>
      </section>

      <section aria-labelledby="recent-title" className="flex flex-col gap-3">
        <h3 id="recent-title" className="text-sm font-semibold text-ink-muted">
          Last 8 weeks
        </h3>
        <ul className="flex flex-col gap-1">
          {[...recent].reverse().map((w) => (
            <li key={w.sunday} className="flex min-h-11 items-center justify-between rounded-lg border border-line bg-surface px-3 text-sm">
              <Link href={`/review/${w.sunday}`}>{w.sunday}</Link>
              <span className={w.average === null ? "text-ink-muted" : w.average < FLAG_THRESHOLD ? "text-danger" : ""}>
                {pct(w.average)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="board-title" className="flex flex-col gap-3">
        <h3 id="board-title" className="text-sm font-semibold text-ink-muted">
          Board check history
        </h3>
        {history.length === 0 ? (
          <p className="text-sm text-ink-muted">No board checks yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {history.map((w) => (
              <li key={w.start_date} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                <div className="flex items-center justify-between">
                  <Link href={`/week/${w.start_date}`}>{w.start_date}</Link>
                  <Chip>{w.board_check!.passed ? "Pass" : "Fail"}</Chip>
                </div>
                {w.board_check!.notes && <p className="mt-1 text-ink-muted">{w.board_check!.notes}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
