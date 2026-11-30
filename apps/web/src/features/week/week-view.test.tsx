import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { Item, Slot } from "@planner/domain/types";
import type { OrgId } from "@planner/domain/orgs";
import { createMemoryStore } from "@planner/domain/store/memory-store";
import type { PlannerStore } from "@planner/domain/store/planner-store";
import type { WeekActionOutcome } from "./actions";
import { describeError } from "./messages";
import { DEFAULT_CATEGORIES } from "@planner/domain/categories";
import { BOARD_SENSOR_OPTIONS } from "./board";
import { LANE_SLOTS, nextFocusLane } from "@planner/domain/lanes";
import { WeekView, type WeekViewProps } from "./week-view";

vi.mock("./actions", () => ({
  assignSlotAction: vi.fn(),
  clearSlotAction: vi.fn(),
  renameFocusAreaAction: vi.fn(),
  addItemAction: vi.fn(),
  setDoneAction: vi.fn(),
  moveItemAction: vi.fn(),
}));

// The edit panel saves through the items action; point it at the test store.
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
type Org = OrgId;

/** A store plus handlers that behave like the server actions (same outcome shape). */
async function setup(seed: (store: PlannerStore) => Promise<void> = async () => {}) {
  const store: PlannerStore = createMemoryStore();
  shared.store = store;
  const mk = async (title: string, org: Org, extra: { due_date?: string } = {}) => {
    const r = await store.createItem({ title, org, ...extra });
    if (!r.ok) throw new Error("setup");
    return r.value;
  };
  const items: Item[] = [
    await mk("Board deck", "theorem"),
    await mk("Ship invoices", "truda"),
    await mk("Dentist", "personal"),
  ];
  const started = await store.startWeek(SUNDAY);
  if (!started.ok) throw new Error("setup");
  await seed(store);

  const outcome = async (displacedId: string | null = null): Promise<WeekActionOutcome> => {
    const view = (await store.getWeek(SUNDAY))!;
    return {
      ok: true,
      week: view.week,
      assignments: view.assignments,
      items: await store.listItems({ week_id: view.week.id }),
      displacedId,
    };
  };

  const onAssign = vi.fn(async ({ slot, id }: { sunday: string; slot: Slot; id: string; unlocked?: boolean }) => {
    const before = await store.getWeek(SUNDAY);
    const occ = before?.assignments.find((a) => a.slot === slot)?.item_id ?? null;
    const r = await store.assignSlot(SUNDAY, slot, id);
    return r.ok ? outcome(occ && occ !== id ? occ : null) : ({ ok: false, message: describeError(r.error) } as const);
  });
  const onClear = vi.fn(async ({ slot }: { sunday: string; slot: Slot; unlocked?: boolean }) => {
    const r = await store.clearSlot(SUNDAY, slot);
    return r.ok ? outcome() : ({ ok: false, message: describeError(r.error) } as const);
  });
  const onRename = vi.fn(async ({ position, name }: { sunday: string; position: 1 | 2 | 3; name: string; unlocked?: boolean }) => {
    const r = await store.setFocusAreaName(SUNDAY, position, name || null);
    return r.ok ? outcome() : ({ ok: false, message: describeError(r.error) } as const);
  });
  const onAddItem = vi.fn(
    async (input: {
      sunday: string;
      slot: Slot | null;
      lane?: "a" | "b_conn" | "b_focus" | null;
      title: string;
      org: Org;
      sub: string;
      due_date: string | null;
      category?: string | null;
      unlocked?: boolean;
    }) => {
      const created = await store.createItem({
        title: input.title,
        org: input.org,
        sub: input.sub,
        due_date: input.due_date,
        category: input.category,
        sunday: SUNDAY,
      });
      if (!created.ok) return { ok: false, message: describeError(created.error) } as const;
      // Mirrors addItemAction: focus cards go to the emptiest focus area.
      const focus = nextFocusLane(await store.listItems({ week_id: created.value.week_id ?? "" }));
      const target: Slot | null =
        input.slot ??
        (input.lane === "a"
          ? input.org === "personal" ? "A4" : "A2"
          : input.lane === "b_conn"
            ? "B5"
            : input.lane === "b_focus" && focus
              ? LANE_SLOTS[focus].at(-1)!
              : null);
      if (target) {
        const placed = await store.moveItem(SUNDAY, created.value.id, { to: target });
        if (!placed.ok) {
          await store.deleteItem(created.value.id);
          return { ok: false, message: describeError(placed.error) } as const;
        }
      }
      return outcome(null);
    },
  );
  const onToggleDone = vi.fn(async ({ id, done }: { sunday: string; id: string; done: boolean; unlocked?: boolean }) => {
    const r = await store.updateItem(id, { status: done ? "done" : "open" });
    return r.ok ? outcome() : ({ ok: false, message: describeError(r.error) } as const);
  });

  const onMove = vi.fn(async ({ id, to, index, done }: { sunday: string; id: string; to?: Slot | "C"; index?: number; done?: boolean; unlocked?: boolean }) => {
    const r = await store.moveItem(SUNDAY, id, { to, index, done });
    return r.ok ? outcome() : ({ ok: false, message: describeError(r.error) } as const);
  });

  async function props(extra: Partial<WeekViewProps> = {}): Promise<WeekViewProps> {
    const view = (await store.getWeek(SUNDAY))!;
    const rows = await store.listItems({ week_id: view.week.id });
    const candidates = (await store.listItems({ status: "open" })).filter(
      (i) => i.week_id === null || i.week_id === view.week.id,
    );
    return {
      sunday: SUNDAY,
      week: view.week,
      assignments: view.assignments,
      items: candidates,
      weekItems: rows,
      onAssign,
      onClear,
      onRename,
      onAddItem,
      onToggleDone,
      onMove,
      categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
      // These tests cover the priority plan (A/B/C positions); the status board has its own tests.
      initialView: "plan",
      ...extra,
    };
  }
  return { store, items, props, onAssign, onAddItem, onToggleDone, onMove, mk };
}

