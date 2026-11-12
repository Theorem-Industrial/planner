import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { Item } from "@/domain/types";
import { createMemoryStore } from "@/store/memory-store";
import type { PlannerStore, WeekView as StoreWeek } from "@/store/planner-store";
import type { WeekActionOutcome } from "./actions";
import { describeError } from "./messages";
import { WeekView } from "./week-view";

vi.mock("./actions", () => ({
  assignSlotAction: vi.fn(),
  clearSlotAction: vi.fn(),
  renameFocusAreaAction: vi.fn(),
  addConnectionAction: vi.fn(),
  updateConnectionAction: vi.fn(),
}));

const MONDAY = "2026-11-09";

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
  const started = await store.startWeek(MONDAY);
  if (!started.ok) throw new Error("setup");

  const out = async (
    r: Awaited<ReturnType<PlannerStore["assignSlot"]>>,
    displacedId: string | null = null,
  ): Promise<WeekActionOutcome> =>
    r.ok ? { ok: true, ...(r.value as StoreWeek), displacedId } : { ok: false, message: describeError(r.error) };

  const props = {
    monday: MONDAY,
    week: started.value.week,
    assignments: started.value.assignments,
    items,
    connections: [],
    onAssign: async ({ slot, id }: { monday: string; slot: never; id: string }) => {
      const before = await store.getWeek(MONDAY);
      const occ = before?.assignments.find((a) => a.slot === slot)?.item_id ?? null;
      return out(await store.assignSlot(MONDAY, slot, id), occ && occ !== id ? occ : null);
    },
    onRename: async ({ position, name }: { monday: string; position: 1 | 2 | 3; name: string }) =>
      out(await store.setFocusAreaName(MONDAY, position, name || null)),
  };
  return { store, items, props };
}

describe("WeekView", () => {
  it("shows Business/Personal labels, three focus areas and five connection slots", async () => {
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
    expect((await store.getWeek(MONDAY))?.assignments).toEqual([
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
    expect(await screen.findByRole("status")).toHaveTextContent("Board deck was displaced from B1 and is now C.");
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

  it("edits a focus-area name", async () => {
    const user = userEvent.setup();
    const { props, store } = await setup();
    render(<WeekView {...props} onAssign={props.onAssign as never} onRename={props.onRename} />);
    const input = screen.getByLabelText("Focus area 2 name");
    await user.type(input, "Hiring{Enter}");
    await waitFor(async () =>
      expect((await store.getWeek(MONDAY))?.week.focus_areas).toEqual([{ position: 2, name: "Hiring" }]),
    );
    expect(input).toHaveValue("Hiring");
  });
});
