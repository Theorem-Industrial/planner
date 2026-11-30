import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { DEFAULT_CATEGORIES } from "@planner/domain/categories";
import type { Item } from "@planner/domain/types";
import { StatusBoard } from "./status-board";

const now = "2026-11-12T15:00:00.000Z";
function row(id: string, extra: Partial<Item> = {}): Item {
  return {
    id, title: id, sub: "", notes: "", org: "truda", priority: "C", due_date: null, status: "open", move_count: 0,
    created_at: now, updated_at: now, completed_at: null, week_id: "w", code: null, lane: null, carried_from: null,
    carried_weeks: 0, key_result_id: null, rank: null, category: null, stage: "todo", delegated_to: null, ...extra,
  };
}

function setup(rows: Item[], locked = false) {
  const onMove = vi.fn();
  const onBlocked = vi.fn();
  const onToggleDone = vi.fn();
  const onEdit = vi.fn();
  render(
    <StatusBoard
      rows={rows}
      categories={DEFAULT_CATEGORIES.map((c) => ({ ...c }))}
      locked={locked}
      onMove={onMove}
      onBlocked={onBlocked}
      onToggleDone={onToggleDone}
      onEdit={onEdit}
    />,
  );
  return { onMove, onBlocked, onToggleDone, onEdit };
}

const column = (name: string) => screen.getByRole("region", { name });

describe("StatusBoard", () => {
  it("shows the five status columns with each card's derived priority label", () => {
    setup([
      row("Deck", { code: "A1", lane: "a_pro", rank: 1, priority: "A" }),
      row("Call Sam", { stage: "delegated", delegated_to: "Sam" }),
      row("Invoices", { status: "done", completed_at: now }),
      row("Gone", { status: "dropped" }),
    ]);
    for (const name of ["To do", "Scheduled", "Delegated", "In Progress", "Done"]) expect(column(name)).toBeInTheDocument();
    expect(within(column("To do")).getByRole("listitem", { name: /^A1: Deck/ })).toBeInTheDocument();
    expect(within(column("Delegated")).getByRole("listitem", { name: /^C: Call Sam/ })).toHaveTextContent("with Sam");
    expect(within(column("Done")).getByRole("listitem", { name: /Invoices \(done\)/ })).toBeInTheDocument();
    expect(screen.queryByText("Gone")).not.toBeInTheDocument();
  });

  it("filters by A/B/C with toggle chips; turning all off shows everything again", async () => {
    const user = userEvent.setup();
    setup([row("Deck", { code: "A1", lane: "a_pro", rank: 1 }), row("Loose")]);
    await user.click(screen.getByRole("button", { name: "C" }));
    expect(screen.getByRole("button", { name: "C" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("listitem", { name: /Loose/ })).not.toBeInTheDocument();
    expect(screen.getByText("1 hidden by filters")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "A" }));
    await user.click(screen.getByRole("button", { name: "B" }));
    expect(screen.getByRole("listitem", { name: /Loose/ })).toBeInTheDocument();
  });

  it("keyboard: drags a card across columns to change its status", async () => {
    const user = userEvent.setup();
    const { onMove } = setup([row("x")]);
    screen.getByRole("button", { name: "Pick up x" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}"); // Scheduled, Delegated, In Progress
    await user.keyboard(" ");
    expect(onMove).toHaveBeenCalledWith("x", { stage: "in_progress" });
  });

  it("dropping into Scheduled asks for a due date before saving", async () => {
    const user = userEvent.setup();
    const { onMove } = setup([row("x")]);
    screen.getByRole("button", { name: "Pick up x" }).focus();
    await user.keyboard(" {ArrowDown} ");
    expect(onMove).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog", { name: /pick a due date/ });
    fireEvent.change(within(dialog).getByLabelText("Due date"), { target: { value: "2026-11-20" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Schedule" }));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith("x", { stage: "scheduled", due_date: "2026-11-20" }));
  });

  it("dropping into Delegated asks who has it", async () => {
    const user = userEvent.setup();
    const { onMove } = setup([row("x")]);
    screen.getByRole("button", { name: "Pick up x" }).focus();
    await user.keyboard(" {ArrowDown}{ArrowDown} ");
    const dialog = await screen.findByRole("dialog", { name: /who has it/ });
    fireEvent.change(within(dialog).getByLabelText("Delegated to"), { target: { value: "Pat" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delegate" }));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith("x", { stage: "delegated", delegated_to: "Pat" }));
  });

  it("dragging B9 onto B8 in the same column reprioritizes it to B8", async () => {
    const user = userEvent.setup();
    const { onMove } = setup([
      row("b8", { code: "B8", lane: "b_focus3", rank: 1, priority: "B" }),
      row("b9", { code: "B9", lane: "b_focus1", rank: 2, priority: "B" }),
    ]);
    screen.getByRole("button", { name: "Pick up b9" }).focus();
    await user.keyboard(" {ArrowUp} "); // scard:b8 is just before scard:b9
    expect(onMove).toHaveBeenCalledWith("b9", { to: "B8" });
  });

  it("a blocked reorder reports the reason instead of saving", async () => {
    const user = userEvent.setup();
    const { onMove, onBlocked } = setup([
      row("a3", { org: "personal", code: "A3", lane: "a_personal", rank: 1, priority: "A" }),
      row("biz"),
    ]);
    screen.getByRole("button", { name: "Pick up biz" }).focus();
    await user.keyboard(" {ArrowUp} ");
    expect(onBlocked).toHaveBeenCalledWith("Personal Top Priorities only takes personal items, and this one is business.");
    expect(onMove).not.toHaveBeenCalled();
  });

  it("sets priority from the card: wrong kinds are disabled; a full Top Priorities spot can still be taken", async () => {
    const user = userEvent.setup();
    const { onMove } = setup([
      row("one", { code: "A1", lane: "a_pro", rank: 1, priority: "A" }),
      row("two", { code: "A2", lane: "a_pro", rank: 2, priority: "A" }),
      row("new"),
    ]);
    await user.click(screen.getByRole("button", { name: "Priority C: change priority of new" }));
    const dialog = screen.getByRole("dialog", { name: "Set priority" });
    expect(within(dialog).getByRole("button", { name: /^A1, now one$/ })).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: /^A3, empty \(personal only\)/ })).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: /^B6, empty/ }));
    expect(onMove).toHaveBeenCalledWith("new", { to: "B6" });
  });

  it("uses a long-press on touch so an ordinary swipe still scrolls", async () => {
    const { BOARD_SENSOR_OPTIONS } = await import("./board");
    expect(BOARD_SENSOR_OPTIONS.touch.activationConstraint.delay).toBe(250);
  });

  it("a locked (ended) week has no drag handles, priority buttons or edit buttons", () => {
    setup([row("x")], true);
    expect(screen.queryByRole("button", { name: "Pick up x" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /change priority/ })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Mark done: x" })).toBeDisabled();
  });
});