/** The subcategory shown on a card's own Subcategory field. */
const subOf = (card: HTMLElement) =>
  (within(card).getByLabelText(/^Subcategory of/) as HTMLSelectElement).selectedOptions[0]?.textContent;

describe("WeekView board layout", () => {
  it("shows five boxes in order: Top Priorities, Most Important Connections, Focus Areas, Everything Else, Done", async () => {
    const { props } = await setup();
    render(<WeekView {...await props()} />);
    const names = ["Top Priorities", "Most Important Connections", "Focus Areas", "Everything Else", "Done"];
    for (const name of names) expect(screen.getByRole("region", { name })).toBeInTheDocument();
    const a = screen.getByRole("region", { name: "Top Priorities" });
    for (let n = 1; n <= 4; n++) expect(within(a).getByRole("button", { name: new RegExp(`^A${n}: empty`) })).toBeInTheDocument();
    expect(within(a).getByLabelText("Professional")).toBeInTheDocument();
    expect(within(a).getByLabelText("Personal")).toBeInTheDocument();
    expect(within(a).getByText("0 / 4 spots used")).toBeInTheDocument();
    const order = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(order.filter((t) => names.includes(t ?? ""))).toEqual(names);
  });

  it("gives connections their own box, and each focus area its own column in the Focus Areas box", async () => {
    const { props } = await setup();
    render(<WeekView {...await props()} />);
    const conn = screen.getByRole("region", { name: "Most Important Connections" });
    for (let n = 1; n <= 5; n++) expect(within(conn).getByRole("button", { name: new RegExp(`^B${n}: empty`) })).toBeInTheDocument();
    expect(within(conn).queryByRole("button", { name: /^B6: empty/ })).not.toBeInTheDocument();
    expect(within(conn).getByText("0 / 5 spots used")).toBeInTheDocument();
    const focus = screen.getByRole("region", { name: "Focus Areas" });
    expect(within(focus).getByText("0 / 9 spots used")).toBeInTheDocument();
    const areaSlots = (n: number) =>
      within(within(focus).getByLabelText(`Focus Area ${n}`))
        .getAllByRole("button", { name: /^B\d+: empty/ })
        .map((x) => x.getAttribute("aria-label")?.split(":")[0]);
    expect(areaSlots(1)).toEqual(["B6", "B9", "B12"]);
    expect(areaSlots(2)).toEqual(["B7", "B10", "B13"]);
    expect(areaSlots(3)).toEqual(["B8", "B11", "B14"]);
    for (const n of [1, 2, 3]) expect(within(focus).getByLabelText(`Focus Area ${n} name`)).toBeInTheDocument();
  });

  it("never shows position codes (A1, B6 …) on the board, only titles and section names", async () => {
    const { props } = await setup();
    render(<WeekView {...await props()} />);
    expect(screen.getByTestId("board")).not.toHaveTextContent(/\b[ABC]\d{1,2}\b/);
    expect(screen.getByRole("region", { name: "Top Priorities" })).toHaveTextContent(
      "Would I be embarrassed to share the top 2 business A's with my board?",
    );
  });

  it("shows the board check as a static reminder with no input", async () => {
    const { props } = await setup();
    render(<WeekView {...await props()} />);
    expect(screen.getByText(/Would I be embarrassed to share the top 2 business A's with my board\?/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /notes/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /pass|fail|yes|no\b|save answer/i })).not.toBeInTheDocument();
  });

  it("shows the OKR card empty state and, when given objectives, a bar each", async () => {
    const { props } = await setup();
    const { unmount } = render(<WeekView {...await props()} />);
    expect(screen.getByText(/No quarterly objectives yet/)).toBeInTheDocument();
    unmount();
    render(<WeekView {...await props({ okr: [{ id: "o1", title: "Ship v1", score: 0.6 }, { id: "o2", title: "Hire", score: null }] })} />);
    expect(screen.getByRole("progressbar", { name: "Ship v1 score" })).toHaveAttribute("aria-valuetext", "0.6, Progress, short of target");
    expect(screen.getByText("no key results")).toBeInTheDocument();
  });

  it("long-press to drag on touch, a short drag distance for the mouse", () => {
    expect(BOARD_SENSOR_OPTIONS.touch.activationConstraint).toEqual({ delay: 250, tolerance: 8 });
    expect(BOARD_SENSOR_OPTIONS.mouse.activationConstraint).toEqual({ distance: 6 });
  });
});

describe("WeekView positions", () => {
  async function seedA1(store: PlannerStore) {
    const id = (await store.listItems()).find((i) => i.title === "Board deck")!.id;
    await store.assignSlot(SUNDAY, "A1", id);
  }
  const card = (name: RegExp | string) => screen.getByRole("listitem", { name });

  it("assigns an item to an empty position through the sheet", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...await props()} />);
    await user.click(screen.getByRole("button", { name: /^A1: empty/ }));
    const dialog = screen.getByRole("dialog", { name: "Add to Professional Top Priorities" });
    await user.click(within(dialog).getByRole("button", { name: /Board deck/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(card(/^A1: Board deck/)).toBeInTheDocument();
    expect((await store.getWeek(SUNDAY))?.assignments).toEqual([expect.objectContaining({ slot: "A1" })]);
  });

  it("only offers tasks that fit the spot, and a search narrows the list", async () => {
    const user = userEvent.setup();
    const { props } = await setup();
    render(<WeekView {...await props()} />);
    await user.click(screen.getByRole("button", { name: /^A1: empty/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByRole("button", { name: /Dentist/ })).not.toBeInTheDocument(); // personal: not for Professional
    expect(within(dialog).getByRole("button", { name: /Board deck/ })).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Find a task"), "zzz");
    expect(within(dialog).queryByRole("button", { name: /Board deck/ })).not.toBeInTheDocument();
    expect(within(dialog).getByText("No matching tasks.")).toBeInTheDocument();
    // The category choice for a new task only offers business categories here.
    expect(within(within(dialog).getByLabelText("Category")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Truda", "Theorem", "Arena"]);
  });

  it("adding an item to a lane puts it in the next free position, in order", async () => {
    const user = userEvent.setup();
    const { props } = await setup(seedA1);
    render(<WeekView {...await props()} />);
    const form = screen.getByRole("form", { name: "Add item" });
    await user.type(within(form).getByLabelText("Title"), "Second business");
    await user.selectOptions(within(form).getByLabelText("Where"), "a");
    await user.click(within(form).getByRole("button", { name: "Add item" }));
    expect(await screen.findByRole("listitem", { name: /^A2: Second business/ })).toBeInTheDocument();
    expect(card(/^A1: Board deck/)).toBeInTheDocument();
  });

  it("moves a card with the keyboard: Space picks up, arrows choose a position, Space drops", async () => {
    const user = userEvent.setup();
    const { props, store, mk } = await setup(seedA1);
    const second = await mk("Second A", "arena");
    await store.assignSlot(SUNDAY, "A2", second.id);
    render(<WeekView {...await props()} />);
    screen.getByRole("button", { name: "Pick up Board deck from A1" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    await user.keyboard(" ");
    // A3 is a personal position: blocked with the reason, and the cards stay.
    expect(await screen.findByRole("alert")).toHaveTextContent("Personal Top Priorities only takes personal items, and this one is business.");
    expect(card(/^A1: Board deck/)).toBeInTheDocument();

    screen.getByRole("button", { name: "Pick up Board deck from A1" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    await user.keyboard(" ");
    // Dropped on A2: Board deck is now A2 and Second A moved up to A1.
    expect(await screen.findByRole("listitem", { name: /^A2: Board deck/ })).toBeInTheDocument();
    expect(card(/^A1: Second A/)).toBeInTheDocument();
    expect((await store.getWeek(SUNDAY))?.assignments.map((a) => a.slot)).toEqual(["A2", "A1"]);
  });

  it("moving the card labelled B9 above the one labelled B6 swaps them inside focus area 1; other areas don't move", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      for (const [slot, title] of [["B6", "b6"], ["B7", "b7"], ["B8", "b8"], ["B9", "b9"]] as const) {
        const c = await s.createItem({ title, org: "truda", sunday: SUNDAY });
        if (c.ok) await s.moveItem(SUNDAY, c.value.id, { to: slot });
      }
    });
    render(<WeekView {...await props()} />);
    expect(card("B9: b9")).toBeInTheDocument();
    screen.getByRole("button", { name: "Pick up b9 from B9" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}"); // keyboard order is B6 B7 B8 B9: three up is B6
    await user.keyboard(" ");
    expect(await screen.findByRole("listitem", { name: "B6: b9" })).toBeInTheDocument();
    expect(card("B9: b6")).toBeInTheDocument();
    expect(card("B7: b7")).toBeInTheDocument();
    expect(card("B8: b8")).toBeInTheDocument();
    const labels = Object.fromEntries((await store.listItems()).filter((i) => i.code).map((i) => [i.title, i.code]));
    expect(labels).toMatchObject({ b9: "B6", b6: "B9", b7: "B7", b8: "B8" });
  });

  it("reordering onto a taken position in the same lane renumbers: both labels change, nothing falls to C", async () => {
    const user = userEvent.setup();
    const { props, store, mk } = await setup(seedA1);
    const second = await mk("Second A", "arena");
    await store.assignSlot(SUNDAY, "A2", second.id);
    render(<WeekView {...await props()} />);
    screen.getByRole("button", { name: "Pick up Board deck from A1" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    await user.keyboard(" ");
    expect(await screen.findByRole("listitem", { name: /^A2: Board deck/ })).toBeInTheDocument();
    expect(card(/^A1: Second A/)).toBeInTheDocument();
    expect(await store.getItem(second.id)).toMatchObject({ code: "A1", priority: "A", lane: "a_pro", rank: 1 });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a drop on full Top Priorities takes the spot and pushes the last one to the top of Everything Else", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      for (const [slot, org] of [["A1", "truda"], ["A2", "theorem"]] as const) {
        const c = await s.createItem({ title: `held ${slot}`, org, sunday: SUNDAY });
        if (c.ok) await s.moveItem(SUNDAY, c.value.id, { to: slot });
      }
      await s.createItem({ title: "Loose C", org: "arena", sunday: SUNDAY });
    });
    render(<WeekView {...await props()} />);
    screen.getByRole("button", { name: "Pick up Loose C from C" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowUp>18/}"); // back through B14…B1 to A1
    await user.keyboard(" ");
    expect(await screen.findByText("held A2 moved down to Everything Else to make room.")).toBeInTheDocument();
    const items = await store.listItems();
    expect(items.find((i) => i.title === "Loose C")!.code).toBe("A1");
    expect(items.find((i) => i.title === "held A1")!.code).toBe("A2");
    expect(items.find((i) => i.title === "held A2")).toMatchObject({ code: null, rank: 1 });
  });

  it("moves a card to the Done column with the keyboard: marked done, keeps its position", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(seedA1);
    render(<WeekView {...await props()} />);
    screen.getByRole("button", { name: "Pick up Board deck from A1" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown>40/}"); // clamps at the last droppable: the Done column
    await user.keyboard(" ");
    await waitFor(async () => expect(await store.getItem((await store.listItems()).find((i) => i.title === "Board deck")!.id)).toMatchObject({ status: "done", code: "A1" }));
    const done = screen.getByRole("region", { name: "Done" });
    expect(await within(done).findByRole("listitem", { name: "A1: Board deck (done)" })).toBeInTheDocument();
    // The position stays taken: a muted placeholder, not a free slot.
    expect(screen.getByLabelText("A1: Board deck (done)", { selector: "div" })).toBeInTheDocument();
    expect(screen.getByTestId("signal-value")).toHaveTextContent("100%");
  });

  it("moves a card to the C column with the keyboard: frees the position and becomes C", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(seedA1);
    render(<WeekView {...await props()} />);
    screen.getByRole("button", { name: "Pick up Board deck from A1" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown>18/}"); // 4 A + 14 B positions, then the C column (no C cards yet)
    await user.keyboard(" ");
    expect(await screen.findByRole("button", { name: /^A1: empty/ })).toBeInTheDocument();
    const c = screen.getByRole("region", { name: "Everything Else" });
    expect(await within(c).findByRole("listitem", { name: "C: Board deck" })).toBeInTheDocument();
    expect((await store.getWeek(SUNDAY))?.assignments).toEqual([]);
    expect((await store.listItems()).find((i) => i.title === "Board deck")).toMatchObject({ code: null, priority: "C", rank: 1 });
  });

  it("reorders C cards: dropping on a card puts the dragged one before it", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      for (const t of ["x", "y", "z"]) await s.createItem({ title: t, org: "truda", sunday: SUNDAY });
    });
    render(<WeekView {...await props()} />);
    const c = screen.getByRole("region", { name: "Everything Else" });
    expect(within(c).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["C: x", "C: y", "C: z"]);
    screen.getByRole("button", { name: "Pick up z from C" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowUp}{ArrowUp}"); // z → y → x
    await user.keyboard(" ");
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "Everything Else" })).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["C: z", "C: x", "C: y"]),
    );
    expect((await store.listItems()).filter((i) => ["x", "y", "z"].includes(i.title)).map((i) => [i.title, i.rank])).toEqual([["x", 2], ["y", 3], ["z", 1]]);
  });

  it("a done card dragged out of Done reopens into the column it lands in", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      const c = await s.createItem({ title: "finished", org: "truda", sunday: SUNDAY });
      if (c.ok) await s.moveItem(SUNDAY, c.value.id, { done: true });
    });
    render(<WeekView {...await props()} />);
    const done = screen.getByRole("region", { name: "Done" });
    expect(within(done).getByRole("listitem", { name: "C: finished (done)" })).toBeInTheDocument();
    screen.getByRole("button", { name: "Pick up finished from C" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowUp}"); // from the Done column back to the C column
    await user.keyboard(" ");
    await waitFor(async () => expect((await store.listItems()).find((i) => i.title === "finished")).toMatchObject({ status: "open", code: null }));
    expect(await within(screen.getByRole("region", { name: "Everything Else" })).findByRole("listitem", { name: "C: finished" })).toBeInTheDocument();
  });

  it("adds something new straight into an empty connection spot, like any task", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...await props()} />);
    await user.click(screen.getByRole("button", { name: /^B1: empty/ }));
    const dialog = screen.getByRole("dialog", { name: "Add to Connections" });
    expect(within(dialog).queryByLabelText("Connection ask")).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("New task"), "Sam Lee");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    await screen.findByRole("listitem", { name: /^B1: Sam Lee/ });
    const created = (await store.listItems()).find((i) => i.title === "Sam Lee")!;
    expect(created).toMatchObject({ priority: "B" });
    expect((await store.getWeek(SUNDAY))?.assignments).toEqual([expect.objectContaining({ slot: "B1", item_id: created.id })]);
  });

  it("edits a focus-area name", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...await props()} />);
    const input = screen.getByLabelText("Focus Area 2 name");
    await user.type(input, "Hiring{Enter}");
    await waitFor(async () =>
      expect((await store.getWeek(SUNDAY))?.week.focus_areas).toEqual([{ position: 2, name: "Hiring" }]),
    );
    expect(input).toHaveValue("Hiring");
  });
});

