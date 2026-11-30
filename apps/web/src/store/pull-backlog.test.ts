import { describe, expect, it } from "vitest";
import { createMemoryStore } from "@planner/domain/store/memory-store";
import { pullBacklogIntoWeek } from "./pull-backlog";

describe("pullBacklogIntoWeek", () => {
  it("puts every open item with no week into this week's Everything Else, once", async () => {
    const store = createMemoryStore();
    await store.startWeek("2026-11-29");
    await store.createItem({ title: "undated", org: "truda" });
    await store.createItem({ title: "far future", org: "theorem", due_date: "2027-03-01" });
    const done = await store.createItem({ title: "already done", org: "truda" });
    if (!done.ok) throw new Error("setup");
    await store.updateItem(done.value.id, { status: "done" });
    expect(await pullBacklogIntoWeek(store, "2026-11-29")).toBe(2);
    const week = (await store.getWeek("2026-11-29"))!.week;
    const rows = await store.listItems({ week_id: week.id });
    expect(rows.map((r) => [r.title, r.code, r.priority]).sort()).toEqual([
      ["far future", null, "C"],
      ["undated", null, "C"],
    ]);
    expect((await store.listItems()).find((i) => i.title === "already done")!.week_id).toBeNull();
    expect(await pullBacklogIntoWeek(store, "2026-11-29")).toBe(0);
  });

  it("carry-over brings open Everything Else items into the next week too", async () => {
    const store = createMemoryStore();
    await store.startWeek("2026-11-22");
    const c = await store.createItem({ title: "still open C", org: "truda", sunday: "2026-11-22" });
    const finished = await store.createItem({ title: "finished C", org: "truda", sunday: "2026-11-22" });
    if (!c.ok || !finished.ok) throw new Error("setup");
    await store.updateItem(finished.value.id, { status: "done" });
    await store.startWeek("2026-11-29");
    const week = (await store.getWeek("2026-11-29"))!.week;
    const rows = await store.listItems({ week_id: week.id });
    expect(rows.map((r) => r.title)).toEqual(["still open C"]);
    expect(rows[0]).toMatchObject({ code: null, priority: "C", carried_from: c.value.id, carried_weeks: 1 });
  });
});
