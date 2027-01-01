import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryStore } from "@planner/domain/store/memory-store";
import type { PlannerStore } from "@planner/domain/store/planner-store";
import { handleV1 } from "./v1";

const W1 = "2026-11-08";
const W2 = "2026-11-15";
const clock = { today: "2026-11-17", now: "2026-11-17T12:00:00.000Z" };
let store: PlannerStore;

async function seed() {
  await store.startWeek(W1);
  const a = await store.createItem({ title: "Deck", org: "truda", sunday: W1 });
  const b = await store.createItem({ title: "Gym", org: "personal", sunday: W1 });
  if (!a.ok || !b.ok) throw new Error("seed");
  await store.assignSlot(W1, "A1", a.value.id);
  await store.assignSlot(W1, "A3", b.value.id);
  await store.updateItem(a.value.id, { status: "done" });
  await store.startWeek(W2);
  const y = await store.createObjective({ level: "annual", period: "2026", title: "Raise" });
  if (!y.ok) throw new Error("seed");
  await store.createKeyResult({ objective_id: y.value.id, label: "Committed", target: 4, current: 1 });
}

beforeEach(async () => {
  store = createMemoryStore({ now: () => clock.now });
  await seed();
});

// API bodies are plain JSON; read them loosely in assertions.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const body = (r: { body: unknown }) => r.body as Record<string, Json>;

describe("API v1", () => {
  it("snapshots ended weeks on the way in (idempotent) and lists weeks with their snapshot", async () => {
    const r = await handleV1(store, ["weeks"], clock);
    expect(r.status).toBe(200);
    const weeks = body(r).weeks;
    expect(weeks.map((w: Json) => [w.start_date, w.status, w.signal_pct])).toEqual([
      [W1, "closed", 50],
      [W2, "open", 0],
    ]);
    expect((await store.listSnapshots()).length).toBe(1);
    await handleV1(store, ["weeks"], clock);
    expect((await store.listSnapshots()).length).toBe(1);
  });

  it("signal: this week, quarter and year", async () => {
    const r = body(await handleV1(store, ["signal"], clock));
    expect(r.api_version).toBe(1);
    expect(r.week).toMatchObject({ start_date: W2, end_date: "2026-11-21", total: 1, done: 0, pct: 0, off_focus: true });
    expect(r.quarter).toMatchObject({ period: "2026-Q4", pct: 25, weeks: 2 });
    expect(r.year).toMatchObject({ period: "2026", pct: 25 });
  });

  it("okrs: objectives with key results and progress", async () => {
    const r = body(await handleV1(store, ["okrs"], clock));
    expect(r.objectives[0]).toMatchObject({ title: "Raise", progress: 25 });
    expect(r.objectives[0].key_results[0]).toMatchObject({ label: "Committed", progress: 25 });
  });

  it("one week by Sunday or id, with its items; unknown is 404", async () => {
    const r = body(await handleV1(store, ["weeks", W1], clock));
    expect(r.week.start_date).toBe(W1);
    expect(r.items.map((i: Json) => i.title).sort()).toEqual(["Deck", "Gym"]);
    const byId = body(await handleV1(store, ["weeks", r.week.id], clock));
    expect(byId.week.start_date).toBe(W1);
    expect((await handleV1(store, ["weeks", "nope"], clock)).status).toBe(404);
  });

  it("export has every table and is versioned", async () => {
    const r = body(await handleV1(store, ["export"], clock));
    expect(Object.keys(r).sort()).toEqual(
      ["api_version", "exported_at", "item_events", "items", "key_results", "kpis", "objectives", "settings", "week_snapshots", "weeks"].sort(),
    );
    expect(r.items.length).toBe(3); // two W1 rows and the carried A3 in W2
    expect(r.settings.categories.length).toBeGreaterThan(0);
  });

  it("unknown endpoints are 404", async () => {
    expect((await handleV1(store, ["nope"], clock)).status).toBe(404);
    expect((await handleV1(store, ["weeks", W1, "x"], clock)).status).toBe(404);
  });
});