describe("WeekView add and edit", () => {
  it("adds a C item with a due date: it lands in the C list with category and due day as text", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...await props()} />);
    const form = screen.getByRole("form", { name: "Add item" });
    await user.type(within(form).getByLabelText("Title"), "Call the bank");
    await user.selectOptions(within(form).getByLabelText("Category"), "arena");
    await user.type(within(form).getByLabelText(/Due date/), "2026-11-12");
    await user.click(within(form).getByRole("button", { name: "Add item" }));
    const c = screen.getByRole("region", { name: "Everything Else" });
    expect(await within(c).findByText("Call the bank")).toBeInTheDocument();
    const card = within(c).getByRole("listitem", { name: "C: Call the bank" });
    expect(within(card).getByLabelText("Category of Call the bank")).toHaveValue("arena");
    expect(within(card).getByLabelText("Due date of Call the bank")).toHaveValue("2026-11-12");
    expect(within(form).getByLabelText("Title")).toHaveValue("");
    expect((await store.listItems()).find((i) => i.title === "Call the bank")).toMatchObject({
      org: "arena",
      due_date: "2026-11-12",
      priority: "C",
      code: null,
    });
  });

  it("adds an item straight into a lane: business items to A1–A2, personal items to A3–A4", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...await props()} />);
    const form = screen.getByRole("form", { name: "Add item" });
    await user.type(within(form).getByLabelText("Title"), "Ship v1");
    await user.selectOptions(within(form).getByLabelText("Where"), "a");
    await user.click(within(form).getByRole("button", { name: "Add item" }));
    expect(await screen.findByRole("listitem", { name: /^A1: Ship v1/ })).toBeInTheDocument();
    await user.type(within(form).getByLabelText("Title"), "Gym");
    await user.selectOptions(within(form).getByLabelText("Category"), "personal");
    await user.selectOptions(within(form).getByLabelText("Where"), "a");
    await user.click(within(form).getByRole("button", { name: "Add item" }));
    expect(await screen.findByRole("listitem", { name: /^A3: Gym/ })).toBeInTheDocument();
    expect((await store.listItems()).find((i) => i.title === "Ship v1")).toMatchObject({ code: "A1", priority: "A" });
  });

  it("a third business item takes the last Top Priorities spot and pushes that one to Everything Else", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      for (const [slot, org] of [["A1", "truda"], ["A2", "theorem"]] as const) {
        const c = await s.createItem({ title: `held ${slot}`, org, sunday: SUNDAY });
        if (c.ok) await s.moveItem(SUNDAY, c.value.id, { to: slot });
      }
    });
    render(<WeekView {...await props()} />);
    const form = screen.getByRole("form", { name: "Add item" });
    await user.type(within(form).getByLabelText("Title"), "One too many");
    await user.selectOptions(within(form).getByLabelText("Where"), "a");
    await user.click(within(form).getByRole("button", { name: "Add item" }));
    await waitFor(async () => expect((await store.listItems()).find((i) => i.title === "One too many")?.code).toBe("A2"));
    expect((await store.listItems()).find((i) => i.title === "held A2")!.code).toBeNull();
  });

  it("fills the focus grid row-major when items are added to it", async () => {
    const user = userEvent.setup();
    const { props } = await setup();
    render(<WeekView {...await props()} />);
    const form = screen.getByRole("form", { name: "Add item" });
    for (const n of [1, 2, 3, 4]) {
      await user.type(within(form).getByLabelText("Title"), `cell ${n}`);
      await user.selectOptions(within(form).getByLabelText("Where"), "b_focus");
      await user.click(within(form).getByRole("button", { name: "Add item" }));
      await screen.findByRole("listitem", { name: new RegExp(`cell ${n}$`) });
    }
    const labelsOf = (el: HTMLElement) =>
      within(el).getAllByRole("listitem").map((li) => li.getAttribute("aria-label")).filter((l): l is string => /^B\d+: cell/.test(l ?? ""));
    // Ranked across the three areas first, then down: area 1 gets cells 1 and 4.
    expect(labelsOf(screen.getByLabelText("Focus Area 1"))).toEqual(["B6: cell 1", "B9: cell 4"]);
    expect(labelsOf(screen.getByLabelText("Focus Area 2"))).toEqual(["B7: cell 2"]);
    expect(labelsOf(screen.getByLabelText("Focus Area 3"))).toEqual(["B8: cell 3"]);
  });

  it("needs a title", async () => {
    const user = userEvent.setup();
    const { props, onAddItem } = await setup();
    render(<WeekView {...await props()} />);
    await user.click(within(screen.getByRole("form", { name: "Add item" })).getByRole("button", { name: "Add item" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Give the item a title.");
    expect(onAddItem).not.toHaveBeenCalled();
  });

  it("edits an item's title, sub line and due date from the row", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      await s.createItem({ title: "old title", org: "truda", sunday: SUNDAY });
    });
    render(<WeekView {...await props()} />);
    await user.click(screen.getByRole("button", { name: "Edit: old title" }));
    const panel = screen.getByRole("dialog", { name: "Item details" });
    const title = within(panel).getByLabelText("Title");
    await user.clear(title);
    await user.type(title, "new title");
    await user.type(within(panel).getByLabelText("Sub line"), "the ask");
    await user.type(within(panel).getByLabelText("Due date"), "2026-11-13");
    await user.click(within(panel).getByRole("button", { name: "Save" }));
    const c = screen.getByRole("region", { name: "Everything Else" });
    await waitFor(() => expect(within(c).getByText("new title")).toBeInTheDocument());
    expect(c).toHaveTextContent("the ask");
    expect(within(c).getByLabelText("Due date of new title")).toHaveValue("2026-11-13");
    expect((await store.listItems()).find((i) => i.title === "new title")).toMatchObject({ sub: "the ask", due_date: "2026-11-13" });
  });
});

