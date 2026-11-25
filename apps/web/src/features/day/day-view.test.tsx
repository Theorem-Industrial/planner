import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { OrgId } from "@planner/domain/orgs";
import { createMemoryStore } from "@planner/domain/store/memory-store";
import type { PlannerStore } from "@planner/domain/store/planner-store";
import { describeError } from "../week/messages";
import type { DayActionOutcome, DayItemOutcome } from "./actions";
import { DayView } from "./day-view";

vi.mock("./actions", () => ({
  confirmDayAction: vi.fn(),
  swapEntryAction: vi.fn(),
  setTextDoneAction: vi.fn(),
  setItemDoneAction: vi.fn(),
}));

const DATE = "2026-11-12";
const SUNDAY = "2026-11-08";

async function setup() {
  // Clock pinned to DATE: completion only counts when it falls on or before the plan date.
  const store: PlannerStore = createMemoryStore({ now: () => `${DATE}T09:00:00.000Z` });
  const mk = async (title: string, org: OrgId, due_date: string | null = null) => {
    const r = await store.createItem({ title, org, due_date });
    if (!r.ok) throw new Error("setup");
    return r.value;
  };
  const deck = await mk("Board deck", "theorem", "2026-11-10");
  const invoices = await mk("Ship invoices", "truda");
  const dentist = await mk("Dentist", "personal");
  await mk("Call bank", "truda", DATE);
  await mk("Old report", "truda", "2026-11-05");
  await mk("Buy shoes", "personal", DATE);
  await mk("Next week", "arena", "2026-11-20");
  const started = await store.startWeek(SUNDAY);
  if (!started.ok) throw new Error("setup");
  for (const [slot, item] of [
    ["A1", deck],
    ["A3", dentist],
    ["B1", invoices],
  ] as const) {
    const r = await store.assignSlot(SUNDAY, slot, item.id);
    if (!r.ok) throw new Error("setup");
  }

  const plan = await store.getDayPlan(DATE);
  const items = await store.listItems();

  const planOut = async (r: Awaited<ReturnType<PlannerStore["confirmDayPlan"]>>): Promise<DayActionOutcome> =>
    r.ok ? { ok: true, plan: r.value } : { ok: false, message: describeError(r.error) };

  const handlers = {
    onConfirm: vi.fn(async ({ date }: { date: string }) => planOut(await store.confirmDayPlan(date))),
    onSwap: vi.fn(async ({ date, position, choice }: Parameters<NonNullable<React.ComponentProps<typeof DayView>["onSwap"]>>[0]) =>
      planOut(await store.swapDayPlanEntry(date, position, choice)),
    ),
    onTextDone: vi.fn(async ({ date, position, done }: { date: string; position: 1 | 2 | 3; done: boolean }) =>
      planOut(await store.setDayPlanTextDone(date, position, done)),
    ),
    onItemDone: vi.fn(async ({ id, done }: { id: string; done: boolean }): Promise<DayItemOutcome> => {
      const r = await store.updateItem(id, { status: done ? "done" : "open" });
      return r.ok ? { ok: true, item: r.value } : { ok: false, message: describeError(r.error) };
    }),
  };
  return { store, plan, items, handlers };
}

