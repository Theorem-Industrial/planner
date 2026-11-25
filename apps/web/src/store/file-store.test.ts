import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
    expect(JSON.parse(readFileSync(file, "utf8")).version).toBe(2);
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

  it("serialises concurrent writes", async () => {
    const file = freshFile();
    const s = createFileStore({ file });
    await Promise.all([1, 2, 3, 4, 5].map((i) => s.createItem({ title: `i${i}`, org: "truda" })));
    expect(await createFileStore({ file }).listItems()).toHaveLength(5);
  });
});

describe("file store corrupt files", () => {
  const valid = { version: 2, counter: 0, weeks: [], events: [], plans: [] };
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