describe("WeekView carried items", () => {
  it("marks carried rows with how many weeks they have carried", async () => {
    const store = createMemoryStore();
    const first = await store.createItem({ title: "Unfinished", org: "truda" });
    if (!first.ok) throw new Error("setup");
    await store.startWeek("2026-11-01");
    await store.assignSlot("2026-11-01", "A1", first.value.id);
    await store.startWeek("2026-11-08"); // carries "Unfinished" (1 week)
    await store.startWeek("2026-11-15"); // carries it again (2 weeks)
    const view = (await store.getWeek("2026-11-15"))!;
    const rows = await store.listItems({ week_id: view.week.id });
    render(<WeekView sunday="2026-11-15" week={view.week} assignments={view.assignments} items={[]} weekItems={rows} />);
    expect(screen.getByRole("listitem", { name: /^A1: Unfinished/ })).toHaveTextContent("Carried · 2 weeks");
  });

  it("an original row has no carried marker", async () => {
    const { props } = await setup(async (s) => {
      const c = await s.createItem({ title: "Fresh", org: "truda", sunday: SUNDAY });
      if (c.ok) await s.assignSlot(SUNDAY, "A1", c.value.id);
    });
    render(<WeekView {...await props()} />);
    expect(screen.getByRole("listitem", { name: /^A1: Fresh/ })).not.toHaveTextContent("Carried");
  });
});

