import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { addCategory, DEFAULT_CATEGORIES, renameCategory, setCategoryRetired, type CategoryDef } from "@planner/domain/categories";
import type { CategoryOutcome } from "./actions";
import { CategorySettings } from "./category-settings";

vi.mock("./actions", () => ({ addCategoryAction: vi.fn(), renameCategoryAction: vi.fn(), retireCategoryAction: vi.fn() }));

/** Handlers that behave like the server actions, over a plain list. */
function harness() {
  let list: CategoryDef[] = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  const done = (r: ReturnType<typeof addCategory>): CategoryOutcome => {
    if (!r.ok) return { ok: false, message: "message" in r.error ? r.error.message : "Unknown subcategory." };
    list = r.value;
    return { ok: true, categories: r.value };
  };
  return {
    initial: () => list.map((c) => ({ ...c })),
    onAdd: vi.fn(async (label: string) => done(addCategory(list, label))),
    onRename: vi.fn(async (id: string, label: string) => done(renameCategory(list, id, label))),
    onRetire: vi.fn(async (id: string, retired: boolean) => done(setCategoryRetired(list, id, retired))),
  };
}

describe("CategorySettings", () => {
  it("lists the seeded subcategories with how many items use each", () => {
    const h = harness();
    render(<CategorySettings categories={h.initial()} usage={{ sales: 3, self: 1 }} onAdd={h.onAdd} onRename={h.onRename} onRetire={h.onRetire} />);
    const list = screen.getByRole("list", { name: "Subcategories" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(7);
    expect(within(list).getByLabelText("Name of Sales")).toHaveValue("Sales");
    expect(within(list).getByText("3 items")).toBeInTheDocument();
    expect(within(list).getByText("1 item")).toBeInTheDocument();
  });

  it("adds a subcategory", async () => {
    const user = userEvent.setup();
    const h = harness();
    render(<CategorySettings categories={h.initial()} onAdd={h.onAdd} onRename={h.onRename} onRetire={h.onRetire} />);
    await user.type(screen.getByLabelText("New subcategory"), "Partnerships");
    await user.click(within(screen.getByRole("form", { name: "Add subcategory" })).getByRole("button", { name: "Add" }));
    expect(await screen.findByLabelText("Name of Partnerships")).toHaveValue("Partnerships");
    expect(screen.getByRole("status")).toHaveTextContent('Added "Partnerships".');
    expect(screen.getByLabelText("New subcategory")).toHaveValue("");
  });

  it("shows the reason when a name is refused, and keeps the input", async () => {
    const user = userEvent.setup();
    const h = harness();
    render(<CategorySettings categories={h.initial()} onAdd={h.onAdd} onRename={h.onRename} onRetire={h.onRetire} />);
    await user.type(screen.getByLabelText("New subcategory"), "sales");
    await user.click(within(screen.getByRole("form", { name: "Add subcategory" })).getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("alert")).toHaveTextContent('"Sales" already exists.');
    expect(screen.getByLabelText("New subcategory")).toHaveValue("sales");
  });

  it("renames a subcategory", async () => {
    const user = userEvent.setup();
    const h = harness();
    render(<CategorySettings categories={h.initial()} onAdd={h.onAdd} onRename={h.onRename} onRetire={h.onRetire} />);
    const input = screen.getByLabelText("Name of Self");
    await user.clear(input);
    await user.type(input, "Personal growth");
    await user.click(screen.getByRole("button", { name: "Save name of Self" }));
    await waitFor(() => expect(h.onRename).toHaveBeenCalledWith("self", "Personal growth"));
    expect(await screen.findByLabelText("Name of Personal growth")).toBeInTheDocument();
  });

  it("puts the old name back when a rename is refused", async () => {
    const user = userEvent.setup();
    const h = harness();
    render(<CategorySettings categories={h.initial()} onAdd={h.onAdd} onRename={h.onRename} onRetire={h.onRetire} />);
    const input = screen.getByLabelText("Name of Self");
    await user.clear(input);
    await user.type(input, "Finance");
    await user.click(screen.getByRole("button", { name: "Save name of Self" }));
    expect(await screen.findByRole("alert")).toHaveTextContent('"Finance" already exists.');
    expect(screen.getByLabelText("Name of Self")).toHaveValue("Self");
  });

  it("retires and restores, marking retired ones", async () => {
    const user = userEvent.setup();
    const h = harness();
    render(<CategorySettings categories={h.initial()} onAdd={h.onAdd} onRename={h.onRename} onRetire={h.onRetire} />);
    await user.click(screen.getByRole("button", { name: "Retire Finance" }));
    const row = (await screen.findByLabelText("Name of Finance")).closest("li")!;
    expect(within(row).getByText("retired")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent('Retired "Finance".');
    await user.click(screen.getByRole("button", { name: "Restore Finance" }));
    await waitFor(() => expect(screen.queryByText("retired")).not.toBeInTheDocument());
    expect(h.onRetire).toHaveBeenNthCalledWith(1, "finance", true);
    expect(h.onRetire).toHaveBeenNthCalledWith(2, "finance", false);
  });

  it("says so when saving fails", async () => {
    const user = userEvent.setup();
    const h = harness();
    h.onAdd.mockRejectedValueOnce(new Error("network"));
    render(<CategorySettings categories={h.initial()} onAdd={h.onAdd} onRename={h.onRename} onRetire={h.onRetire} />);
    await user.type(screen.getByLabelText("New subcategory"), "X Team");
    await user.click(within(screen.getByRole("form", { name: "Add subcategory" })).getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save that change.");
  });
});
