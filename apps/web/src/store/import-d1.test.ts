// @vitest-environment node
/** P7 on a LOCAL D1 (Miniflare): the generated SQL applies, reads back through the real store, and is idempotent. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildImport, formatDryRun } from "@planner/domain/import/run";
import { statementsToSql } from "@planner/domain/import/sql";
import { createD1Store } from "./d1-store";
import { createTestD1, type TestD1 } from "./d1-test-db";

let shared: Promise<TestD1> | undefined;
const local = () => (shared ??= createTestD1());
afterAll(async () => {
  if (shared) await (await shared).dispose();
});
beforeEach(async () => {
  await (await local()).reset();
});

const NOW = "2026-11-28T12:00:00.000Z";
const T = "2026-11-02T15:00:00.000Z";
const legacy = {
  version: 1,
  items: [
    { id: "i1", title: "Close the round", notes: "call Sam; it's \"big\"", org: "truda", priority: "A", target_date: "2026-11-13", status: "done", move_count: 2, created_at: T, updated_at: T, completed_at: "2026-11-12T10:00:00.000Z" },
    { id: "i3", title: "Hire PM", notes: "", org: "theorem", priority: "B", target_date: null, status: "open", move_count: 0, created_at: T, updated_at: T, completed_at: null },
    { id: "i4", title: "Loose idea", notes: "", org: "personal", priority: "C", target_date: null, status: "dropped", move_count: 0, created_at: T, updated_at: T, completed_at: null },
  ],
  connections: [{ id: "c1", name: "Pat Lee", org: "theorem", note: "intro", done: false }],
  weeks: [
    { monday: "2026-11-02", focus_areas: [{ position: 1, name: "Fundraise" }] },
    { monday: "2026-11-09", focus_areas: [{ position: 1, name: "Fundraise" }] },
  ],
  assignments: [
    { monday: "2026-11-02", slot: "A1", item_id: "i1", carried: false },
    { monday: "2026-11-09", slot: "A1", item_id: "i1", carried: true },
    { monday: "2026-11-02", slot: "B1", item_id: "i3", carried: false },
    { monday: "2026-11-02", slot: "B10", item_id: "c1", carried: false },
  ],
  events: [
    { id: "e1", item_id: "i1", kind: "target_moved", from: "2026-11-11", to: "2026-11-13", at: T },
    { id: "e2", item_id: "i3", kind: "slot_changed", from: "B2", to: "B1", at: T },
  ],
};
const notion = 'Name,Status,Due date,Category,Notes\n"Send deck, v3",Not started,"December 1, 2026",Truda,"it\'s fine"\nBook flights,Done,,personal,';

const counts = async (db: TestD1["db"]) =>
  (await db.prepare("SELECT (SELECT COUNT(*) FROM weeks) AS w, (SELECT COUNT(*) FROM items) AS i, (SELECT COUNT(*) FROM item_events) AS e").first<{ w: number; i: number; e: number }>())!;

async function apply(db: TestD1["db"]) {
  const { statements } = buildImport({ legacyJson: legacy, notionCsv: notion }, NOW);
  await db.batch(statements.map((s) => db.prepare(s.sql)));
}

describe("P7 import on local D1", () => {
  it("dry run writes nothing", async () => {
    const { db } = await local();
    const { plan, statements } = buildImport({ legacyJson: legacy, notionCsv: notion }, NOW);
    expect(formatDryRun(plan, statements)).toContain("DRY RUN");
    expect(await counts(db)).toEqual({ w: 0, i: 0, e: 0 });
  });

  it("inserts weeks, items and events, and the app store reads them with the right slots", async () => {
    const { db } = await local();
    await apply(db);
    expect(await counts(db)).toEqual({ w: 2, i: 7, e: 2 });

    const store = createD1Store(db, { now: () => NOW });
    const wk1 = await store.getWeek("2026-11-01");
    expect(wk1?.week.focus_areas).toEqual([{ position: 1, name: "Fundraise" }]);
    expect(wk1?.assignments.map((a) => [a.slot, a.carried]).sort()).toEqual([["A1", false], ["B1", false], ["B6", false]]);
    const wk2 = await store.getWeek("2026-11-08");
    expect(wk2?.assignments.map((a) => [a.slot, a.carried])).toEqual([["A1", true]]);

    const items = await store.listItems();
    const close = items.filter((i) => i.title === "Close the round");
    expect(close.map((i) => [i.week_id === wk1!.week.id, i.status, i.carried_weeks])).toEqual([[true, "open", 0], [false, "done", 1]]);
    expect(close[1]!.carried_from).toBe(close[0]!.id);
    expect(close[1]!.notes).toBe('call Sam; it\'s "big"');
    expect(close[1]!.move_count).toBe(2);
    expect(items.find((i) => i.title === "Loose idea")?.status).toBe("dropped");
    const pat = items.find((i) => i.title === "Pat Lee")!;
    expect([pat.code, pat.sub, pat.priority]).toEqual(["B1", "intro", "B"]);
    const deck = items.find((i) => i.title === "Send deck, v3")!;
    expect([deck.week_id, deck.due_date, deck.org, deck.notes]).toEqual([null, "2026-12-01", "truda", "it's fine"]);

    const events = await store.listItemEvents(close[1]!.id);
    expect(events.map((e) => [e.kind, e.from, e.to])).toEqual([["due_moved", "2026-11-11", "2026-11-13"]]);
  });

  it("a second run creates no rows (idempotent)", async () => {
    const { db } = await local();
    await apply(db);
    const first = await counts(db);
    await apply(db);
    expect(await counts(db)).toEqual(first);
  });

  it("reuses a week that already exists under another id and does not duplicate it", async () => {
    const { db } = await local();
    const store = createD1Store(db, { now: () => NOW });
    await store.startWeek("2026-11-01");
    const existing = (await store.getWeek("2026-11-01"))!.week.id;
    await apply(db);
    expect((await counts(db)).w).toBe(2);
    const items = await store.listItems({ week_id: existing });
    expect(items.map((i) => i.title).sort()).toEqual(["Close the round", "Hire PM", "Pat Lee"]);
  });

  it("renders one INSERT OR IGNORE per statement for the SQL file", () => {
    const { statements } = buildImport({ legacyJson: legacy, notionCsv: notion }, NOW);
    const sql = statementsToSql(statements);
    expect(sql.match(/INSERT OR IGNORE/g)).toHaveLength(statements.length);
    expect(sql.endsWith(";\n")).toBe(true);
  });
});
