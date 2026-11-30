import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { Item } from "@planner/domain/types";
import { createMemoryStore, type MemoryStore } from "@planner/domain/store/memory-store";
import type { ItemPatch } from "@planner/domain/store/planner-store";
import { describeEvent, eventsByItem, shortDate } from "./history";
import { ItemDetail } from "./item-detail";
import { ItemsView } from "./items-view";

vi.mock("./actions", () => ({ markDoneAction: vi.fn(), dropItemAction: vi.fn(), updateItemAction: vi.fn(), addTaskAction: vi.fn(), deleteItemAction: vi.fn() }));

async function setup(target: string | null = "2026-11-12") {
  const store: MemoryStore = createMemoryStore();
  const created = await store.createItem({ title: "Board deck", org: "truda", notes: "v1", due_date: target });
  if (!created.ok) throw new Error("create failed");
  const id = created.value.id;
  const onSave = vi.fn(async (itemId: string, patch: Record<string, unknown>) => {
    const r = await store.updateItem(itemId, patch as ItemPatch);
    if (!r.ok) return { ok: false as const, message: "message" in r.error ? r.error.message : "failed" };
    return { ok: true as const, item: r.value, events: await store.listItemEvents(itemId) };
  });
  const item = (await store.getItem(id)) as Item;
  const events = await store.listItemEvents(id);
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<ItemDetail item={item} events={events} onClose={onClose} onSave={onSave} />);
  return { store, id, onSave, user, onClose };
}

