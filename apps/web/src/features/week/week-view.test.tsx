import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { Item, Slot } from "@planner/domain/types";
import { createMemoryStore } from "@planner/domain/store/memory-store";
import type { PlannerStore, WeekView as StoreWeek } from "@planner/domain/store/planner-store";
import type { WeekActionOutcome } from "./actions";
import { describeError } from "./messages";
import { WeekView } from "./week-view";

vi.mock("./actions", () => ({
  assignSlotAction: vi.fn(),
  clearSlotAction: vi.fn(),
  renameFocusAreaAction: vi.fn(),
  addItemToSlotAction: vi.fn(),
}));

const SUNDAY = "2026-11-08";

async function setup() {
  const store: PlannerStore = createMemoryStore();
  const mk = async (title: string, org: "truda" | "theorem" | "arena" | "personal") => {
    const r = await store.createItem({ title, org });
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

  const out = async (
    r: Awaited<ReturnType<PlannerStore["assignSlot"]>>,
    displacedId: string | null = null,
  ): Promise<WeekActionOutcome> =>
    r.ok ? { ok: true, ...(r.value as StoreWeek), displacedId } : { ok: false, message: describeError(r.error) };

  const props = {
    sunday: SUNDAY,
    week: started.value.week,
    assignments: started.value.assignments,
    items,
    onAssign: async ({ slot, id }: { sunday: string; slot: never; id: string }) => {
      const before = await store.getWeek(SUNDAY);
      const occ = before?.assignments.find((a) => a.slot === slot)?.item_id ?? null;
      return out(await store.assignSlot(SUNDAY, slot, id), occ && occ !== id ? occ : null);
    },
    onClear: async ({ slot }: { sunday: string; slot: Slot }) => out(await store.clearSlot(SUNDAY, slot)),
    onAddItem: async ({ slot, title, org, sub }: { sunday: string; slot: Slot; title: string; org: "truda" | "theorem" | "arena" | "personal"; sub: string }) => {
      const created = await store.createItem({ title, org, sub });
      if (!created.ok) return { ok: false as const, message: describeError(created.error) };
      return out(await store.assignSlot(SUNDAY, slot, created.value.id));
    },
    onRename: async ({ position, name }: { sunday: string; position: 1 | 2 | 3; name: string }) =>
      out(await store.setFocusAreaName(SUNDAY, position, name || null)),
  };
  return { store, items, props };
}

describe("WeekView", () => {
  it("shows Business/Personal labels, three focus areas and the five B1–B5 connection slots", async () => {
    const { props } = await setup();
    render(<WeekView {...props} onAssign={props.onAssign as never} />);
    expect(screen.getByText("Business")).toBeInTheDocument();
    expect(screen.getByText("Personal")).toBeInTheDocument();
    for (const n of [1, 2, 3]) expect(screen.getByLabelText(`Focus area ${n} name`)).toBeInTheDocument();
    for (let n = 1; n <= 14; n++) expect(screen.getByRole("button", { name: new RegExp(`^B${n}: empty`) })).toBeInTheDocument();
  });

  it("assigns an item to a slot through the Move to… sheet", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...props} onAssign={props.onAssign as never} />);
    await user.click(screen.getByRole("button", { name: /^A1: empty/ }));
    const dialog = screen.getByRole("dialog", { name: "Move to A1" });
    await user.click(within(dialog).getByRole("button", { name: /Board deck/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: /^A1: Board deck/ })).toBeInTheDocument();
    expect((await store.getWeek(SUNDAY))?.assignments).toEqual([
      expect.objectContaining({ slot: "A1" }),
    ]);
  });

  it("toasts the displaced item when the target slot was taken", async () => {
    const user = userEvent.setup();
    const { props } = await setup();
    render(<WeekView {...props} onAssign={props.onAssign as never} />);
    await user.click(screen.getByRole("button", { name: /^B1: empty/ }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Board deck/ }));
    await screen.findByRole("button", { name: /^B1: Board deck/ });
    await user.click(screen.getByRole("button", { name: /^B1: Board deck/ }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Ship invoices/ }));
    expect(await screen.findByText("Board deck was displaced from B1 and is now C.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^B1: Ship invoices/ })).toBeInTheDocument();
  });

  it("rejects a wrong-kind item inline and keeps the sheet open", async () => {
    const user = userEvent.setup();
    const { props } = await setup();
    render(<WeekView {...props} onAssign={props.onAssign as never} />);
    await user.click(screen.getByRole("button", { name: /^A1: empty/ }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Dentist/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A1 only takes business items, and this one is personal.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^A1: empty/ })).toBeInTheDocument();
  });

  async function seedA1(props: Awaited<ReturnType<typeof setup>>["props"], items: Item[]) {
    const w = await props.onAssign({ sunday: SUNDAY, slot: "A1" as never, id: items[0]!.id });
    if (!w.ok) throw new Error("setup");
    return { ...props, assignments: w.assignments, week: w.week };
  }

  it("moves an item with the keyboard: space picks up, arrows choose, space drops", async () => {
    const user = userEvent.setup();
    const { props, items, store } = await setup();
    const seeded = await seedA1(props, items);
    render(<WeekView {...seeded} onAssign={props.onAssign as never} onClear={props.onClear} />);
    screen.getByRole("button", { name: "Pick up Board deck from A1" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    await user.keyboard(" ");
    expect(await screen.findByRole("alert")).toHaveTextContent("A3 only takes personal items");
    expect(screen.getByRole("button", { name: /^A1: Board deck/ })).toBeInTheDocument();

    // A1 → A2 (valid, business)
    screen.getByRole("button", { name: "Pick up Board deck from A1" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    await user.keyboard(" ");
    expect(await screen.findByRole("button", { name: /^A2: Board deck/ })).toBeInTheDocument();
    expect((await store.getWeek(SUNDAY))?.assignments).toEqual([expect.objectContaining({ slot: "A2" })]);
  });

  it("clears a slot by moving to the clear zone with the keyboard", async () => {
    const user = userEvent.setup();
    const { props, items, store } = await setup();
    const seeded = await seedA1(props, items);
    render(<WeekView {...seeded} onAssign={props.onAssign as never} onClear={props.onClear} />);
    screen.getByRole("button", { name: "Pick up Board deck from A1" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown>20/}");
    await user.keyboard(" ");
    expect(await screen.findByRole("button", { name: /^A1: empty/ })).toBeInTheDocument();
    expect((await store.getWeek(SUNDAY))?.assignments).toEqual([]);
  });

  it("shows the board check as a static reminder with no input", async () => {
    const { props } = await setup();
    render(<WeekView {...props} onAssign={props.onAssign as never} />);
    expect(screen.getByText(/Would I be embarrassed to share the top 2 business A's with my board\?/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /notes/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /pass|fail|save/i })).not.toBeInTheDocument();
  });

  it("lists connections (B1–B5) before the focus areas (B6–B14)", async () => {
    const { props } = await setup();
    render(<WeekView {...props} onAssign={props.onAssign as never} />);
    const conn = screen.getByRole("region", { name: "B · Connections" });
    for (let n = 1; n <= 5; n++) expect(within(conn).getByRole("button", { name: new RegExp(`^B${n}: empty`) })).toBeInTheDocument();
    expect(within(conn).queryByRole("button", { name: /^B6: empty/ })).not.toBeInTheDocument();
    const focus = screen.getByRole("region", { name: "B · Focus areas" });
    for (let n = 6; n <= 14; n++) expect(within(focus).getByRole("button", { name: new RegExp(`^B${n}: empty`) })).toBeInTheDocument();
    // Focus area 1 holds B6–B8.
    const f1 = screen.getByLabelText("Focus area 1 name").closest("div")!;
    expect(within(f1).getAllByRole("button", { name: /^B\d+: empty/ }).map((b) => b.getAttribute("aria-label")?.split(":")[0])).toEqual(["B6", "B7", "B8"]);
  });

  it("adds a connection as an ordinary item: the person is the title, the ask is the sub line", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...props} onAssign={props.onAssign as never} onAddItem={props.onAddItem} />);
    await user.click(screen.getByRole("button", { name: /^B1: empty/ }));
    const dialog = screen.getByRole("dialog", { name: "Move to B1" });
    await user.type(within(dialog).getByLabelText("Connection name"), "Sam Lee");
    await user.type(within(dialog).getByLabelText("Connection ask"), "Intro to the CFO");
    await user.click(within(dialog).getByRole("button", { name: "Add connection" }));
    const row = await screen.findByRole("button", { name: /^B1: Sam Lee/ });
    expect(row).toHaveTextContent("Intro to the CFO");
    const created = (await store.listItems()).find((i) => i.title === "Sam Lee")!;
    expect(created).toMatchObject({ sub: "Intro to the CFO", priority: "B" });
    expect((await store.getWeek(SUNDAY))?.assignments).toEqual([expect.objectContaining({ slot: "B1", item_id: created.id })]);
  });

  it("edits a focus-area name", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...props} onAssign={props.onAssign as never} onRename={props.onRename} />);
    const input = screen.getByLabelText("Focus area 2 name");
    await user.type(input, "Hiring{Enter}");
    await waitFor(async () =>
      expect((await store.getWeek(SUNDAY))?.week.focus_areas).toEqual([{ position: 2, name: "Hiring" }]),
    );
    expect(input).toHaveValue("Hiring");
  });
});
