import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runStoreContract } from "@planner/domain/store/contract";
import { createFileStore, StoreFileError } from "./file-store";
import { getStore } from "./index";

const root = mkdtempSync(join(tmpdir(), "planner-file-store-"));
let n = 0;
const freshFile = () => join(mkdtempSync(join(root, "t-")), "nested", `planner-${++n}.json`);

afterAll(() => rmSync(root, { recursive: true, force: true }));

runStoreContract("file", (clock) => createFileStore({ file: freshFile(), now: clock.now }));

describe("file store persistence", () => {
  it("reloads data after a write with a new store instance", async () => {
    const file = freshFile();
    const r = await createFileStore({ file }).createItem({ title: "Persist me", org: "truda" });
    if (!r.ok) throw new Error("create failed");
    const b = createFileStore({ file });
    expect((await b.listItems()).map((i) => i.title)).toEqual(["Persist me"]);
    const next = await b.createItem({ title: "Second", org: "arena" });
    if (!next.ok) throw new Error("create failed");
    expect(next.value.id).not.toBe(r.value.id);
  });

  it("writes a versioned file and leaves no temp files", async () => {
    const file = freshFile();
    await createFileStore({ file }).createItem({ title: "x", org: "theorem" });
    expect(JSON.parse(readFileSync(file, "utf8")).version).toBe(4);
    expect(readdirSync(dirname(file)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("does not create a file for reads on an empty store", async () => {
    const file = freshFile();
    expect(await createFileStore({ file }).listItems()).toEqual([]);
    expect(() => readFileSync(file)).toThrow();
  });

  it("keeps week-scoped items and carry-over rows across a reload", async () => {
    const file = freshFile();
    const s = createFileStore({ file });
    const item = await s.createItem({ title: "Plan", org: "truda" });
    if (!item.ok) throw new Error("setup");
    await s.startWeek("2026-11-08");
    await s.assignSlot("2026-11-08", "A1", item.value.id);
    await s.startWeek("2026-11-15");
    const reloaded = createFileStore({ file });
    const rows = await reloaded.listItems();
    expect(rows).toHaveLength(2);
    const carried = rows.find((r) => r.carried_from === item.value.id)!;
    expect(carried).toMatchObject({ code: "A1", carried_weeks: 1, status: "open" });
    expect((await reloaded.getItem(item.value.id))!.week_id).not.toBe(carried.week_id);
    expect((await reloaded.getWeek("2026-11-15"))!.assignments).toEqual([
      { start_date: "2026-11-15", slot: "A1", item_id: carried.id, carried: true },
    ]);
  });

  it("writes lane and rank, never the derived slot label", async () => {
    const file = freshFile();
    const s = createFileStore({ file });
    await s.startWeek("2026-11-08");
    const made = await s.createItem({ title: "Ranked", org: "truda", sunday: "2026-11-08" });
    if (!made.ok) throw new Error("setup");
    await s.moveItem("2026-11-08", made.value.id, { to: "B9" });
    const onDisk = JSON.parse(readFileSync(file, "utf8")) as { items: Array<Record<string, unknown>> };
    expect(onDisk.items[0]).toMatchObject({ lane: "b_focus1", rank: 1 });
    expect(onDisk.items[0]).not.toHaveProperty("code");
    // Reading it back derives the label from lane and rank.
    expect((await createFileStore({ file }).getItem(made.value.id))!.code).toBe("B6");
  });

  it("still reads a version 3 file: its slot label becomes lane and rank", async () => {
    const file = freshFile();
    mkdirSync(dirname(file), { recursive: true });
    const item = {
      id: "i1", title: "Old", sub: "", notes: "", org: "truda", priority: "B", due_date: null, status: "open",
      move_count: 0, created_at: "2026-11-01T09:00:00.000Z", updated_at: "2026-11-01T09:00:00.000Z", completed_at: null,
      week_id: "w1", code: "B9", carried_from: null, carried_weeks: 0, key_result_id: null, rank: null,
    };
    const week = { id: "w1", start_date: "2026-11-08", end_date: "2026-11-14", focus_areas: [] };
    writeFileSync(file, JSON.stringify({ version: 3, counter: 1, items: [item], weeks: [week], events: [] }));
    const store = createFileStore({ file });
    expect(await store.getItem("i1")).toMatchObject({ code: "B9", lane: "b_focus1", rank: 2, category: null });
    // The next write upgrades the file to version 4.
    await store.createItem({ title: "New", org: "truda" });
    expect(JSON.parse(readFileSync(file, "utf8")).version).toBe(4);
  });

  it("keeps the subcategory list across a reload", async () => {
    const file = freshFile();
    await createFileStore({ file }).addCategory("Partnerships");
    const list = await createFileStore({ file }).listCategories();
    expect(list.at(-1)).toEqual({ id: "partnerships", label: "Partnerships", retired: false });
    expect(list).toHaveLength(8);
  });

  it("serialises concurrent writes", async () => {
    const file = freshFile();
    const s = createFileStore({ file });
    await Promise.all([1, 2, 3, 4, 5].map((i) => s.createItem({ title: `i${i}`, org: "truda" })));
    expect(await createFileStore({ file }).listItems()).toHaveLength(5);
  });
});

describe("file store corrupt files", () => {
  const valid = { version: 4, counter: 0, weeks: [], events: [] };
  const cases: [string, string][] = [
    ["invalid JSON", "{not json"],
    ["an unsupported version", JSON.stringify({ version: 99 })],
    ["an old version-1 file (Monday weeks, stored assignments)", JSON.stringify({ ...valid, version: 1 })],
    ["data failing validation", JSON.stringify({ ...valid, items: [{ id: "x" }] })],
  ];
  for (const [name, content] of cases) {
    it(`throws a clear error and leaves the file untouched for ${name}`, async () => {
      const file = freshFile();
      const s = createFileStore({ file });
      await s.createItem({ title: "seed", org: "truda" });
      writeFileSync(file, content);
      await expect(s.listItems()).rejects.toThrow(StoreFileError);
      await expect(s.createItem({ title: "y", org: "truda" })).rejects.toThrow(/unusable/);
      expect(readFileSync(file, "utf8")).toBe(content);
    });
  }
});

describe("getStore", () => {
  it("picks the store from PLANNER_STORE and PLANNER_DATA_FILE", async () => {
    const file = freshFile();
    const prev = { s: process.env.PLANNER_STORE, f: process.env.PLANNER_DATA_FILE };
    try {
      process.env.PLANNER_DATA_FILE = file;
      delete process.env.PLANNER_STORE;
      await getStore().createItem({ title: "via getStore", org: "truda" });
      expect(readFileSync(file, "utf8")).toContain("via getStore");
      process.env.PLANNER_STORE = "memory";
      expect(await getStore().listItems()).toEqual([]);
      process.env.PLANNER_STORE = "nope";
      expect(() => getStore()).toThrow(/PLANNER_STORE/);
    } finally {
      for (const [k, v] of [
        ["PLANNER_STORE", prev.s],
        ["PLANNER_DATA_FILE", prev.f],
      ] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

describe("file store upgrades the old single focus lane", () => {
  it("reads lane b_focus rank r as focus area (r-1)%3+1, row (r-1)/3+1, with the same label", async () => {
    const file = freshFile();
    mkdirSync(dirname(file), { recursive: true });
    const week = { id: "w1", start_date: "2026-11-08", end_date: "2026-11-14", focus_areas: [], created_at: "2026-11-08T00:00:00Z", updated_at: "2026-11-08T00:00:00Z" };
    const base = { org: "truda", sub: "", notes: "", status: "open", priority: "B", due_date: null, move_count: 0, carried_from: null, carried_weeks: 0, completed_at: null, week_id: "w1", category: null, key_result_id: null, stage: "todo", delegated_to: null, created_at: "2026-11-08T00:00:00Z", updated_at: "2026-11-08T00:00:00Z" };
    writeFileSync(
      file,
      JSON.stringify({
        version: 4,
        counter: 3,
        weeks: [week],
        events: [],
        categories: null,
        items: [
          { ...base, id: "i1", title: "was B7", lane: "b_focus", rank: 2 },
          { ...base, id: "i2", title: "was B12", lane: "b_focus", rank: 7 },
        ],
      }),
    );
    const store = createFileStore({ file });
    expect(await store.getItem("i1")).toMatchObject({ code: "B7", lane: "b_focus2", rank: 1 });
    expect(await store.getItem("i2")).toMatchObject({ code: "B12", lane: "b_focus1", rank: 3 });
  });
});
