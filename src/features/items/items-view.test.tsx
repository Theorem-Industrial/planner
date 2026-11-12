import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { Item } from "@/domain/types";
import { groupItems } from "./group";
import { ItemsView } from "./items-view";

vi.mock("./actions", () => ({ markDoneAction: vi.fn(), dropItemAction: vi.fn() }));

const TODAY = "2026-11-12";

function item(over: Partial<Item> & Pick<Item, "id" | "title">): Item {
  return {
    notes: "",
    org: "truda",
    priority: "C",
    target_date: null,
    status: "open",
    move_count: 0,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    completed_at: null,
    ...over,
  };
}

const ITEMS: Item[] = [
  item({ id: "a", title: "Board deck", priority: "A", org: "theorem", target_date: "2026-11-10", move_count: 2 }),
  item({ id: "b", title: "Hire designer", priority: "B", org: "truda", target_date: "2026-11-20" }),
  item({ id: "c", title: "Buy shoes", priority: "C", org: "personal", target_date: TODAY }),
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
    const nav = screen.getByRole("navigation", { name: "Org filter" });
    expect(within(nav).getByRole("link", { name: "Truda" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Theorem" })).toHaveAttribute("href", "/items/theorem");
    expect(within(nav).getByRole("link", { name: "All" })).toHaveAttribute("href", "/items");
  });

  it("marks overdue target dates red, but not today or future", () => {
    render(<ItemsView items={ITEMS} today={TODAY} onDone={ok} onDrop={ok} />);
    const chips = screen.getAllByTestId("target-chip");
    const byText = (t: string) => chips.find((c) => c.textContent === t)!;
    expect(byText("2026-11-10")).toHaveClass("text-danger");
    expect(byText(TODAY)).not.toHaveClass("text-danger");
    expect(byText("2026-11-20")).not.toHaveClass("text-danger");
  });

  it("shows the move badge only when the item has moved", () => {
    render(<ItemsView items={ITEMS} today={TODAY} onDone={ok} onDrop={ok} />);
    expect(screen.getByText("↻2")).toBeInTheDocument();
    expect(screen.getAllByText(/^↻/)).toHaveLength(1);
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
});
