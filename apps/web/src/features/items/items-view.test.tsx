import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { Item } from "@planner/domain/types";
import { groupItems } from "./group";
import { dueLabel } from "@/features/week/format";
import { ItemsView } from "./items-view";

vi.mock("./actions", () => ({ markDoneAction: vi.fn(), dropItemAction: vi.fn(), addTaskAction: vi.fn(), deleteItemAction: vi.fn(), updateItemAction: vi.fn() }));

const TODAY = "2026-11-12";

function item(over: Partial<Item> & Pick<Item, "id" | "title">): Item {
  return {
    sub: "",
    week_id: null,
    code: null,
    carried_from: null,
    carried_weeks: 0,
    key_result_id: null,
    rank: null,
    lane: null,
    category: null,
    stage: "todo",
    delegated_to: null,
    notes: "",
    org: "truda",
    priority: "C",
    due_date: null,
    status: "open",
    move_count: 0,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    completed_at: null,
    ...over,
  };
}

const ITEMS: Item[] = [
  item({ id: "a", title: "Board deck", priority: "A", org: "theorem", due_date: "2026-11-10", move_count: 2 }),
  item({ id: "b", title: "Hire designer", priority: "B", org: "truda", due_date: "2026-11-20" }),
  item({ id: "c", title: "Buy shoes", priority: "C", org: "personal", due_date: TODAY }),
  item({ id: "d", title: "Old thing", priority: "C", status: "done" }),
];

const ok = () => Promise.resolve({ ok: true as const });

describe("groupItems", () => {
  it("groups open items by priority, dated first, and filters by org", () => {
    const g = groupItems([...ITEMS, item({ id: "e", title: "Undated", priority: "A" })]);
    expect(g.A.map((i) => i.id)).toEqual(["a", "e"]);
    expect(g.C.map((i) => i.id)).toEqual(["c"]);
    expect(groupItems(ITEMS, "truda").B.map((i) => i.id)).toEqual(["b"]);
    expect(groupItems(ITEMS, "truda").A).toEqual([]);
  });
});

describe("ItemsView keyboard", () => {
  it("j/k move focus between rows and x marks the focused row done", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn(ok);
    render(<ItemsView items={ITEMS} today={TODAY} onDone={onDone} onDrop={ok} />);
    const rows = screen.getAllByRole("listitem");

    await user.keyboard("j");
    expect(rows[0]).toHaveFocus();
    await user.keyboard("j");
    expect(rows[1]).toHaveFocus();
    await user.keyboard("k");
    expect(rows[0]).toHaveFocus();

    await user.keyboard("j");
    await user.keyboard("x");
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("b"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("x does nothing before a row is focused", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn(ok);
    render(<ItemsView items={ITEMS} today={TODAY} onDone={onDone} onDrop={ok} />);
    await user.keyboard("x");
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("ItemsView", () => {
  it("groups open items under A / B / C headings and hides done ones", () => {
    render(<ItemsView items={ITEMS} today={TODAY} onDone={ok} onDrop={ok} />);
    for (const [name, title] of [
      [/^A/, "Board deck"],
      [/^B/, "Hire designer"],
      [/^C/, "Buy shoes"],
    ] as const) {
      const section = screen.getByRole("region", { name });
      expect(within(section).getByText(title)).toBeInTheDocument();
    }
    expect(screen.queryByText("Old thing")).not.toBeInTheDocument();
  });

  it("filters by org and links the org tabs", () => {
    render(<ItemsView items={ITEMS} org="truda" today={TODAY} onDone={ok} onDrop={ok} />);
    expect(screen.getByText("Hire designer")).toBeInTheDocument();
    expect(screen.queryByText("Board deck")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^A/ })).not.toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Category filter" });
    expect(within(nav).getByRole("link", { name: "Truda" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Theorem" })).toHaveAttribute("href", "/items/theorem");
    expect(within(nav).getByRole("link", { name: "All" })).toHaveAttribute("href", "/items");
  });

  it("marks overdue due dates red, but not today or future", () => {
    render(<ItemsView items={ITEMS} today={TODAY} onDone={ok} onDrop={ok} />);
    const chips = screen.getAllByTestId("target-chip");
    // Readable dates (HIG), and "Overdue" in text so it isn't conveyed by color alone.
    const byText = (t: string) => chips.find((c) => c.textContent?.includes(dueLabel(t)))!;
    expect(byText("2026-11-10")).toHaveClass("text-danger");
    expect(byText("2026-11-10")).toHaveTextContent("Overdue");
    expect(byText(TODAY)).not.toHaveClass("text-danger");
    expect(byText("2026-11-20")).not.toHaveClass("text-danger");
  });

  it("shows the move badge only when the item has moved", () => {
    render(<ItemsView items={ITEMS} today={TODAY} onDone={ok} onDrop={ok} />);
    expect(screen.getByText("· ↻2")).toBeInTheDocument();
    expect(screen.getAllByText(/↻/)).toHaveLength(1);
  });

  it("marks done optimistically and calls the action", async () => {
    let finish!: () => void;
    const onDone = vi.fn(() => new Promise<{ ok: true }>((r) => (finish = () => r({ ok: true }))));
    render(<ItemsView items={ITEMS} today={TODAY} onDone={onDone} onDrop={ok} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Mark done: Board deck" }));
    expect(onDone).toHaveBeenCalledWith("a");
    // Gone before the server action resolves.
    await waitFor(() => expect(screen.queryByText("Board deck")).not.toBeInTheDocument());
    finish();
  });

  it("drops an item and shows an error when the action fails", async () => {
    const onDrop = vi.fn().mockResolvedValue({ ok: false, message: "Nope" });
    render(<ItemsView items={ITEMS} today={TODAY} onDone={ok} onDrop={onDrop} />);
    await userEvent.click(screen.getByRole("button", { name: "Drop: Buy shoes" }));
    expect(onDrop).toHaveBeenCalledWith("c");
    expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
  });

  it("adds a task from All Tasks and shows it in the list", async () => {
    const user = userEvent.setup();
    const onAddTask = vi.fn(async (input: unknown) => ({
      ok: true as const,
      item: item({ id: "new", title: (input as { title: string }).title, org: "theorem" }),
    }));
    render(<ItemsView items={ITEMS} today={TODAY} onAddTask={onAddTask} />);
    await user.type(screen.getByPlaceholderText("Add a task"), "Send invoice");
    await user.click(screen.getByRole("button", { name: "Add task" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Details: Send invoice" })).toBeInTheDocument());
    expect(onAddTask).toHaveBeenCalledWith(expect.objectContaining({ title: "Send invoice", where: "backlog" }));
  });

  it("shows the error when adding fails", async () => {
    const user = userEvent.setup();
    const onAddTask = vi.fn(async () => ({ ok: false as const, message: "Nope" }));
    render(<ItemsView items={ITEMS} today={TODAY} onAddTask={onAddTask} />);
    await user.type(screen.getByPlaceholderText("Add a task"), "X");
    await user.click(screen.getByRole("button", { name: "Add task" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
  });

  it("colours each row by status, the same as Weekly Focus", () => {
    render(<ItemsView items={[item({ id: "s", title: "Stuck one", stage: "blocked" }), item({ id: "d", title: "Handed off", stage: "delegated" })]} today={TODAY} />);
    const row = (title: string) => screen.getByRole("button", { name: `Details: ${title}` }).closest("li")!;
    expect(row("Stuck one")).toHaveAttribute("data-tone", "blocked");
    expect(row("Stuck one").className).toContain("bg-tone-red");
    expect(row("Handed off").className).toContain("bg-tone-lightblue");
  });
});
