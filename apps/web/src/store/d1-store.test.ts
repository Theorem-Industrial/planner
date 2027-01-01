// @vitest-environment node
import { afterAll, describe, expect, it } from "vitest";
import { runStoreContract } from "@planner/domain/store/contract";
import { createD1Store } from "./d1-store";
import { createTestD1, migrationStatements, type TestD1 } from "./d1-test-db";

let shared: Promise<TestD1> | undefined;
const local = () => (shared ??= createTestD1());

afterAll(async () => {
  if (shared) await (await shared).dispose();
});

// The FULL contract suite against a local D1 (Miniflare), each test on an empty database.
runStoreContract("d1 (local)", async (clock) => {
  const d1 = await local();
  await d1.reset();
  return createD1Store(d1.db, { now: clock.now });
});

describe("D1 schema (migrations/)", () => {
  it("creates exactly the DIRECTIVES §5 tables plus item_events: no day plans, no users", async () => {
    const { db } = await local();
    const { results } = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name")
      .all<{ name: string }>();
    expect(results.map((r) => r.name)).toEqual([
      "item_events",
      "items",
      "key_results",
      "kpis",
      "objectives",
      "settings",
      "week_snapshots",
      "weeks",
    ]);
  });

  it("has no board_check column and an updated_at on every table", async () => {
    const { db } = await local();
    for (const table of ["weeks", "items", "objectives", "key_results", "week_snapshots", "settings", "item_events"]) {
      const { results } = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
      const cols = results.map((r) => r.name);
      expect(cols, table).toContain("updated_at");
      expect(cols, table).not.toContain("board_check");
    }
  });

  it("has week and item columns per DIRECTIVES (week_id, carried_from, due_date, key_result_id; end_date, status, closed_at)", async () => {
    const { db } = await local();
    const cols = async (t: string) =>
      (await db.prepare(`PRAGMA table_info(${t})`).all<{ name: string }>()).results.map((r) => r.name);
    expect(await cols("items")).toEqual(
      expect.arrayContaining(["id", "week_id", "title", "sub", "org", "due_date", "status", "key_result_id", "carried_from", "updated_at", "rank", "lane", "category"]),
    );
    expect(await cols("weeks")).toEqual(
      expect.arrayContaining(["id", "start_date", "end_date", "status", "closed_at"]),
    );
    expect(await cols("week_snapshots")).toEqual(
      expect.arrayContaining(["week_id", "signal_pct", "counts", "closed_at", "corrected_at"]),
    );
  });

  it("derives the slot label from lane and rank: there is no stored code column", async () => {
    const { db } = await local();
    const cols = (await db.prepare("PRAGMA table_info(items)").all<{ name: string }>()).results.map((r) => r.name);
    expect(cols).not.toContain("code");
    expect(cols).toEqual(expect.arrayContaining(["lane", "rank", "category"]));
  });

  it("seeds the subcategory list in settings, in order", async () => {
    // reset() empties settings between contract tests, so apply the seed statement itself to a clean row.
    const d1 = await local();
    await d1.reset();
    const seed = migrationStatements().find((s) => s.includes("INSERT OR IGNORE INTO settings"))!;
    await d1.db.prepare(seed).all();
    const row = await d1.db.prepare("SELECT value FROM settings WHERE key = 'categories'").first<{ value: string }>();
    expect((JSON.parse(row!.value) as Array<{ id: string }>).map((c) => c.id)).toEqual([
      "fundraising", "executive", "finance", "sales", "product", "family", "self",
    ]);
    expect((await createD1Store(d1.db).listCategories()).map((c) => c.label)).toContain("Fundraising");
    await d1.reset();
  });

  it("stores lane and rank, and reads the label back from them", async () => {
    const d1 = await local();
    await d1.reset();
    const store = createD1Store(d1.db);
    await store.startWeek("2026-11-08");
    const a = await store.createItem({ title: "a", org: "truda", sunday: "2026-11-08" });
    const b = await store.createItem({ title: "b", org: "truda", sunday: "2026-11-08" });
    if (!a.ok || !b.ok) throw new Error("setup");
    await store.moveItem("2026-11-08", a.value.id, { to: "B6" });
    await store.moveItem("2026-11-08", b.value.id, { to: "B6" }); // b goes above a
    const rows = await d1.db.prepare("SELECT title, lane, rank FROM items ORDER BY title").all<{ title: string; lane: string; rank: number }>();
    expect(rows.results).toEqual([
      { title: "a", lane: "b_focus1", rank: 2 },
      { title: "b", lane: "b_focus1", rank: 1 },
    ]);
    expect((await store.getItem(a.value.id))!.code).toBe("B9");
    expect((await store.getItem(b.value.id))!.code).toBe("B6");
  });

  it("enforces foreign keys and value checks", async () => {
    const d1 = await local();
    await d1.reset();
    const insert = (week: string | null, status = "open", priority = "C") =>
      d1.db
        .prepare(
          "INSERT INTO items (id, week_id, title, org, priority, status, created_at, updated_at) VALUES (?, ?, 't', 'truda', ?, ?, 'x', 'x')",
        )
        .bind(crypto.randomUUID(), week, priority, status)
        .all();
    await expect(insert("no-such-week")).rejects.toThrow();
    await expect(insert(null, "maybe")).rejects.toThrow();
    await expect(insert(null, "open", "D")).rejects.toThrow();
    await expect(insert(null)).resolves.toBeDefined();
  });

  it("splits the migrations into plain statements", () => {
    const stmts = migrationStatements();
    expect(stmts.length).toBeGreaterThanOrEqual(15); // 0001 plus 0002
    expect(stmts.every((s) => /^(CREATE|ALTER|DROP|INSERT|UPDATE)/i.test(s))).toBe(true);
  });
});