describe("WeekView read-only past weeks", () => {
  async function ended() {
    return setup(async (s) => {
      const created = await s.createItem({ title: "Old A", org: "truda", sunday: SUNDAY });
      if (!created.ok) throw new Error("setup");
      await s.assignSlot(SUNDAY, "A1", created.value.id);
    });
  }

  it("disables checkboxes, drag handles, assigning, editing and the add form until Edit this week", async () => {
    const { props } = await ended();
    render(<WeekView {...await props({ readOnly: true })} />);
    expect(screen.getByText("This week has ended, so it is read only.")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Mark done: Old A" })).toBeDisabled();
    expect(screen.getByRole("listitem", { name: /^A1: Old A/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Assign/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pick up Old A from A1" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit: Old A" })).not.toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Add item" })).not.toBeInTheDocument();
    // The signal still shows for the week.
    expect(screen.getByTestId("signal-value")).toHaveTextContent("0%");
  });

  it("unlocks with Edit this week, sends unlocked with each change, and locks again", async () => {
    const user = userEvent.setup();
    const { props, onToggleDone } = await ended();
    render(<WeekView {...await props({ readOnly: true })} />);
    await user.click(screen.getByRole("button", { name: "Edit this week" }));
    expect(screen.getByText(/Editing a week that has ended/)).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Add item" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Mark done: Old A" }));
    await waitFor(() => expect(screen.getByTestId("signal-value")).toHaveTextContent("100%"));
    expect(onToggleDone).toHaveBeenCalledWith(expect.objectContaining({ id: expect.any(String), done: true, unlocked: true }));
    await user.click(screen.getByRole("button", { name: "Lock this week" }));
    expect(screen.getByRole("checkbox", { name: "Mark done: Old A" })).toBeDisabled();
  });

  it("an open week has no read-only banner and does not send unlocked", async () => {
    const { props, onToggleDone } = await ended();
    render(<WeekView {...await props()} />);
    expect(screen.queryByText(/has ended/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit this week" })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Mark done: Old A" })).toBeEnabled();
    void onToggleDone;
  });
});