describe("ItemDetail", () => {
  it("deletes for good after a confirm step, then closes and tells the list", async () => {
    const store: MemoryStore = createMemoryStore();
    const created = await store.createItem({ title: "Old idea", org: "truda" });
    if (!created.ok) throw new Error("create failed");
    const onDelete = vi.fn(async (id: string) => {
      const r = await store.deleteItem(id);
      return r.ok ? { ok: true as const } : { ok: false as const, message: "failed" };
    });
    const onDeleted = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<ItemDetail item={created.value} events={[]} onClose={onClose} onDelete={onDelete} onDeleted={onDeleted} />);
    await user.click(screen.getByRole("button", { name: "Delete task" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Confirm delete" })).toHaveTextContent("can't be undone");
    await user.click(screen.getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("group", { name: "Confirm delete" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete task" }));
    await user.click(screen.getByRole("button", { name: "Delete for good" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onDeleted).toHaveBeenCalledWith(created.value.id);
    expect(await store.getItem(created.value.id)).toBeNull();
  });

  it("edits the title", async () => {
    const { user, onSave, id, store, onClose } = await setup();
    const field = screen.getByLabelText("Title");
    await user.clear(field);
    await user.type(field, "Board deck v2");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled()); // Save keeps the change and closes the sheet
    expect(onSave).toHaveBeenCalledWith(id, { title: "Board deck v2" });
    expect((await store.getItem(id))?.title).toBe("Board deck v2");
  });

  it("edits the notes", async () => {
    const { user, onSave, id } = await setup();
    await user.type(screen.getByLabelText("Notes"), " more");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(id, { notes: "v1 more" }));
  });

  it("edits the category", async () => {
    const { user, onSave, id } = await setup();
    await user.selectOptions(screen.getByLabelText("Category"), "arena");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(id, { org: "arena" }));
  });

  it("has one Status field: the board statuses plus Done and Dropped", async () => {
    await setup();
    expect(screen.queryByLabelText("Board status")).not.toBeInTheDocument();
    const options = within(screen.getByLabelText("Status")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["To do", "Scheduled", "Delegated", "In Progress", "Behind", "Blocked", "Done", "Dropped"]);
  });

  it("Save with nothing changed just closes", async () => {
    const { user, onSave, onClose } = await setup();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onClose).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("edits the status", async () => {
    const { user, onSave, id, store } = await setup();
    await user.selectOptions(screen.getByLabelText("Status"), "done");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(id, { status: "done" }));
    expect((await store.getItem(id))?.status).toBe("done");
    expect(await screen.findByText("Status open → done")).toBeInTheDocument();
  });

  it("edits the due date and shows the push in history", async () => {
    const { user, onSave, id, store } = await setup("2026-11-12");
    const field = screen.getByLabelText("Due date");
    await user.clear(field);
    await user.type(field, "2026-11-14");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(id, { due_date: "2026-11-14" }));
    const history = within(screen.getByRole("region", { name: "History" }));
    expect(await history.findByText("pushed from Nov 12 → Nov 14")).toBeInTheDocument();
    expect(history.getByText("Created")).toBeInTheDocument();
    expect((await store.getItem(id))?.move_count).toBe(1);
  });

  it("shows an existing move in history on open", async () => {
    const store = createMemoryStore();
    const created = await store.createItem({ title: "X", org: "truda", due_date: "2026-11-12" });
    if (!created.ok) throw new Error("create failed");
    await store.updateItem(created.value.id, { due_date: "2026-11-14" });
    const events = await store.listItemEvents(created.value.id);
    render(<ItemDetail item={created.value} events={events} onClose={() => {}} />);
    expect(screen.getByText("pushed from Nov 12 → Nov 14")).toBeInTheDocument();
  });

  it("shows save errors and does not call save when nothing changed", async () => {
    const { user, onSave } = await setup();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("Title"));
    onSave.mockResolvedValueOnce({ ok: false, message: "Title can't be empty" });
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Title can't be empty");
  });
});

describe("ItemsView details", () => {
  it("opens the panel from a row with its history", async () => {
    const item: Item = {
      id: "i1",
      title: "Ship it",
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
      org: "theorem",
      priority: "C",
      due_date: "2026-11-14",
      status: "open",
      move_count: 1,
      created_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-11-01T00:00:00.000Z",
      completed_at: null,
    };
    const events = eventsByItem([
      { id: "e1", item_id: "i1", kind: "due_moved", from: "2026-11-12", to: "2026-11-14", at: "2026-11-12T09:00:00.000Z" },
    ]);
    const user = userEvent.setup();
    render(<ItemsView items={[item]} today="2026-11-12" events={events} />);
    await user.click(screen.getByRole("button", { name: "Details: Ship it" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByLabelText("Title")).toHaveValue("Ship it");
    expect(screen.getByText("pushed from Nov 12 → Nov 14")).toBeInTheDocument();
  });
});

describe("history wording", () => {
  const e = (kind: Parameters<typeof describeEvent>[0]["kind"], from: string | null, to: string | null) => ({
    id: "x",
    item_id: "i",
    kind,
    from,
    to,
    at: "2026-11-12T00:00:00.000Z",
  });
  it("describes each kind", () => {
    expect(shortDate("2026-11-05")).toBe("Nov 5");
    expect(describeEvent(e("due_changed", null, "2026-11-14"))).toBe("Due date set to Nov 14");
    expect(describeEvent(e("due_changed", "2026-11-14", null))).toBe("Due date cleared");
    expect(describeEvent(e("due_changed", "2026-11-14", "2026-11-13"))).toBe("Due date changed Nov 14 → Nov 13");
    expect(describeEvent(e("priority_changed", "C", "A"))).toBe("Priority C → A");
    expect(describeEvent(e("slot_changed", null, "A1"))).toBe("Slot none → A1");
  });
});

describe("ItemDetail key result link (P5) and board status (P4c)", () => {
  it("links an item to a key result and shows the KR tag", async () => {
    const { ItemDetail } = await import("./item-detail");
    const { createMemoryStore } = await import("@planner/domain/store/memory-store");
    const s = createMemoryStore();
    const o = await s.createObjective({ level: "quarterly", period: "2026-Q4", title: "Pilots" });
    if (!o.ok) throw new Error();
    const k = await s.createKeyResult({ objective_id: o.value.id, label: "Signed", target: 2 });
    const it = await s.createItem({ title: "Pitch EPE", org: "truda" });
    if (!k.ok || !it.ok) throw new Error();
    const onSave = async (id: string, patch: Record<string, unknown>) => {
      const r = await s.updateItem(id, patch);
      return r.ok ? { ok: true as const, item: r.value, events: [] } : { ok: false as const, message: "no" };
    };
    const { render, screen, fireEvent, waitFor } = await import("@testing-library/react");
    render(
      <ItemDetail item={it.value} events={[]} onClose={() => {}} onSave={onSave} keyResults={[{ id: k.value.id, label: "Pilots › Signed" }]} />,
    );
    fireEvent.change(screen.getByLabelText("Key result"), { target: { value: k.value.id } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "delegated" } });
    fireEvent.change(screen.getByLabelText("Delegated to"), { target: { value: "Sam" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByTestId("kr-tag")).toHaveTextContent("KR · Pilots › Signed"));
    expect(await s.getItem(it.value.id)).toMatchObject({ key_result_id: k.value.id, stage: "delegated", delegated_to: "Sam" });
  });
});
