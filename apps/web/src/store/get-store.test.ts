// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestD1, type TestD1 } from "./d1-test-db";

let binding: unknown;
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: () => {
    if (binding === "no-context") throw new Error("no Cloudflare context");
    return { env: { PLANNER_DB: binding } };
  },
}));

import { getStore } from "./index";

let d1: Promise<TestD1> | undefined;
afterAll(async () => {
  if (d1) await (await d1).dispose();
});

describe("getStore on Workers", () => {
  const saved = { s: process.env.PLANNER_STORE, f: process.env.PLANNER_DATA_FILE };
  beforeEach(() => {
    delete process.env.PLANNER_STORE;
    process.env.PLANNER_DATA_FILE = ".data/should-not-be-created.json";
    binding = "no-context";
    return () => {
      if (saved.s === undefined) delete process.env.PLANNER_STORE;
      else process.env.PLANNER_STORE = saved.s;
      if (saved.f === undefined) delete process.env.PLANNER_DATA_FILE;
      else process.env.PLANNER_DATA_FILE = saved.f;
    };
  });

  it("chooses D1 when the Worker has the PLANNER_DB binding and PLANNER_STORE is unset", async () => {
    const t = await (d1 ??= createTestD1());
    await t.reset();
    binding = t.db;
    const created = await getStore().createItem({ title: "via D1", org: "truda" });
    if (!created.ok) throw new Error("setup");
    const row = await t.db.prepare("SELECT title FROM items WHERE id = ?").bind(created.value.id).first<{ title: string }>();
    expect(row?.title).toBe("via D1");
  });

  it("chooses D1 when PLANNER_STORE=d1", async () => {
    const t = await (d1 ??= createTestD1());
    binding = t.db;
    process.env.PLANNER_STORE = "d1";
    expect(await getStore().listWeeks()).toEqual(expect.any(Array));
  });

  it("fails clearly when PLANNER_STORE=d1 but there is no binding", () => {
    process.env.PLANNER_STORE = "d1";
    expect(() => getStore()).toThrow(/PLANNER_DB/);
    binding = undefined; // context exists but the binding is missing
    expect(() => getStore()).toThrow(/PLANNER_DB/);
  });

  it("falls back to the file store off Workers and honours an explicit memory choice", () => {
    expect(() => getStore()).not.toThrow(); // file store (lazy: nothing is written until a call)
    process.env.PLANNER_STORE = "memory";
    expect(getStore()).toBeDefined();
    process.env.PLANNER_STORE = "nope";
    expect(() => getStore()).toThrow(/Unknown PLANNER_STORE/);
  });

  it("an explicit memory or file choice wins over the binding", async () => {
    const t = await (d1 ??= createTestD1());
    binding = t.db;
    process.env.PLANNER_STORE = "memory";
    const created = await getStore().createItem({ title: "memory only", org: "truda" });
    expect(created.ok).toBe(true);
    const rows = await t.db.prepare("SELECT COUNT(*) AS n FROM items WHERE title = 'memory only'").first<{ n: number }>();
    expect(rows?.n).toBe(0);
  });
});