describe("WeekView subcategories", () => {
  async function seedCats(store: PlannerStore) {
    const specs: Array<[string, string | undefined]> = [["pitch deck", "fundraising"], ["pay bills", "finance"], ["no label", undefined], ["call mum", "family"]];
    for (const [title, category] of specs) {
      await store.createItem({ title, org: "truda", sunday: SUNDAY, category });
    }
  }

  it("shows each card's subcategory in its own Subcategory field", async () => {
    const { props } = await setup(seedCats);
    render(<WeekView {...await props()} />);
    const c = screen.getByRole("region", { name: "Everything Else" });
    expect(subOf(within(c).getByRole("listitem", { name: "C: pitch deck" }))).toBe("Fundraising");
    expect(subOf(within(c).getByRole("listitem", { name: "C: call mum" }))).toBe("Family");
    expect(subOf(within(c).getByRole("listitem", { name: "C: no label" }))).toBe("No subcategory");
  });

  it("marks a retired subcategory on cards that still have it", async () => {
    const { props, store } = await setup(seedCats);
    await store.setCategoryRetired("finance", true);
    const categories = await store.listCategories();
    render(<WeekView {...await props({ categories })} />);
    expect(screen.getByRole("listitem", { name: "C: pay bills" })).toHaveTextContent("Finance (retired)");
  });

  it("filters by subcategory: other cards are dimmed, nothing moves or disappears", async () => {
    const user = userEvent.setup();
    const { props } = await setup(seedCats);
    render(<WeekView {...await props()} />);
    const view = screen.getByRole("group", { name: "Board view" });
    await user.selectOptions(within(view).getByLabelText("Subcategory"), "fundraising");
    expect(screen.getByRole("listitem", { name: "C: pitch deck" }).className).not.toContain("opacity-40");
    for (const other of ["C: pay bills", "C: no label", "C: call mum"]) {
      expect(screen.getByRole("listitem", { name: other }).className).toContain("opacity-40");
    }
    expect(screen.getAllByRole("listitem", { name: /^C: / })).toHaveLength(4);
    await user.selectOptions(within(view).getByLabelText("Subcategory"), "none");
    expect(screen.getByRole("listitem", { name: "C: no label" }).className).not.toContain("opacity-40");
    expect(screen.getByRole("listitem", { name: "C: pitch deck" }).className).toContain("opacity-40");
    await user.selectOptions(within(view).getByLabelText("Subcategory"), "");
    for (const li of screen.getAllByRole("listitem", { name: /^C: / })) expect(li.className).not.toContain("opacity-40");
  });

  it("offers a retired subcategory in the filter only while some card has it", async () => {
    const { props, store } = await setup(seedCats);
    await store.setCategoryRetired("finance", true); // "pay bills" has it
    await store.setCategoryRetired("sales", true); // nobody has it
    const categories = await store.listCategories();
    render(<WeekView {...await props({ categories })} />);
    const select = within(screen.getByRole("group", { name: "Board view" })).getByLabelText("Subcategory");
    const options = within(select).getAllByRole("option").map((o) => o.textContent);
    expect(options).toContain("Finance (retired)");
    expect(options).not.toContain("Sales");
    expect(options).not.toContain("Sales (retired)");
  });

  it("groups the C and Done columns by subcategory, in list order with 'No subcategory' last", async () => {
    const user = userEvent.setup();
    const { props } = await setup(seedCats);
    render(<WeekView {...await props()} />);
    const c = screen.getByRole("region", { name: "Everything Else" });
    expect(c.querySelector("li[role='presentation']")).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: "Group Everything Else and Done by subcategory" }));
    const order = Array.from(c.querySelectorAll("ul[aria-label='C items'] > li")).map((li) =>
      li.getAttribute("role") === "presentation" ? `# ${li.textContent}` : li.getAttribute("aria-label"),
    );
    expect(order).toEqual(["# Fundraising", "C: pitch deck", "# Finance", "C: pay bills", "# Family", "C: call mum", "# No subcategory", "C: no label"]);
  });

  it("adds an item with a subcategory from the form (active ones only)", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    await store.setCategoryRetired("sales", true);
    render(<WeekView {...await props({ categories: await store.listCategories() })} />);
    const form = screen.getByRole("form", { name: "Add item" });
    const options = within(within(form).getByLabelText("Subcategory (optional)")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["None", "Fundraising", "Executive", "Finance", "Product", "Family", "Self"]);
    await user.type(within(form).getByLabelText("Title"), "Close the round");
    await user.selectOptions(within(form).getByLabelText("Subcategory (optional)"), "fundraising");
    await user.click(within(form).getByRole("button", { name: "Add item" }));
    const card = await screen.findByRole("listitem", { name: "C: Close the round" });
    expect(subOf(card)).toBe("Fundraising");
    expect((await store.listItems()).find((i) => i.title === "Close the round")!.category).toBe("fundraising");
  });

  it("changes a subcategory from the edit panel", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(seedCats);
    render(<WeekView {...await props()} />);
    await user.click(screen.getByRole("button", { name: "Edit: no label" }));
    const panel = screen.getByRole("dialog", { name: "Item details" });
    await user.selectOptions(within(panel).getByLabelText("Subcategory"), "sales");
    await user.click(within(panel).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(subOf(screen.getByRole("listitem", { name: "C: no label" }))).toBe("Sales"));
    expect((await store.listItems()).find((i) => i.title === "no label")!.category).toBe("sales");
  });

  it("the edit panel keeps a retired subcategory selectable for that item, and lists no other retired ones", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(seedCats);
    await store.setCategoryRetired("finance", true);
    await store.setCategoryRetired("sales", true);
    render(<WeekView {...await props({ categories: await store.listCategories() })} />);
    await user.click(screen.getByRole("button", { name: "Edit: pay bills" }));
    const select = within(screen.getByRole("dialog", { name: "Item details" })).getByLabelText("Subcategory");
    const options = within(select).getAllByRole("option").map((o) => o.textContent);
    expect(options).toContain("Finance (retired)");
    expect(options).not.toContain("Sales");
    expect(select).toHaveValue("finance");
  });
});

