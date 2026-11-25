import { render, screen, within } from "@testing-library/react";
import type { DayPlan, Week } from "@planner/domain/types";
import { addDays } from "@planner/domain/dates";
import { ReviewView } from "./review-view";

const SUNDAY = "2026-11-08";
const TS = "2026-11-10T09:00:00.000Z";

const plan = (date: string, done: boolean[]): DayPlan => ({
  date,
  status: "confirmed",
  entries: done.map((d, i) => ({ position: (i + 1) as 1 | 2 | 3, item_id: null, text: `t${i}`, done: d })),
});

const week = (sunday: string, check: Week["board_check"]): Week => ({
  id: `wk-${sunday}`,
  start_date: sunday,
  end_date: addDays(sunday, 6),
  focus_areas: [],
  board_check: check,
});

describe("ReviewView", () => {
  const plans = [
    plan("2026-11-08", [true, true]), // 100%
    plan("2026-11-09", [true, false, false]), // 33% flagged
    plan("2026-11-10", [true, false]), // 50% not flagged
  ];

  it("renders bars, flags days under 50% and greys no-plan days", () => {
    render(<ReviewView sunday={SUNDAY} plans={plans} items={[]} weeks={[]} />);
    expect(screen.getByTestId("bar-2026-11-08")).toHaveAttribute("data-state", "ok");
    expect(screen.getByTestId("bar-2026-11-09")).toHaveAttribute("data-state", "flagged");
    expect(screen.getByTestId("bar-2026-11-10")).toHaveAttribute("data-state", "ok");
    for (const d of ["11", "12", "13", "14"]) {
      expect(screen.getByTestId(`bar-2026-11-${d}`)).toHaveAttribute("data-state", "none");
    }
    expect(screen.getByText("Mon 2026-11-09: 33%, flagged", { selector: "title" })).toBeInTheDocument();
    expect(screen.getByText("Wed 2026-11-11: no plan", { selector: "title" })).toBeInTheDocument();
    expect(screen.getByText("Flagged (under 50%): 2026-11-09")).toBeInTheDocument();
  });

  it("shows no-plan days as 'no plan', not 0%, and averages only planned days", () => {
    render(<ReviewView sunday={SUNDAY} plans={plans} items={[]} weeks={[]} />);
    expect(screen.getAllByText("no plan").length).toBeGreaterThanOrEqual(4);
    expect(screen.getByTestId("week-average")).toHaveTextContent("61%"); // (1 + 1/3 + 1/2) / 3
  });

  it("handles a week with no plans at all", () => {
    render(<ReviewView sunday={SUNDAY} plans={[]} items={[]} weeks={[]} />);
    expect(screen.getByTestId("week-average")).toHaveTextContent("no plan");
    expect(screen.getByText("No flagged days.")).toBeInTheDocument();
    expect(screen.getByText("No board checks yet.")).toBeInTheDocument();
  });

  it("lists the last 8 weeks, newest first", () => {
    const old = [plan("2026-11-01", [true])];
    render(<ReviewView sunday={SUNDAY} plans={[...old, ...plans]} items={[]} weeks={[]} />);
    const list = screen.getByRole("heading", { name: "Last 8 weeks" }).closest("section")!;
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent("2026-11-08");
    expect(rows[1]).toHaveTextContent("2026-11-01");
    expect(rows[1]).toHaveTextContent("100%");
    expect(rows[2]).toHaveTextContent("no plan");
  });

  it("shows the board-check history with notes, newest first", () => {
    const weeks = [
      week("2026-11-01", { passed: false, notes: "Too many C's", answered_at: TS }),
      week(SUNDAY, { passed: true, notes: "Solid", answered_at: TS }),
      week("2026-10-26", null),
    ];
    render(<ReviewView sunday={SUNDAY} plans={[]} items={[]} weeks={weeks} />);
    const section = screen.getByRole("heading", { name: "Board check history" }).closest("section")!;
    const rows = within(section).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("2026-11-08");
    expect(rows[0]).toHaveTextContent("Pass");
    expect(rows[0]).toHaveTextContent("Solid");
    expect(rows[1]).toHaveTextContent("Fail");
    expect(rows[1]).toHaveTextContent("Too many C's");
  });
});