describe("DayView", () => {
  it("shows the suggestion as a draft and confirms it", async () => {
    const user = userEvent.setup();
    const { plan, items, handlers, store } = await setup();
    render(<DayView date={DATE} plan={plan} items={items} {...handlers} />);

    expect(plan.status).toBe("draft");
    const top = screen.getByRole("region", { name: "Top 3" });
    expect(within(top).getByText("Draft")).toBeInTheDocument();
    // Overdue A first, then the other A (A3), then B.
    const rows = within(top).getAllByRole("listitem");
    expect(within(rows[0]!).getByLabelText("Board deck")).toBeInTheDocument();
    expect(within(rows[1]!).getByLabelText("Dentist")).toBeInTheDocument();
    expect(within(rows[2]!).getByLabelText("Ship invoices")).toBeInTheDocument();

    await user.click(within(top).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(within(top).getByText("Confirmed")).toBeInTheDocument());
    expect(within(top).queryByRole("button", { name: "Confirm" })).not.toBeInTheDocument();
    expect((await store.getDayPlan(DATE)).status).toBe("confirmed");
  });

  it("j/k move between rows and x marks the focused one done", async () => {
    const user = userEvent.setup();
    const { plan, items, handlers } = await setup();
    render(<DayView date={DATE} plan={plan} items={items} {...handlers} />);
    const top = screen.getByRole("region", { name: "Top 3" });
    const rows = within(top).getAllByRole("listitem");

    await user.keyboard("j");
    expect(rows[0]).toHaveFocus();
    await user.keyboard("j");
    expect(rows[1]).toHaveFocus();
    await user.keyboard("k");
    expect(rows[0]).toHaveFocus();

    await user.keyboard("x");
    await waitFor(() => expect(handlers.onItemDone).toHaveBeenCalledTimes(1));
    expect(handlers.onItemDone.mock.calls[0]![0]).toMatchObject({ done: true });
    await waitFor(() => expect(within(rows[0]!).getByLabelText("Board deck")).toBeChecked());
  });

  it("swaps a position for another open item found by search", async () => {
    const user = userEvent.setup();
    const { plan, items, handlers, store } = await setup();
    render(<DayView date={DATE} plan={plan} items={items} {...handlers} />);

    await user.click(screen.getByRole("button", { name: "Swap position 2" }));
    const dialog = screen.getByRole("dialog", { name: "Position 2" });
    await user.type(within(dialog).getByLabelText("Search items or type free text"), "shoes");
    expect(within(dialog).queryByText("Old report")).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /Buy shoes/ }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const top = screen.getByRole("region", { name: "Top 3" });
    expect(within(within(top).getAllByRole("listitem")[1]!).getByLabelText("Buy shoes")).toBeInTheDocument();
    expect(within(top).queryByLabelText("Dentist")).not.toBeInTheDocument();
    expect((await store.getDayPlan(DATE)).entries[1]).toMatchObject({ position: 2 });
    // The swapped-out item isn't due, so it stays out of the rest of the day; the swapped-in one leaves it.
    const rest = screen.getByRole("region", { name: "Rest of the day" });
    expect(within(rest).queryByLabelText("Buy shoes")).not.toBeInTheDocument();
  });

  it("takes a free-text entry and ticks it", async () => {
    const user = userEvent.setup();
    const { plan, items, handlers, store } = await setup();
    render(<DayView date={DATE} plan={plan} items={items} {...handlers} />);

    await user.click(screen.getByRole("button", { name: "Swap position 3" }));
    const dialog = screen.getByRole("dialog", { name: "Position 3" });
    await user.type(within(dialog).getByLabelText("Search items or type free text"), "Call mum");
    await user.click(within(dialog).getByRole("button", { name: /Use “Call mum” as free text/ }));

    const box = await screen.findByLabelText("Call mum");
    expect(box).not.toBeChecked();
    await user.click(box);
    await waitFor(() => expect(box).toBeChecked());
    expect((await store.getDayPlan(DATE)).entries[2]).toMatchObject({ text: "Call mum", done: true });
  });

  it("ticks an item done in the top 3", async () => {
    const user = userEvent.setup();
    const { plan, items, handlers, store } = await setup();
    render(<DayView date={DATE} plan={plan} items={items} {...handlers} />);

    const box = screen.getByLabelText("Board deck");
    await user.click(box);
    await waitFor(() => expect(box).toBeChecked());
    expect(handlers.onItemDone).toHaveBeenCalledWith({ id: plan.entries[0]!.item_id, done: true });
    expect((await store.listItems({ status: "done" })).map((i) => i.title)).toEqual(["Board deck"]);
  });

  it("groups the rest of the day by org, excluding top-3 items and future items", async () => {
    const user = userEvent.setup();
    const { plan, items, handlers } = await setup();
    render(<DayView date={DATE} plan={plan} items={items} {...handlers} />);

    const rest = screen.getByRole("region", { name: "Rest of the day" });
    const truda = within(rest).getByRole("region", { name: "Truda" });
    const rows = within(truda).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Old report");
    expect(rows[1]).toHaveTextContent("Call bank");
    expect(within(rest).getByRole("region", { name: "Personal" })).toHaveTextContent("Buy shoes");
    expect(within(rest).queryByRole("region", { name: "Arena" })).not.toBeInTheDocument();
    expect(within(rest).queryByRole("region", { name: "Theorem" })).not.toBeInTheDocument();
    expect(within(rest).queryByText("Next week")).not.toBeInTheDocument();
    expect(within(rest).queryByText("Board deck")).not.toBeInTheDocument();

    await user.click(within(truda).getByLabelText("Call bank"));
    await waitFor(() => expect(within(rest).queryByLabelText("Call bank")).not.toBeInTheDocument());
  });

  it("shows an inline error when a swap is rejected", async () => {
    const user = userEvent.setup();
    const { plan, items, handlers } = await setup();
    handlers.onSwap.mockResolvedValueOnce({ ok: false, message: "That item is already in top 3 position 1." });
    render(<DayView date={DATE} plan={plan} items={items} {...handlers} />);
    await user.click(screen.getByRole("button", { name: "Swap position 2" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Buy shoes/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already in top 3");
  });
});
