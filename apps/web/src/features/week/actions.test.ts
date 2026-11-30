import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getStore } from "@/store";
import {
  addItemAction,
  assignSlotAction,
  clearSlotAction,
  moveItemAction,
  renameFocusAreaAction,
  setDoneAction,
} from "./actions";
import { dueLabel, rangeLabel, shortDay } from "./format";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// Today is Wed 2026-11-25 (Chicago): this week is 2026-11-22, last week 2026-11-15 has ended.
const THIS = "2026-11-22";
const PAST = "2026-11-15";

describe("week server actions", () => {
  const saved = { s: process.env.PLANNER_STORE, f: process.env.PLANNER_DATA_FILE };
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-25T18:00:00Z"));
    process.env.PLANNER_STORE = "file";
    process.env.PLANNER_DATA_FILE = join(mkdtempSync(join(tmpdir(), "week-actions-")), "planner.json");
    await getStore().startWeek(PAST);
    await getStore().startWeek(THIS);
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const [k, v] of [["PLANNER_STORE", saved.s], ["PLANNER_DATA_FILE", saved.f]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("adds a C item to the open week and returns every row of the week", async () => {
    const out = await addItemAction({ sunday: THIS, title: " Call bank ", org: "arena", due_date: "2026-11-27" });
    if (!out.ok) throw new Error(out.message);
    expect(out.items).toHaveLength(1);
    expect(out.items![0]).toMatchObject({ title: "Call bank", org: "arena", due_date: "2026-11-27", code: null, priority: "C", week_id: out.week.id });
    expect(out.assignments).toEqual([]);
  });

  it("adds an item straight into a slot", async () => {
    const out = await addItemAction({ sunday: THIS, title: "Ship v1", org: "truda", slot: "A1" });
    if (!out.ok) throw new Error(out.message);
    expect(out.assignments).toEqual([expect.objectContaining({ slot: "A1" })]);
    expect(out.items![0]).toMatchObject({ code: "A1", priority: "A" });
  });

  it("adds to the next free position of a lane: A by org, connections, and the focus grid row-major", async () => {
    const lane = (title: string, org: string, l: "a" | "b_conn" | "b_focus") =>
      addItemAction({ sunday: THIS, title, org, lane: l });
    await lane("biz1", "truda", "a");
    await lane("biz2", "theorem", "a");
    await lane("me1", "personal", "a");
    for (const n of [1, 2, 3, 4]) await lane(`grid${n}`, "truda", "b_focus");
    const out = await lane("Sam", "arena", "b_conn");
    if (!out.ok) throw new Error(out.message);
    const labels = Object.fromEntries(out.items!.filter((i) => i.code).map((i) => [i.title, i.code]));
    expect(labels).toEqual({
      biz1: "A1", biz2: "A2", me1: "A3", grid1: "B6", grid2: "B7", grid3: "B8", grid4: "B9", Sam: "B1",
    });
    // A third business item: the business lane is full, so it takes the last spot and biz2 drops to the top of C.
    const third = await lane("biz3", "truda", "a");
    if (!third.ok) throw new Error(third.message);
    const after = Object.fromEntries(third.items!.map((i) => [i.title, i.code]));
    expect([after.biz1, after.biz3, after.biz2]).toEqual(["A1", "A2", null]);
  });

  it("adds an item with a subcategory, and refuses an unknown or retired one", async () => {
    const out = await addItemAction({ sunday: THIS, title: "pitch", org: "truda", category: "fundraising" });
    if (!out.ok) throw new Error(out.message);
    expect(out.items![0]!.category).toBe("fundraising");
    expect((await addItemAction({ sunday: THIS, title: "x", org: "truda", category: "nope" })).ok).toBe(false);
    await getStore().setCategoryRetired("finance", true);
    expect(await addItemAction({ sunday: THIS, title: "x", org: "truda", category: "finance" })).toEqual({
      ok: false,
      message: '"Finance" is retired, so it can\'t be chosen for more items.',
    });
    expect((await getStore().listItems()).map((i) => i.title)).toEqual(["pitch"]);
  });

  it("creates nothing when the slot refuses the item, and says why", async () => {
    const out = await addItemAction({ sunday: THIS, title: "Gym", org: "personal", slot: "A1" });
    expect(out).toEqual({ ok: false, message: "Professional Top Priorities only takes business items, and this one is personal." });
    expect(await getStore().listItems()).toEqual([]);
  });

  it("validates input at the boundary", async () => {
    expect((await addItemAction({ sunday: THIS, title: "  ", org: "truda" })).ok).toBe(false);
    expect((await addItemAction({ sunday: "2026-11-23", title: "x", org: "truda" })).ok).toBe(false);
    expect((await addItemAction({ sunday: THIS, title: "x", org: "nope" })).ok).toBe(false);
    expect((await addItemAction({ sunday: THIS, title: "x", org: "truda", due_date: "13/11" })).ok).toBe(false);
    expect((await addItemAction({ sunday: THIS, title: "x", org: "truda", slot: "A9" })).ok).toBe(false);
    expect(await getStore().listItems()).toEqual([]);
  });

  it("ticks and unticks an item, returning the refreshed rows", async () => {
    const added = await addItemAction({ sunday: THIS, title: "Do it", org: "truda", slot: "A1" });
    if (!added.ok) throw new Error(added.message);
    const id = added.items![0]!.id;
    const done = await setDoneAction({ sunday: THIS, id, done: true });
    if (!done.ok) throw new Error(done.message);
    expect(done.items![0]).toMatchObject({ status: "done", code: "A1" });
    expect(done.items![0]!.completed_at).not.toBeNull();
    const undone = await setDoneAction({ sunday: THIS, id, done: false });
    if (!undone.ok) throw new Error(undone.message);
    expect(undone.items![0]).toMatchObject({ status: "open", completed_at: null });
  });

  it("assigns, displaces and clears with the week's rows in the outcome", async () => {
    const a = await addItemAction({ sunday: THIS, title: "first", org: "truda", slot: "B6" });
    const b = await addItemAction({ sunday: THIS, title: "second", org: "truda" });
    if (!a.ok || !b.ok) throw new Error("setup");
    const second = b.items!.find((i) => i.title === "second")!;
    const moved = await assignSlotAction({ sunday: THIS, slot: "B6", id: second.id });
    if (!moved.ok) throw new Error(moved.message);
    expect(moved.displacedId).toBe(a.items![0]!.id);
    expect(moved.items!.find((i) => i.title === "first")).toMatchObject({ code: null, priority: "C" });
    const cleared = await clearSlotAction({ sunday: THIS, slot: "B6" });
    if (!cleared.ok) throw new Error(cleared.message);
    expect(cleared.items!.every((i) => i.code === null)).toBe(true);
  });

  it("moves a card: to a position, swapping in the same column, to C at an index, and to done", async () => {
    const a = await addItemAction({ sunday: THIS, title: "first", org: "truda", slot: "A1" });
    const b = await addItemAction({ sunday: THIS, title: "second", org: "theorem", slot: "A2" });
    if (!a.ok || !b.ok) throw new Error("setup");
    const first = a.items![0]!;
    const swapped = await moveItemAction({ sunday: THIS, id: first.id, to: "A2" });
    if (!swapped.ok) throw new Error(swapped.message);
    expect(swapped.items!.map((i) => [i.title, i.code])).toEqual([["first", "A2"], ["second", "A1"]]); // first inserted at A2, second moves up
    expect(swapped.displacedId).toBeNull();

    const toC = await moveItemAction({ sunday: THIS, id: first.id, to: "C", index: 0 });
    if (!toC.ok) throw new Error(toC.message);
    expect(toC.items!.find((i) => i.id === first.id)).toMatchObject({ code: null, priority: "C", rank: 1 });

    const done = await moveItemAction({ sunday: THIS, id: first.id, done: true });
    if (!done.ok) throw new Error(done.message);
    expect(done.items!.find((i) => i.id === first.id)).toMatchObject({ status: "done" });
  });

  it("a drop on a full Top Priorities lane pushes the last item to C; a rule break is refused with a message", async () => {
    await addItemAction({ sunday: THIS, title: "held 1", org: "truda", slot: "A1" });
    await addItemAction({ sunday: THIS, title: "held 2", org: "theorem", slot: "A2" });
    const c = await addItemAction({ sunday: THIS, title: "loose", org: "truda" });
    const p = await addItemAction({ sunday: THIS, title: "personal loose", org: "personal" });
    if (!c.ok || !p.ok) throw new Error("setup");
    const loose = p.items!.find((i) => i.title === "loose")!;
    const personal = p.items!.find((i) => i.title === "personal loose")!;
    const moved = await moveItemAction({ sunday: THIS, id: loose.id, to: "A1" });
    expect(moved.ok).toBe(true);
    expect((await getStore().getItem(loose.id))!.code).toBe("A1");
    expect((await getStore().listItems()).find((i) => i.title === "held 2")!.code).toBeNull();
    expect(await moveItemAction({ sunday: THIS, id: personal.id, to: "A2" })).toEqual({
      ok: false,
      message: "Professional Top Priorities only takes business items, and this one is personal.",
    });
    expect((await getStore().getItem(personal.id))!.code).toBeNull();
  });

  it("validates the move input", async () => {
    expect((await moveItemAction({ sunday: THIS, id: "x", to: "Z9" })).ok).toBe(false);
    expect((await moveItemAction({ sunday: THIS, id: "x", to: "C", index: -1 })).ok).toBe(false);
    expect((await moveItemAction({ sunday: THIS, id: "x", to: "C", index: 1.5 })).ok).toBe(false);
    expect((await moveItemAction({ sunday: "2026-11-23", id: "x", done: true })).ok).toBe(false);
  });

  it("renames a focus area", async () => {
    const out = await renameFocusAreaAction({ sunday: THIS, position: 2, name: "Hiring" });
    if (!out.ok) throw new Error(out.message);
    expect(out.week.focus_areas).toEqual([{ position: 2, name: "Hiring" }]);
  });

  describe("a week that has ended", () => {
    async function seedPast() {
      const store = getStore();
      const made = await store.createItem({ title: "Old A", org: "truda", sunday: PAST });
      if (!made.ok) throw new Error("setup");
      await store.assignSlot(PAST, "A1", made.value.id);
      return made.value.id;
    }

    it("refuses every change until it is unlocked, and changes nothing", async () => {
      const id = await seedPast();
      const guard = "This week has ended. Choose “Edit this week” before changing it.";
      expect(await setDoneAction({ sunday: PAST, id, done: true })).toEqual({ ok: false, message: guard });
      expect(await moveItemAction({ sunday: PAST, id, to: "A2" })).toEqual({ ok: false, message: guard });
      expect(await moveItemAction({ sunday: PAST, id, done: true })).toEqual({ ok: false, message: guard });
      expect(await addItemAction({ sunday: PAST, title: "late", org: "truda" })).toEqual({ ok: false, message: guard });
      expect(await clearSlotAction({ sunday: PAST, slot: "A1" })).toEqual({ ok: false, message: guard });
      expect(await assignSlotAction({ sunday: PAST, slot: "A2", id })).toEqual({ ok: false, message: guard });
      expect(await renameFocusAreaAction({ sunday: PAST, position: 1, name: "x" })).toEqual({ ok: false, message: guard });
      const row = (await getStore().getItem(id))!;
      expect(row).toMatchObject({ status: "open", code: "A1" });
      expect((await getStore().listItems()).map((i) => i.title)).toEqual(["Old A"]);
    });

    it("allows changes with unlocked: true", async () => {
      const id = await seedPast();
      const moved = await moveItemAction({ sunday: PAST, id, to: "A2", unlocked: true });
      expect(moved.ok && moved.items![0]!.code).toBe("A1"); // the business lane has one item: its first position
      const out = await setDoneAction({ sunday: PAST, id, done: true, unlocked: true });
      if (!out.ok) throw new Error(out.message);
      expect(out.items![0]).toMatchObject({ status: "done" });
      const added = await addItemAction({ sunday: PAST, title: "fix", org: "truda", unlocked: true });
      expect(added.ok).toBe(true);
    });

    it("the open week needs no unlock", async () => {
      expect((await addItemAction({ sunday: THIS, title: "fine", org: "truda" })).ok).toBe(true);
    });

    it("an unknown week is refused", async () => {
      expect(await addItemAction({ sunday: "2026-10-04", title: "x", org: "truda" })).toEqual({ ok: false, message: "That week does not exist." });
    });
  });
});

describe("week labels", () => {
  it("formats day, due day and the week range", () => {
    expect(shortDay("2026-11-08")).toBe("Nov 8");
    expect(dueLabel("2026-11-12")).toBe("Thu Nov 12");
    expect(dueLabel("2026-11-08")).toBe("Sun Nov 8");
    expect(rangeLabel("2026-11-08")).toBe("Nov 8–14");
    expect(rangeLabel("2026-11-29")).toBe("Nov 29 – Dec 5");
    expect(rangeLabel("2026-12-27")).toBe("Dec 27 – Jan 2");
  });
});
