import { describe, expect, it } from "vitest";
import type { DomainContext } from "./events";
import { applyPriorityChanges, createItem, currentRows, editItem, setStatus, setDueDate } from "./items";
import { itemEventSchema, itemSchema, type Item } from "./types";

const T0 = "2026-11-09T09:00:00.000Z";
const T1 = "2026-11-12T15:00:00.000Z";

function ctx(now = T1): DomainContext {
  let n = 0;
  return { now, newId: () => `id${++n}` };
}

function item(extra: Partial<Item> = {}): Item {
  return {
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
    org: "truda",
    priority: "C",
    due_date: "2026-11-13",
    status: "open",
    move_count: 0,
    created_at: T0,
    updated_at: T0,
    completed_at: null,
    ...extra,
  };
}

describe("createItem", () => {
  it("creates a valid open C item and a created event", () => {
    const { item: it1, events } = createItem({ title: "  Call bank ", org: "personal" }, ctx(T0));
    expect(itemSchema.parse(it1)).toEqual(it1);
    expect(it1).toMatchObject({
      title: "Call bank",
      priority: "C",
      status: "open",
      move_count: 0,
      due_date: null,
      created_at: T0,
      updated_at: T0,
    });
    expect(events).toHaveLength(1);
    expect(itemEventSchema.parse(events[0])).toMatchObject({
      item_id: it1.id,
      kind: "created",
      from: null,
      to: "C",
      at: T0,
    });
  });

  it("accepts a priority and due date", () => {
    const { item: it1 } = createItem(
      { title: "x", org: "arena", priority: "A", due_date: "2026-11-20" },
      ctx(),
    );
    expect(it1.priority).toBe("A");
    expect(it1.due_date).toBe("2026-11-20");
  });
});

describe("setDueDate (moves)", () => {
  it("pushing later increments move_count and emits due_moved", () => {
    const { item: next, events } = setDueDate(item(), "2026-11-16", ctx());
    expect(next.move_count).toBe(1);
    expect(next.due_date).toBe("2026-11-16");
    expect(next.updated_at).toBe(T1);
    expect(events).toEqual([
      { id: "id1", item_id: "i1", kind: "due_moved", from: "2026-11-13", to: "2026-11-16", at: T1 },
    ]);
  });

  it("counts every later push", () => {
    let it1 = item();
    it1 = setDueDate(it1, "2026-11-14", ctx()).item;
    it1 = setDueDate(it1, "2026-11-20", ctx()).item;
    expect(it1.move_count).toBe(2);
  });

  it("pulling earlier doesn't count and emits due_changed", () => {
    const { item: next, events } = setDueDate(item({ move_count: 3 }), "2026-11-10", ctx());
    expect(next.move_count).toBe(3);
    expect(events.map((e) => [e.kind, e.from, e.to])).toEqual([
      ["due_changed", "2026-11-13", "2026-11-10"],
    ]);
  });

  it("clearing doesn't count and emits due_changed", () => {
    const { item: next, events } = setDueDate(item(), null, ctx());
    expect(next.move_count).toBe(0);
    expect(next.due_date).toBeNull();
    expect(events.map((e) => [e.kind, e.from, e.to])).toEqual([["due_changed", "2026-11-13", null]]);
  });

  it("setting a first date doesn't count", () => {
    const { item: next, events } = setDueDate(item({ due_date: null }), "2026-12-01", ctx());
    expect(next.move_count).toBe(0);
    expect(events.map((e) => e.kind)).toEqual(["due_changed"]);
  });

  it("same date is a no-op with no event", () => {
    const before = item();
    const { item: next, events } = setDueDate(before, "2026-11-13", ctx());
    expect(next).toBe(before);
    expect(events).toEqual([]);
  });

  it("does not mutate the input", () => {
    const before = item();
    const copy = structuredClone(before);
    setDueDate(before, "2026-11-30", ctx());
    expect(before).toEqual(copy);
  });
});

describe("setStatus", () => {
  it("done sets completed_at and emits status_changed", () => {
    const { item: next, events } = setStatus(item(), "done", ctx());
    expect(next).toMatchObject({ status: "done", completed_at: T1, updated_at: T1 });
    expect(events.map((e) => [e.kind, e.from, e.to])).toEqual([["status_changed", "open", "done"]]);
  });

  it("reopening clears completed_at", () => {
    const { item: next } = setStatus(item({ status: "done", completed_at: T0 }), "open", ctx());
    expect(next.completed_at).toBeNull();
  });

  it("dropped has no completed_at", () => {
    expect(setStatus(item(), "dropped", ctx()).item.completed_at).toBeNull();
  });

  it("same status is a no-op", () => {
    expect(setStatus(item(), "open", ctx()).events).toEqual([]);
  });
});

describe("editItem", () => {
  it("edits title, notes and org without events", () => {
    const { item: next, events } = editItem(item(), { title: " New ", notes: "n", org: "arena" }, ctx());
    expect(next).toMatchObject({ title: "New", notes: "n", org: "arena", updated_at: T1 });
    expect(events).toEqual([]);
  });

  it("an edit that changes nothing keeps updated_at", () => {
    const before = item();
    expect(editItem(before, { title: "Ship it" }, ctx()).item).toBe(before);
  });
});

describe("applyPriorityChanges", () => {
  it("applies changes and emits priority_changed for each real change", () => {
    const items = [item({ id: "a", priority: "A" }), item({ id: "b", priority: "B" }), item({ id: "c" })];
    const { items: next, events } = applyPriorityChanges(
      items,
      [
        { item_id: "a", from: "A", to: "C" },
        { item_id: "b", from: "B", to: "B" },
      ],
      ctx(),
    );
    expect(next.map((i) => i.priority)).toEqual(["C", "B", "C"]);
    expect(next[1]).toBe(items[1]);
    expect(events.map((e) => [e.item_id, e.kind, e.from, e.to])).toEqual([
      ["a", "priority_changed", "A", "C"],
    ]);
  });
});

describe("currentRows", () => {
  const row = (id: string, carried_from: string | null = null): Item => item({ id, carried_from });
  it("hides an old row once a carried row replaces it, whatever week it is in", () => {
    const rows = [row("a"), row("b", "a"), row("c", "b"), row("solo")];
    expect(currentRows(rows).map((i) => i.id)).toEqual(["c", "solo"]);
  });
  it("keeps everything when nothing was carried, and does not mutate", () => {
    const rows = [row("a"), row("b")];
    const copy = structuredClone(rows);
    expect(currentRows(rows)).toEqual(rows);
    expect(rows).toEqual(copy);
  });
});
