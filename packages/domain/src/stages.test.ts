import { describe, expect, it } from "vitest";
import { boardColumnOf, priorityOrder, STAGE_LABEL } from "./stages";
import { setStage } from "./items";
import type { Item } from "./types";

const ctx = { now: "2026-11-12T15:00:00.000Z", newId: (() => { let n = 0; return () => `e${++n}`; })() };

function item(extra: Partial<Item> = {}): Item {
  return {
    id: "i1", title: "t", sub: "", notes: "", org: "truda", priority: "C", due_date: null, status: "open",
    move_count: 0, created_at: ctx.now, updated_at: ctx.now, completed_at: null, week_id: null, code: null,
    lane: null, carried_from: null, carried_weeks: 0, key_result_id: null, rank: null, category: null,
    stage: "todo", delegated_to: null, ...extra,
  };
}

describe("boardColumnOf", () => {
  it("done wins, dropped is off the board, otherwise the stage", () => {
    expect(boardColumnOf(item({ status: "done", stage: "in_progress" }))).toBe("done");
    expect(boardColumnOf(item({ status: "dropped" }))).toBeNull();
    expect(boardColumnOf(item({ stage: "delegated" }))).toBe("delegated");
    expect(STAGE_LABEL.in_progress).toBe("In Progress");
  });
});

describe("priorityOrder", () => {
  it("sorts A1..A4, then B1..B14, then C by rank", () => {
    const rows = [
      { id: "c2", code: null, rank: 2 },
      { id: "b10", code: "B10", rank: 5 },
      { id: "a3", code: "A3", rank: 1 },
      { id: "c1", code: null, rank: 1 },
      { id: "b2", code: "B2", rank: 2 },
      { id: "a1", code: "A1", rank: 1 },
      { id: "cx", code: null, rank: null },
    ] as const;
    expect(priorityOrder(rows).map((r) => r.id)).toEqual(["a1", "a3", "b2", "b10", "c1", "c2", "cx"]);
  });
});

describe("setStage", () => {
  it("no stage needs anything extra: Scheduled without a date, Delegated without a name", () => {
    expect(setStage(item(), { stage: "scheduled" }, ctx)).toMatchObject({ ok: true, value: { item: { stage: "scheduled", due_date: null } } });
    expect(setStage(item(), { stage: "delegated", delegated_to: "" }, ctx)).toMatchObject({ ok: true, value: { item: { stage: "delegated", delegated_to: null } } });
  });

  it("sets the date in the same move and counts a later date as a move", () => {
    const r = setStage(item({ due_date: "2026-11-10" }), { stage: "scheduled", due_date: "2026-11-14" }, ctx);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.item).toMatchObject({ stage: "scheduled", due_date: "2026-11-14", move_count: 1 });
    expect(r.value.events.map((e) => e.kind)).toEqual(["due_moved", "stage_changed"]);
  });

  it("reopens a done item and keeps the delegate after leaving Delegated", () => {
    const r = setStage(item({ status: "done", completed_at: ctx.now, delegated_to: "Sam", stage: "delegated" }), { stage: "todo" }, ctx);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.item).toMatchObject({ status: "open", completed_at: null, stage: "todo", delegated_to: "Sam" });
  });

  it("same stage and nothing else: no change, no events", () => {
    const before = item({ stage: "in_progress" });
    const r = setStage(before, { stage: "in_progress" }, ctx);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.item).toBe(before);
    expect(r.value.events).toEqual([]);
  });
});
