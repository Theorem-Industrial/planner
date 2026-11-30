import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { createMemoryStore } from "@planner/domain/store/memory-store";
import type { PlannerStore } from "@planner/domain/store/planner-store";
import type { Item } from "@planner/domain/types";
import type { ItemMove } from "@planner/domain/week";
import { describeError } from "@/features/week/messages";
import { CalendarView } from "./calendar-view";

vi.mock("@/features/week/actions", () => ({ moveItemAction: vi.fn() }));
const shared = vi.hoisted(() => ({ store: null as PlannerStore | null }));
vi.mock("@/features/items/actions", () => ({
  deleteItemAction: async (id: string) => {
    const r = await shared.store!.deleteItem(id);
    return r.ok ? { ok: true } : { ok: false, message: "failed" };
  },
  updateItemAction: async (id: string, patch: Record<string, unknown>) => {
    const r = await shared.store!.updateItem(id, patch);
    if (!r.ok) return { ok: false, message: "failed" };
    return { ok: true, item: r.value, events: await shared.store!.listItemEvents(id) };
  },
  markDoneAction: vi.fn(),
  dropItemAction: vi.fn(),
}));

const SUNDAY = "2026-11-08";
const TODAY = "2026-11-11"; // Wednesday
let store: PlannerStore;

async function add(title: string, due: string, extra: { slot?: "A1" | "A2" | "A3" | "B2" | "B3" | "B8" | "B9"; org?: "truda" | "personal"; done?: boolean } = {}) {
  const r = await store.createItem({ title, org: extra.org ?? "truda", sunday: SUNDAY, due_date: due });
  if (!r.ok) throw new Error("seed");
  if (extra.slot) await store.moveItem(SUNDAY, r.value.id, { to: extra.slot });
  if (extra.done) await store.updateItem(r.value.id, { status: "done" });
  return r.value;
}

async function view(mode: "month" | "week" | "day" = "week") {
  const onMove = vi.fn(async (input: { sunday: string; id: string } & ItemMove) => {
    const { sunday, id, ...move } = input;
    const r = await store.moveItem(sunday, id, move);
    if (!r.ok) return { ok: false as const, message: describeError(r.error) };
    const week = (await store.getWeek(sunday))!;
    return { ok: true as const, week: week.week, assignments: week.assignments, items: await store.listItems({ week_id: week.week.id }), displacedId: null };
  });
  render(<CalendarView items={await store.listItems()} weeks={await store.listWeeks()} today={TODAY} initialMode={mode} onMove={onMove} />);
  return { onMove };
}

beforeEach(async () => {
  store = createMemoryStore();
  shared.store = store;
  await store.startWeek(SUNDAY);
});

const day = (name: string) => screen.getByRole("listitem", { name });