describe("D1 store specifics", () => {
  it("uses stable text ids and persists across store instances", async () => {
    const d1 = await local();
    await d1.reset();
    const a = createD1Store(d1.db);
    const created = await a.createItem({ title: "Persisted", org: "truda" });
    if (!created.ok) throw new Error("setup");
    expect(created.value.id).toMatch(/^[0-9a-f-]{36}$/);
    const b = createD1Store(d1.db);
    expect((await b.getItem(created.value.id))!.title).toBe("Persisted");
    expect((await b.listItemEvents(created.value.id)).map((e) => e.kind)).toEqual(["created"]);
  });

  it("writes atomically: a failing batch leaves nothing behind", async () => {
    const d1 = await local();
    await d1.reset();
    const store = createD1Store(d1.db, { newId: () => "same-id" });
    const first = await store.createItem({ title: "one", org: "truda" });
    expect(first.ok).toBe(true);
    // The second create reuses the id: its item upsert succeeds but the event insert collides, so the whole batch rolls back.
    await expect(store.createItem({ title: "two", org: "truda" })).rejects.toThrow();
    const items = await store.listItems();
    expect(items.map((i) => i.title)).toEqual(["one"]);
  });

  it("stores focus-area names on the week row and carries them over", async () => {
    const d1 = await local();
    await d1.reset();
    const store = createD1Store(d1.db);
    await store.startWeek("2026-11-08");
    await store.setFocusAreaName("2026-11-08", 2, "Hiring");
    const row = await d1.db.prepare("SELECT focus_areas FROM weeks WHERE start_date = '2026-11-08'").first<{ focus_areas: string }>();
    expect(JSON.parse(row!.focus_areas)).toEqual([{ position: 2, name: "Hiring" }]);
    const next = await store.startWeek("2026-11-15");
    expect(next.ok && next.value.week.focus_areas).toEqual([{ position: 2, name: "Hiring" }]);
  });

  it("carry-over writes new rows and leaves the old rows byte-identical in the database", async () => {
    const d1 = await local();
    await d1.reset();
    const store = createD1Store(d1.db);
    await store.startWeek("2026-11-08");
    const item = await store.createItem({ title: "Plan", org: "truda" });
    if (!item.ok) throw new Error("setup");
    await store.assignSlot("2026-11-08", "A1", item.value.id);
    const rowOf = async (id: string) =>
      JSON.stringify(await d1.db.prepare("SELECT * FROM items WHERE id = ?").bind(id).first());
    const before = await rowOf(item.value.id);
    await store.startWeek("2026-11-15");
    await store.startWeek("2026-11-22");
    expect(await rowOf(item.value.id)).toBe(before);
    const all = await store.listItems();
    expect(all.map((i) => [i.code, i.carried_weeks])).toEqual([["A1", 0], ["A1", 1], ["A1", 2]]);
  });
});
