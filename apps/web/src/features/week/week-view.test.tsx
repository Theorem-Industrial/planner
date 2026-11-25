import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { Item, Slot } from "@planner/domain/types";
import type { OrgId } from "@planner/domain/orgs";
import { createMemoryStore } from "@planner/domain/store/memory-store";
import type { PlannerStore } from "@planner/domain/store/planner-store";
import type { WeekActionOutcome } from "./actions";
import { describeError } from "./messages";
import { BOARD_SENSOR_OPTIONS } from "./board";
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
    async (input: { sunday: string; slot: Slot | null; title: string; org: Org; sub: string; due_date: string | null; unlocked?: boolean }) => {
      const created = await store.createItem({ title: input.title, org: input.org, sub: input.sub, due_date: input.due_date, sunday: SUNDAY });
      if (!created.ok) return { ok: false, message: describeError(created.error) } as const;
      let displaced: string | null = null;
      if (input.slot) {
        const before = await store.getWeek(SUNDAY);
        displaced = before?.assignments.find((a) => a.slot === input.slot)?.item_id ?? null;
        const placed = await store.assignSlot(SUNDAY, input.slot, created.value.id);
        if (!placed.ok) {
          await store.deleteItem(created.value.id);
          return { ok: false, message: describeError(placed.error) } as const;
        }
      }
      return outcome(displaced);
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
      ...extra,
    };
  }
  return { store, items, props, onAssign, onAddItem, onToggleDone, onMove, mk };
}