describe("CalendarView", () => {
  it("week view: Sunday to Saturday, today highlighted, each day sorted A, B, C", async () => {
    await add("Loose", "2026-11-11");
    await add("Focus", "2026-11-11", { slot: "B8" });
    await add("Deck", "2026-11-11", { slot: "A1" });
    await add("Friday thing", "2026-11-13");
    await view();
    expect(screen.getByTestId("calendar-title")).toHaveTextContent("Nov 8–14");
    const days = within(screen.getByRole("list", { name: "Week" })).getAllByRole("listitem", { name: /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) / });
    expect(days.map((d) => d.getAttribute("aria-label"))).toEqual(["Sun Nov 8", "Mon Nov 9", "Tue Nov 10", "Wed Nov 11", "Thu Nov 12", "Fri Nov 13", "Sat Nov 14"]);
    expect(day("Wed Nov 11")).toHaveAttribute("aria-current", "date");
    const chips = within(day("Wed Nov 11")).getAllByRole("button", { name: /, Truda/ }).map((b) => b.getAttribute("aria-label"));
    expect(chips).toEqual(["A1 Deck, Truda", "B8 Focus, Truda", "C Loose, Truda"]); // B8 = top of focus area 3
  });

  it("draws a line under the A items and a line under the B items of a day", async () => {
    await add("Loose", "2026-11-11");
    await add("Deck", "2026-11-11", { slot: "A1" });
    await add("Focus", "2026-11-11", { slot: "B8" });
    await add("B only", "2026-11-12", { slot: "B9" });
    await add("Only C", "2026-11-13");
    await view();
    const order = (name: string) =>
      Array.from(day(name).querySelectorAll("ul > li")).map((li) => li.getAttribute("data-testid")?.replace("divider-", "--- under ") ?? li.textContent?.match(/Loose|Deck|Focus|B only|Only C/)?.[0]);
    expect(order("Wed Nov 11")).toEqual(["Deck", "--- under A", "Focus", "--- under B", "Loose"]);
    expect(within(day("Wed Nov 11")).getByTestId("divider-A").className).toContain("h-1 rounded-full bg-ink");
    expect(within(day("Wed Nov 11")).getByTestId("divider-B").className).toContain("bg-ink/30");
    expect(order("Thu Nov 12")).toEqual(["B only"]); // nothing follows, so no line
    expect(order("Fri Nov 13")).toEqual(["Only C"]);
  });

  it("each chip has the same status colour as its card on Weekly Focus", async () => {
    const r = await add("Behind one", "2026-11-11");
    await store.updateItem(r.id, { stage: "behind" });
    await add("Finished", "2026-11-11", { done: true });
    await view();
    const chip = (name: RegExp) => within(day("Wed Nov 11")).getAllByRole("button", { name }).find((b) => b.hasAttribute("data-tone"))!;
    expect(chip(/Behind one/)).toHaveAttribute("data-tone", "behind");
    expect(chip(/Behind one/).className).toContain("bg-tone-orange");
    expect(chip(/Finished/)).toHaveAttribute("data-tone", "done");
  });

  it("done items are marked done in text and struck through; categories are listed as text", async () => {
    await add("Shipped", "2026-11-11", { done: true });
    await view();
    const chip = screen.getByRole("button", { name: "C Shipped, Truda, done" });
    expect(chip.querySelector(".line-through")).not.toBeNull();
    expect(within(screen.getByRole("list", { name: "Categories" })).getByText("Truda")).toBeInTheDocument();
  });

  it("switches quickly between month, week and day, and moves through time", async () => {
    const user = userEvent.setup();
    await add("Deck", "2026-11-11", { slot: "A1" });
    await view("month");
    expect(screen.getByTestId("calendar-title")).toHaveTextContent("November 2026");
    expect(within(day("Nov 11")).getByRole("button", { name: "A1 Deck, Truda" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByTestId("calendar-title")).toHaveTextContent("December 2026");
    await user.click(screen.getByRole("button", { name: "Today" }));
    await user.click(screen.getByRole("button", { name: "Day" }));
    expect(screen.getByRole("button", { name: "Day" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("region", { name: "Items due Nov 11" })).toHaveTextContent("Deck");
    await user.click(screen.getByRole("button", { name: "Week" }));
    expect(screen.getByTestId("calendar-title")).toHaveTextContent("Nov 8–14");
  });

  it("tapping a chip opens the item; editing the due date moves the chip", async () => {
    await add("Deck", "2026-11-11", { slot: "A1" });
    await view();
    fireEvent.click(screen.getByRole("button", { name: "A1 Deck, Truda" }));
    const dialog = screen.getByRole("dialog", { name: "Item details" });
    fireEvent.change(within(dialog).getByLabelText("Due date"), { target: { value: "2026-11-13" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(day("Fri Nov 13")).getByRole("button", { name: "A1 Deck, Truda" })).toBeInTheDocument());
    expect(within(day("Wed Nov 11")).queryByRole("button", { name: "A1 Deck, Truda" })).not.toBeInTheDocument();
  });

  it("reordering in the calendar changes the board order and labels (B3 above B2 becomes B2)", async () => {
    const user = userEvent.setup();
    await add("b1", "2026-11-20"); // another day holds B1
    const all = await store.listItems();
    await store.moveItem(SUNDAY, all[0]!.id, { to: "B1" });
    await add("Two", "2026-11-11", { slot: "B2" });
    await add("Three", "2026-11-11", { slot: "B3" });
    const { onMove } = await view();
    expect(within(day("Wed Nov 11")).getByRole("button", { name: "B2 Two, Truda" })).toBeInTheDocument();
    screen.getByRole("button", { name: "Reorder Three" }).focus();
    await user.keyboard(" {ArrowUp} ");
    await waitFor(() => expect(onMove).toHaveBeenCalled());
    await waitFor(() => expect(within(day("Wed Nov 11")).getByRole("button", { name: "B2 Three, Truda" })).toBeInTheDocument());
    expect(within(day("Wed Nov 11")).getByRole("button", { name: "B3 Two, Truda" })).toBeInTheDocument();
    const labels = Object.fromEntries((await store.listItems()).map((i: Item) => [i.title, i.code]));
    expect(labels).toMatchObject({ Three: "B2", Two: "B3" });
  });

  it("a board reorder shows up in the calendar order", async () => {
    await add("First", "2026-11-11", { slot: "A1" });
    const second = await add("Second", "2026-11-11", { slot: "A2" });
    await store.moveItem(SUNDAY, second.id, { to: "A1" });
    await view();
    const chips = within(day("Wed Nov 11")).getAllByRole("button", { name: /, Truda$/ }).map((b) => b.getAttribute("aria-label"));
    expect(chips).toEqual(["A1 Second, Truda", "A2 First, Truda"]);
  });

  it("refuses reordering across tiers and says why", async () => {
    const user = userEvent.setup();
    await add("Deck", "2026-11-11", { slot: "A1" });
    await add("Loose", "2026-11-11");
    const { onMove } = await view();
    screen.getByRole("button", { name: "Reorder Loose" }).focus();
    await user.keyboard(" {ArrowUp} ");
    expect(await screen.findByRole("alert")).toHaveTextContent("A stays before B and B before C");
    expect(onMove).not.toHaveBeenCalled();
  });
});