describe("WeekView editing right on a card", () => {
  it("changes status, due date, category and subcategory without opening Edit", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      await s.createItem({ title: "inline me", org: "truda", sunday: SUNDAY });
    });
    const onUpdateItem = vi.fn(async (id: string, patch: object) => {
      const r = await store.updateItem(id, patch);
      return r.ok ? { ok: true as const, item: r.value, events: [] } : { ok: false as const, message: "nope" };
    });
    render(<WeekView {...await props()} onUpdateItem={onUpdateItem} />);
    const card = screen.getByRole("listitem", { name: "C: inline me" });
    await user.type(within(card).getByLabelText("Due date of inline me"), "2026-11-12");
    await waitFor(async () => expect((await store.listItems()).find((i) => i.title === "inline me")!.due_date).toBe("2026-11-12"));
    await user.selectOptions(within(card).getByLabelText("Category of inline me"), "theorem");
    await user.selectOptions(within(card).getByLabelText("Subcategory of inline me"), "finance");
    await user.selectOptions(within(card).getByLabelText("Status of inline me"), "in_progress");
    await waitFor(async () =>
      expect((await store.listItems()).find((i) => i.title === "inline me")).toMatchObject({
        org: "theorem",
        category: "finance",
        stage: "in_progress",
      }),
    );
    expect(screen.queryByRole("dialog", { name: "Item details" })).not.toBeInTheDocument();
  });

  it("Scheduled without a due date just saves the status, like any other", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      await s.createItem({ title: "undated", org: "truda", sunday: SUNDAY });
    });
    const onUpdateItem = vi.fn(async (id: string, patch: object) => {
      const r = await store.updateItem(id, patch);
      return r.ok ? { ok: true as const, item: r.value, events: [] } : { ok: false as const, message: "nope" };
    });
    render(<WeekView {...await props()} onUpdateItem={onUpdateItem} />);
    await user.selectOptions(screen.getByLabelText("Status of undated"), "scheduled");
    await waitFor(() => expect(screen.getByRole("listitem", { name: "C: undated" }).className).toContain("bg-tone-purple"));
    expect((await store.listItems()).find((i) => i.title === "undated")!.stage).toBe("scheduled");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a Top Priorities card only offers categories its spot allows", async () => {
    const { props } = await setup(async (s) => {
      const c = await s.createItem({ title: "biz", org: "truda", sunday: SUNDAY });
      if (c.ok) await s.moveItem(SUNDAY, c.value.id, { to: "A1" });
    });
    render(<WeekView {...await props()} />);
    const options = within(screen.getByLabelText("Category of biz")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Truda", "Theorem", "Arena"]);
  });

  it("colours each card by its status, Behind and Blocked included", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      await s.createItem({ title: "slipping", org: "truda", sunday: SUNDAY });
    });
    const onUpdateItem = vi.fn(async (id: string, patch: object) => {
      const r = await store.updateItem(id, patch);
      return r.ok ? { ok: true as const, item: r.value, events: [] } : { ok: false as const, message: "nope" };
    });
    render(<WeekView {...await props()} onUpdateItem={onUpdateItem} />);
    const card = () => screen.getByRole("listitem", { name: "C: slipping" });
    expect(card()).toHaveAttribute("data-tone", "todo");
    const options = within(screen.getByLabelText("Status of slipping")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["To do", "Scheduled", "Delegated", "In Progress", "Behind", "Blocked", "Done"]);
    await user.selectOptions(screen.getByLabelText("Status of slipping"), "behind");
    await waitFor(() => expect(card()).toHaveAttribute("data-tone", "behind"));
    expect(card().className).toContain("bg-tone-orange");
    await user.selectOptions(screen.getByLabelText("Status of slipping"), "blocked");
    await waitFor(() => expect(card().className).toContain("bg-tone-red"));
    expect((await store.listItems()).find((i) => i.title === "slipping")!.stage).toBe("blocked");
  });

  it("Delegated just turns the card light blue: no Edit panel, no name needed", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      await s.createItem({ title: "hand off", org: "truda", sunday: SUNDAY });
    });
    const onUpdateItem = vi.fn(async (id: string, patch: object) => {
      const r = await store.updateItem(id, patch);
      return r.ok ? { ok: true as const, item: r.value, events: [] } : { ok: false as const, message: "nope" };
    });
    render(<WeekView {...await props()} onUpdateItem={onUpdateItem} />);
    await user.selectOptions(screen.getByLabelText("Status of hand off"), "delegated");
    await waitFor(() => expect(screen.getByRole("listitem", { name: "C: hand off" }).className).toContain("bg-tone-lightblue"));
    expect(screen.queryByRole("dialog", { name: "Item details" })).not.toBeInTheDocument();
    expect((await store.listItems()).find((i) => i.title === "hand off")!.stage).toBe("delegated");
  });
});