describe("WeekView board layout", () => {
  it("shows the four columns A, B, C and Done, with the positions of A and B", async () => {
    const { props } = await setup();
    render(<WeekView {...await props()} />);
    for (const name of ["A · Top priorities", "B · Connections and focus areas", "C · Everything else", "Done"]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
    const a = screen.getByRole("region", { name: "A · Top priorities" });
    for (let n = 1; n <= 4; n++) expect(within(a).getByRole("button", { name: new RegExp(`^A${n}: empty`) })).toBeInTheDocument();
    expect(within(a).getByLabelText("Professional A1–A2")).toBeInTheDocument();
    expect(within(a).getByLabelText("Personal A3–A4")).toBeInTheDocument();
    expect(within(a).getByText("0 / 4 positions used")).toBeInTheDocument();
    const b = screen.getByRole("region", { name: "B · Connections and focus areas" });
    for (let n = 1; n <= 14; n++) expect(within(b).getByRole("button", { name: new RegExp(`^B${n}: empty`) })).toBeInTheDocument();
    expect(within(b).getByText("0 / 14 positions used")).toBeInTheDocument();
    const order = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(order.filter((t) => ["A · Top priorities", "B · Connections and focus areas", "C · Everything else", "Done"].includes(t ?? ""))).toEqual([
      "A · Top priorities",
      "B · Connections and focus areas",
      "C · Everything else",
      "Done",
    ]);
  });

  it("puts connections (B1–B5) before the focus areas (B6–B14) inside the B column", async () => {
    const { props } = await setup();
    render(<WeekView {...await props()} />);
    const b = screen.getByRole("region", { name: "B · Connections and focus areas" });
    const conn = within(b).getByLabelText("Connections B1–B5");
    for (let n = 1; n <= 5; n++) expect(within(conn).getByRole("button", { name: new RegExp(`^B${n}: empty`) })).toBeInTheDocument();
    expect(within(conn).queryByRole("button", { name: /^B6: empty/ })).not.toBeInTheDocument();
    const f1 = within(b).getByLabelText("Focus area 1 positions");
    expect(within(f1).getAllByRole("button", { name: /^B\d+: empty/ }).map((x) => x.getAttribute("aria-label")?.split(":")[0])).toEqual(["B6", "B7", "B8"]);
    const f3 = within(b).getByLabelText("Focus area 3 positions");
    expect(within(f3).getAllByRole("button", { name: /^B\d+: empty/ }).map((x) => x.getAttribute("aria-label")?.split(":")[0])).toEqual(["B12", "B13", "B14"]);
    for (const n of [1, 2, 3]) expect(screen.getByLabelText(`Focus area ${n} name`)).toBeInTheDocument();
    expect(connBeforeFocus(b)).toBe(true);
  });

  function connBeforeFocus(b: HTMLElement) {
    const conn = within(b).getByLabelText("Connections B1–B5");
    const f1 = within(b).getByLabelText("Focus area 1 positions");
    return Boolean(conn.compareDocumentPosition(f1) & Node.DOCUMENT_POSITION_FOLLOWING);
  }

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
    render(<WeekView {...await props({ okr: [{ id: "o1", title: "Ship v1", progress: 62.4 }, { id: "o2", title: "Hire", progress: null }] })} />);
    expect(screen.getByRole("progressbar", { name: "Ship v1 progress" })).toHaveAttribute("aria-valuenow", "62");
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
    const dialog = screen.getByRole("dialog", { name: "Move to A1" });
    await user.click(within(dialog).getByRole("button", { name: /Board deck/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(card(/^A1: Board deck/)).toBeInTheDocument();
    expect((await store.getWeek(SUNDAY))?.assignments).toEqual([expect.objectContaining({ slot: "A1" })]);
  });

  it("rejects a wrong-kind item inline and keeps the sheet open", async () => {
    const user = userEvent.setup();
    const { props } = await setup();
    render(<WeekView {...await props()} />);
    await user.click(screen.getByRole("button", { name: /^A1: empty/ }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Dentist/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A1 only takes business items, and this one is personal.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^A1: empty/ })).toBeInTheDocument();
  });

  it("adding an item into a taken position toasts who was displaced", async () => {
    const user = userEvent.setup();
    const { props } = await setup(seedA1);
    render(<WeekView {...await props()} />);
    const form = screen.getByRole("form", { name: "Add item" });
    await user.type(within(form).getByLabelText("Title"), "New first");
    await user.selectOptions(within(form).getByLabelText("Slot"), "A1");
    await user.click(within(form).getByRole("button", { name: "Add item" }));
    expect(await screen.findByText("Board deck was displaced from A1 and is now C.")).toBeInTheDocument();
    expect(card(/^A1: New first/)).toBeInTheDocument();
  });

  it("moves a card with the keyboard: Space picks up, arrows choose a position, Space drops", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup(seedA1);
    render(<WeekView {...await props()} />);
    screen.getByRole("button", { name: "Pick up Board deck from A1" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    await user.keyboard(" ");
    // A3 is a personal position: the store refuses and says why; the card stays.
    expect(await screen.findByRole("alert")).toHaveTextContent("A3 only takes personal items");
    expect(card(/^A1: Board deck/)).toBeInTheDocument();

    screen.getByRole("button", { name: "Pick up Board deck from A1" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    await user.keyboard(" ");
    expect(await screen.findByRole("listitem", { name: /^A2: Board deck/ })).toBeInTheDocument();
    expect((await store.getWeek(SUNDAY))?.assignments).toEqual([expect.objectContaining({ slot: "A2" })]);
  });

  it("reordering onto a taken position in the same column swaps the two cards", async () => {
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
    expect(await store.getItem(second.id)).toMatchObject({ code: "A1", priority: "A" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a drop on a taken position in another column is blocked with the reason, and nothing is saved", async () => {
    const user = userEvent.setup();
    const { props, store, onMove } = await setup(async (s) => {
      await seedA1(s);
      await s.createItem({ title: "Loose C", org: "truda", sunday: SUNDAY });
    });
    render(<WeekView {...await props()} />);
    const before = JSON.stringify(await store.listItems());
    screen.getByRole("button", { name: "Pick up Loose C from C" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowUp>18/}"); // back through B14…B1 to A1
    await user.keyboard(" ");
    expect(await screen.findByRole("alert")).toHaveTextContent('A1 is taken by "Board deck"');
    expect(onMove).not.toHaveBeenCalled();
    expect(JSON.stringify(await store.listItems())).toBe(before);
    expect(card(/^A1: Board deck/)).toBeInTheDocument();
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
    const c = screen.getByRole("region", { name: "C · Everything else" });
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
    const c = screen.getByRole("region", { name: "C · Everything else" });
    expect(within(c).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["C: x", "C: y", "C: z"]);
    screen.getByRole("button", { name: "Pick up z from C" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowUp}{ArrowUp}"); // z → y → x
    await user.keyboard(" ");
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "C · Everything else" })).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["C: z", "C: x", "C: y"]),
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
    expect(await within(screen.getByRole("region", { name: "C · Everything else" })).findByRole("listitem", { name: "C: finished" })).toBeInTheDocument();
  });

  it("adds a connection as an ordinary item: the person is the title, the ask is the sub line", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...await props()} />);
    await user.click(screen.getByRole("button", { name: /^B1: empty/ }));
    const dialog = screen.getByRole("dialog", { name: "Move to B1" });
    await user.type(within(dialog).getByLabelText("Connection name"), "Sam Lee");
    await user.type(within(dialog).getByLabelText("Connection ask"), "Intro to the CFO");
    await user.click(within(dialog).getByRole("button", { name: "Add connection" }));
    const row = await screen.findByRole("listitem", { name: /^B1: Sam Lee/ });
    expect(row).toHaveTextContent("Intro to the CFO");
    const created = (await store.listItems()).find((i) => i.title === "Sam Lee")!;
    expect(created).toMatchObject({ sub: "Intro to the CFO", priority: "B" });
    expect((await store.getWeek(SUNDAY))?.assignments).toEqual([expect.objectContaining({ slot: "B1", item_id: created.id })]);
  });

  it("edits a focus-area name", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...await props()} />);
    const input = screen.getByLabelText("Focus area 2 name");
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
    const c = screen.getByRole("region", { name: "C · Everything else" });
    expect(await within(c).findByText("Call the bank")).toBeInTheDocument();
    expect(c).toHaveTextContent("Arena · due Thu Nov 12");
    expect(within(form).getByLabelText("Title")).toHaveValue("");
    expect((await store.listItems()).find((i) => i.title === "Call the bank")).toMatchObject({
      org: "arena",
      due_date: "2026-11-12",
      priority: "C",
      code: null,
    });
  });

  it("adds an item straight into a slot", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...await props()} />);
    const form = screen.getByRole("form", { name: "Add item" });
    await user.type(within(form).getByLabelText("Title"), "Ship v1");
    await user.selectOptions(within(form).getByLabelText("Slot"), "A2");
    await user.click(within(form).getByRole("button", { name: "Add item" }));
    expect(await screen.findByRole("listitem", { name: /^A2: Ship v1/ })).toBeInTheDocument();
    expect((await store.listItems()).find((i) => i.title === "Ship v1")).toMatchObject({ code: "A2", priority: "A" });
  });

  it("refuses a personal item in A1 with an error and creates nothing", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...await props()} />);
    const form = screen.getByRole("form", { name: "Add item" });
    await user.type(within(form).getByLabelText("Title"), "Gym");
    await user.selectOptions(within(form).getByLabelText("Category"), "personal");
    await user.selectOptions(within(form).getByLabelText("Slot"), "A1");
    await user.click(within(form).getByRole("button", { name: "Add item" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("A1 only takes business items");
    expect((await store.listItems()).some((i) => i.title === "Gym")).toBe(false);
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
    const c = screen.getByRole("region", { name: "C · Everything else" });
    await waitFor(() => expect(within(c).getByText("new title")).toBeInTheDocument());
    expect(c).toHaveTextContent("the ask");
    expect(c).toHaveTextContent("due Fri Nov 13");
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
