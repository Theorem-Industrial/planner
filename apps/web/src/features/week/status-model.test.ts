import { describe, expect, it } from "vitest";
import type { Item } from "@planner/domain/types";
import { columnCards, parseStatusId, planStatusDrop, statusCardId, statusColumnId, statusDropOrder } from "./status-model";

const now = "2026-11-12T15:00:00.000Z";
function row(id: string, extra: Partial<Item> = {}): Item {
  return {
    id, title: id, sub: "", notes: "", org: "truda", priority: "C", due_date: null, status: "open", move_count: 0,
    created_at: now, updated_at: now, completed_at: null, week_id: "w", code: null, lane: null, carried_from: null,
    carried_weeks: 0, key_result_id: null, rank: null, category: null, stage: "todo", delegated_to: null, ...extra,
  };
}
const a = (id: string, code: "A1" | "A2" | "A3" | "A4", extra: Partial<Item> = {}) =>
  row(id, { code, lane: code < "A3" ? "a_pro" : "a_personal", rank: code === "A1" || code === "A3" ? 1 : 2, priority: "A", ...extra });
const b = (id: string, code: "B8" | "B9", extra: Partial<Item> = {}) =>
  row(id, { code, lane: code === "B8" ? "b_focus3" : "b_focus1", rank: code === "B8" ? 1 : 2, priority: "B", ...extra });

describe("status board model", () => {
  it("parses drop ids", () => {
    expect(parseStatusId(statusColumnId("in_progress"))).toEqual({ kind: "column", column: "in_progress" });
    expect(parseStatusId(statusCardId("x"))).toEqual({ kind: "card", id: "x" });
    expect(parseStatusId("scol:nope")).toBeNull();
  });

  it("orders each column by priority and Done by completion", () => {
    const rows = [row("c"), b("b9", "B9"), a("a2", "A2"), row("d1", { status: "done", completed_at: "2026-11-10T00:00:00Z" }), row("d2", { status: "done", completed_at: "2026-11-11T00:00:00Z" })];
    expect(columnCards(rows, "todo").map((r) => r.id)).toEqual(["a2", "b9", "c"]);
    expect(columnCards(rows, "done").map((r) => r.id)).toEqual(["d2", "d1"]);
  });

  it("cross-column drops change the stage; Scheduled and Delegated ask first", () => {
    const rows = [row("x", { due_date: "2026-11-13" }), row("y", { status: "done" })];
    expect(planStatusDrop(rows, "x", { kind: "column", column: "in_progress" })).toEqual({ ok: true, move: { stage: "in_progress" } });
    expect(planStatusDrop(rows, "x", { kind: "column", column: "done" })).toEqual({ ok: true, move: { done: true } });
    expect(planStatusDrop(rows, "x", { kind: "column", column: "scheduled" })).toEqual({
      ok: true, move: { stage: "scheduled" }, prompt: { kind: "due_date", current: "2026-11-13" },
    });
    expect(planStatusDrop(rows, "x", { kind: "column", column: "delegated" })).toMatchObject({ prompt: { kind: "delegate" } });
    expect(planStatusDrop(rows, "y", { kind: "column", column: "todo" })).toEqual({ ok: true, move: { stage: "todo" } });
    expect(planStatusDrop(rows, "x", { kind: "column", column: "todo" })).toEqual({ ok: true, move: null });
  });

  it("dropping on a card in another column moves to that column", () => {
    const rows = [row("x"), row("y", { stage: "in_progress" })];
    expect(planStatusDrop(rows, "x", { kind: "card", id: "y" })).toEqual({ ok: true, move: { stage: "in_progress" } });
  });

  it("within a column, a card takes the other card's position (B9 above B8 becomes B8)", () => {
    const rows = [b("b8", "B8"), b("b9", "B9")];
    expect(planStatusDrop(rows, "b9", { kind: "card", id: "b8" })).toEqual({ ok: true, move: { to: "B8" } });
  });

  it("within a column, the A rules still hold", () => {
    const rows = [a("a1", "A1"), a("a2", "A2", { org: "theorem" }), a("a3", "A3", { org: "personal" }), row("c")];
    expect(planStatusDrop(rows, "c", { kind: "card", id: "a3" })).toMatchObject({ ok: false });
    // A full Top Priorities lane takes the card; its last item drops to C (domain rule).
    expect(planStatusDrop(rows, "c", { kind: "card", id: "a1" })).toEqual({ ok: true, move: { to: "A1" } });
  });

  it("within a column, C cards reorder by index", () => {
    const rows = [row("c1", { rank: 1 }), row("c2", { rank: 2 }), row("c3", { rank: 3 })];
    expect(planStatusDrop(rows, "c3", { kind: "card", id: "c1" })).toEqual({ ok: true, move: { to: "C", index: 0 } });
  });

  it("keyboard order walks each column zone then its cards", () => {
    const rows = [row("x"), row("y", { stage: "in_progress" })];
    expect(statusDropOrder(rows)).toEqual([
      "scol:todo", "scard:x", "scol:scheduled", "scol:delegated", "scol:in_progress", "scard:y", "scol:behind", "scol:blocked", "scol:done",
    ]);
  });
});