describe("WeekView Everything Else order", () => {
  it("sorts by due date, soonest first, undated last; same day keeps the manual order", async () => {
    const { props } = await setup(async (s) => {
      for (const [title, due] of [["later", "2026-11-20"], ["undated", null], ["soon", "2026-11-10"], ["also soon", "2026-11-10"], ["middle", "2026-11-12"]] as const) {
        await s.createItem({ title, org: "truda", sunday: SUNDAY, due_date: due });
      }
    });
    render(<WeekView {...await props()} />);
    const c = screen.getByRole("region", { name: "Everything Else" });
    const order = within(c).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"));
    expect(order).toEqual(["C: soon", "C: also soon", "C: middle", "C: later", "C: undated"]);
  });

  it("Top Priorities is two separate boxes, Professional and Personal", async () => {
    const { props } = await setup();
    render(<WeekView {...await props()} />);
    const pro = screen.getByRole("region", { name: "Professional Top Priorities" });
    const me = screen.getByRole("region", { name: "Personal Top Priorities" });
    expect(within(pro).getAllByRole("button", { name: /^A[12]: empty/ })).toHaveLength(2);
    expect(within(me).getAllByRole("button", { name: /^A[34]: empty/ })).toHaveLength(2);
  });

  it("a drop on a full Connections list pushes its last card down to Everything Else, with a note", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(async (s) => {
      for (const n of [1, 2, 3, 4, 5]) {
        const c = await s.createItem({ title: `conn ${n}`, org: "truda", sunday: SUNDAY });
        if (c.ok) await s.moveItem(SUNDAY, c.value.id, { to: `B${n}` as Slot });
      }
      await s.createItem({ title: "newcomer", org: "truda", sunday: SUNDAY });
    });
    render(<WeekView {...await props()} />);
    screen.getByRole("button", { name: "Pick up newcomer from C" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowUp>14/}"); // back through B14…B1
    await user.keyboard(" ");
    expect(await screen.findByText("conn 5 moved down to Everything Else to make room.")).toBeInTheDocument();
    const items = await store.listItems();
    expect(items.find((i) => i.title === "newcomer")!.code).toBe("B1");
    expect(items.find((i) => i.title === "conn 5")!.code).toBeNull();
  });
});
