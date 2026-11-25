import { describe, expect, it } from "vitest";
import {
  completedBy,
  confirmDayPlan,
  draftDayPlan,
  rankCandidates,
  recentWeekAverages,
  redraftDayPlan,
  restOfDay,
  setFreeTextDone,
  dayTop3Share,
  suggestTop3,
  swapEntry,
  weekTrend,
} from "./day";
import type { OrgId } from "./orgs";
import type { DayPlan, DayPlanEntry, Item, Slot, SlotAssignment } from "./types";

const MON = "2026-11-08";
const THU = "2026-11-12"; // "today" in these tests
const TS = "2026-11-01T09:00:00.000Z";

/** A local-zone timestamp, so day boundaries hold whatever TZ the tests run in. */
function local(date: string, hh: number, mm = 0): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, hh, mm).toISOString();
}

function item(id: string, extra: Partial<Item> = {}, org: OrgId = "theorem"): Item {
  return {
    id,
    title: id,
    sub: "",
    week_id: null,
    code: null,
    carried_from: null,
    carried_weeks: 0,
    key_result_id: null,
    notes: "",
    org,
    priority: "C",
    due_date: null,
    status: "open",
    move_count: 0,
    created_at: TS,
    updated_at: TS,
    completed_at: null,
    ...extra,
  };
}

function at(slot: Slot, id: string, sunday = MON): SlotAssignment {
  return { start_date: sunday, slot, item_id: id, carried: false };
}

function done(id: string, completedAt: string, extra: Partial<Item> = {}): Item {
  return item(id, { status: "done", completed_at: completedAt, ...extra });
}

function itemEntry(position: 1 | 2 | 3, id: string): DayPlanEntry {
  return { position, item_id: id, text: null, done: false };
}

function textEntry(position: 1 | 2 | 3, text: string, isDone = false): DayPlanEntry {
  return { position, item_id: null, text, done: isDone };
}

function confirmed(date: string, entries: DayPlanEntry[]): DayPlan {
  return { date, status: "confirmed", entries };
}

const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

// ---------- suggestTop3 ----------

describe("suggestTop3 order", () => {
  // One item per bucket, assigned so slot order alone would give the reverse.
  const items = [
    item("otherB", { due_date: null }),
    item("dueB", { due_date: THU }),
    item("otherA", { due_date: "2026-11-20" }, "personal"),
    item("todayA", { due_date: THU }, "personal"),
    item("overdueA", { due_date: "2026-11-10" }),
  ];
  const assignments = [
    at("A1", "otherA"), // org doesn't matter to the suggestion; slot does
    at("A2", "todayA"),
    at("A3", "overdueA"),
    at("B1", "otherB"),
    at("B4", "dueB"),
  ];

  it("ranks overdue A, A due today, other A, B due/overdue, other B", () => {
    expect(ids(rankCandidates(items, assignments, THU).map((s) => s.item))).toEqual([
      "overdueA",
      "todayA",
      "otherA",
      "dueB",
      "otherB",
    ]);
    expect(rankCandidates(items, assignments, THU).map((s) => s.bucket)).toEqual([
      "overdue_a",
      "a_due_today",
      "other_a",
      "b_due_or_overdue",
      "other_b",
    ]);
  });

  it("takes the first three", () => {
    expect(ids(suggestTop3(items, assignments, THU))).toEqual(["overdueA", "todayA", "otherA"]);
  });

  it("puts B due today or overdue ahead of other B", () => {
    const bs = [item("b1"), item("b2", { due_date: "2026-11-05" }), item("b3", { due_date: THU })];
    const as = [at("B1", "b1"), at("B5", "b2"), at("B9", "b3")];
    expect(ids(suggestTop3(bs, as, THU))).toEqual(["b2", "b3", "b1"]);
  });

  it("orders other B by focus area (F1 first)", () => {
    const bs = [item("f3"), item("f2"), item("f1")];
    const as = [at("B7", "f3"), at("B6", "f2"), at("B2", "f1")];
    expect(ids(suggestTop3(bs, as, THU))).toEqual(["f1", "f2", "f3"]);
  });

  it("treats a future-dated A as other A, still ahead of any B", () => {
    const xs = [item("a", { due_date: "2026-12-01" }), item("b", { due_date: "2026-11-01" })];
    expect(ids(suggestTop3(xs, [at("A1", "a"), at("B1", "b")], THU))).toEqual(["a", "b"]);
  });
});

describe("suggestTop3 ties", () => {
  it("overdue A: most overdue first, then slot order", () => {
    const xs = [
      item("x", { due_date: "2026-11-11" }),
      item("y", { due_date: "2026-11-01" }),
      item("z", { due_date: "2026-11-11" }),
    ];
    const as = [at("A1", "z"), at("A2", "x"), at("A4", "y")];
    expect(ids(suggestTop3(xs, as, THU))).toEqual(["y", "z", "x"]);
  });

  it("A due today: slot order", () => {
    const xs = [item("p", { due_date: THU }), item("q", { due_date: THU })];
    expect(ids(suggestTop3(xs, [at("A4", "p"), at("A2", "q")], THU))).toEqual(["q", "p"]);
  });

  it("other A: slot order regardless of date", () => {
    const xs = [item("late", { due_date: "2026-11-14" }), item("nodate")];
    expect(ids(suggestTop3(xs, [at("A3", "late"), at("A1", "nodate")], THU))).toEqual(["nodate", "late"]);
  });

  it("B due/overdue: earliest date first, then slot order", () => {
    const xs = [
      item("m", { due_date: THU }),
      item("n", { due_date: "2026-11-10" }),
      item("o", { due_date: THU }),
    ];
    const as = [at("B8", "m"), at("B9", "n"), at("B3", "o")];
    expect(ids(suggestTop3(xs, as, THU))).toEqual(["n", "o", "m"]);
  });

  it("is independent of input order", () => {
    const xs = [item("a1"), item("a2"), item("a3")];
    const as = [at("A1", "a1"), at("A2", "a2"), at("A3", "a3")];
    const forward = ids(suggestTop3(xs, as, THU));
    expect(ids(suggestTop3([...xs].reverse(), [...as].reverse(), THU))).toEqual(forward);
  });
});

describe("suggestTop3 filters", () => {
  it("skips done and dropped items, connections, other weeks and unslotted items", () => {
    const xs = [
      item("doneA", { status: "done", completed_at: TS }),
      item("droppedA", { status: "dropped" }),
      item("lastWeek"),
      item("unslotted", { priority: "A", due_date: "2026-11-01" }),
      item("keep"),
    ];
    const as = [
      at("A1", "doneA"),
      at("A2", "droppedA"),
      at("A3", "lastWeek", "2026-11-01"),
      at("B10", "conn1"),
      at("B1", "keep"),
    ];
    expect(ids(suggestTop3(xs, as, THU))).toEqual(["keep"]);
  });

  it("uses the Sunday-start week containing the date (Saturday ends it, the next Sunday starts the next)", () => {
    const xs = [item("thisWeek"), item("nextWeek")];
    const as = [at("A1", "thisWeek"), at("A1", "nextWeek", "2026-11-15")];
    expect(ids(suggestTop3(xs, as, "2026-11-14"))).toEqual(["thisWeek"]);
    expect(ids(suggestTop3(xs, as, "2026-11-15"))).toEqual(["nextWeek"]);
  });

  it("returns fewer than 3 when the week is thin, and none when empty", () => {
    expect(suggestTop3([item("a")], [at("A1", "a")], THU)).toHaveLength(1);
    expect(suggestTop3([], [], THU)).toEqual([]);
  });
});

// ---------- draft → confirm → swap ----------

describe("day plan draft and confirm", () => {
  const xs = [item("a1"), item("a2"), item("b1"), item("b2")];
  const as = [at("A1", "a1"), at("A2", "a2"), at("B1", "b1"), at("B2", "b2")];

  it("drafts the suggestion at positions 1–3", () => {
    expect(draftDayPlan(xs, as, THU)).toEqual({
      date: THU,
      status: "draft",
      entries: [itemEntry(1, "a1"), itemEntry(2, "a2"), itemEntry(3, "b1")],
    });
  });

  it("confirms a draft, and confirming again is a no-op", () => {
    const c = confirmDayPlan(draftDayPlan(xs, as, THU));
    expect(c.ok && c.value.status).toBe("confirmed");
    if (!c.ok) return;
    expect(confirmDayPlan(c.value)).toEqual(c);
  });

  it("rejects confirming an empty plan", () => {
    expect(confirmDayPlan(draftDayPlan([], [], THU))).toEqual({
      ok: false,
      error: { code: "empty_plan", date: THU },
    });
  });

  it("redrafts a draft but never a confirmed plan", () => {
    const draft = draftDayPlan(xs, as, THU);
    const later = redraftDayPlan(draft, xs, [at("A1", "b2")]);
    expect(later.ok && later.value.entries).toEqual([itemEntry(1, "b2")]);
    expect(redraftDayPlan({ ...draft, status: "confirmed" }, xs, as)).toEqual({
      ok: false,
      error: { code: "already_confirmed", date: THU },
    });
  });
});

describe("swapEntry", () => {
  const xs = [item("a1"), item("a2"), item("b1"), item("c1"), done("gone", TS)];
  const as = [at("A1", "a1"), at("A2", "a2"), at("B1", "b1")];
  const draft = draftDayPlan(xs, as, THU);

  it("swaps a position for any open item, including a C item", () => {
    const r = swapEntry(draft, 2, { item_id: "c1" }, xs);
    expect(r.ok && r.value.entries).toEqual([itemEntry(1, "a1"), itemEntry(2, "c1"), itemEntry(3, "b1")]);
    expect(r.ok && r.value.status).toBe("draft");
  });

  it("swaps a position for trimmed free text", () => {
    const r = swapEntry(draft, 1, { text: "  Call the bank " }, xs);
    expect(r.ok && r.value.entries[0]).toEqual(textEntry(1, "Call the bank"));
  });

  it("fills an empty position, keeping entries in position order", () => {
    const thin: DayPlan = { date: THU, status: "draft", entries: [itemEntry(1, "a1")] };
    const r = swapEntry(thin, 3, { text: "Gym" }, xs);
    expect(r.ok && r.value.entries.map((e) => e.position)).toEqual([1, 3]);
  });

  it("keeps a confirmed plan confirmed", () => {
    const c = { ...draft, status: "confirmed" as const };
    const r = swapEntry(c, 3, { item_id: "c1" }, xs);
    expect(r.ok && r.value.status).toBe("confirmed");
  });

  it("rejects unknown, non-open and duplicate items, and blank text", () => {
    expect(swapEntry(draft, 1, { item_id: "nope" }, xs)).toMatchObject({ error: { code: "item_not_found" } });
    expect(swapEntry(draft, 1, { item_id: "gone" }, xs)).toMatchObject({ error: { code: "item_not_open" } });
    expect(swapEntry(draft, 1, { item_id: "b1" }, xs)).toEqual({
      ok: false,
      error: { code: "duplicate_item", item_id: "b1", position: 3 },
    });
    expect(swapEntry(draft, 1, { text: "   " }, xs)).toMatchObject({ error: { code: "empty_text" } });
  });

  it("allows re-picking the same item at its own position", () => {
    expect(swapEntry(draft, 3, { item_id: "b1" }, xs).ok).toBe(true);
  });
});

describe("setFreeTextDone", () => {
  const plan = confirmed(THU, [itemEntry(1, "a"), textEntry(2, "Run")]);

  it("ticks a free-text entry", () => {
    const r = setFreeTextDone(plan, 2, true);
    expect(r.ok && r.value.entries[1]).toEqual(textEntry(2, "Run", true));
  });

  it("rejects item entries and empty positions", () => {
    expect(setFreeTextDone(plan, 1, true)).toMatchObject({ error: { code: "not_free_text" } });
    expect(setFreeTextDone(plan, 3, true)).toMatchObject({ error: { code: "no_entry" } });
  });
});

// ---------- signal:noise ----------

describe("dayTop3Share", () => {
  it("is the done share of the confirmed top 3", () => {
    const xs = [done("a", local(THU, 10)), item("b"), done("c", local(THU, 16))];
    const plan = confirmed(THU, [itemEntry(1, "a"), itemEntry(2, "b"), itemEntry(3, "c")]);
    expect(dayTop3Share(plan, xs, THU)).toBeCloseTo(2 / 3);
  });

  it("counts completion up to the end of the day, earlier days included", () => {
    const xs = [done("late", local(THU, 23, 59)), done("early", local("2026-11-10", 9))];
    const plan = confirmed(THU, [itemEntry(1, "late"), itemEntry(2, "early")]);
    expect(dayTop3Share(plan, xs, THU)).toBe(1);
  });

  it("does not count completion after the day", () => {
    const xs = [done("a", local("2026-11-13", 0, 1)), done("b", local(THU, 12))];
    const plan = confirmed(THU, [itemEntry(1, "a"), itemEntry(2, "b")]);
    expect(dayTop3Share(plan, xs, THU)).toBe(0.5);
  });

  it("ignores the entry's done flag for items; dropped and missing items aren't done", () => {
    const xs = [item("open"), item("dropped", { status: "dropped" })];
    const plan = confirmed(THU, [
      { ...itemEntry(1, "open"), done: true },
      itemEntry(2, "dropped"),
      itemEntry(3, "missing"),
    ]);
    expect(dayTop3Share(plan, xs, THU)).toBe(0);
  });

  it("counts ticked free text", () => {
    const plan = confirmed(THU, [textEntry(1, "x", true), textEntry(2, "y"), textEntry(3, "z", true)]);
    expect(dayTop3Share(plan, [], THU)).toBeCloseTo(2 / 3);
  });

  it("is null for no plan, a draft, an empty plan or another date", () => {
    const entries = [textEntry(1, "x", true)];
    expect(dayTop3Share(null, [], THU)).toBeNull();
    expect(dayTop3Share({ date: THU, status: "draft", entries }, [], THU)).toBeNull();
    expect(dayTop3Share(confirmed(THU, []), [], THU)).toBeNull();
    expect(dayTop3Share(confirmed(MON, entries), [], THU)).toBeNull();
  });

  it("completedBy needs status done and a completed_at", () => {
    expect(completedBy(item("x", { completed_at: local(THU, 9) }), THU)).toBe(false);
    expect(completedBy(item("x", { status: "done" }), THU)).toBe(false);
  });
});

// ---------- weekTrend ----------

describe("weekTrend", () => {
  const xs = [done("d1", local(MON, 9)), done("d2", local("2026-11-10", 9)), item("open")];
  const plans: DayPlan[] = [
    confirmed(MON, [itemEntry(1, "d1"), itemEntry(2, "open")]), // 50%
    confirmed("2026-11-09", [itemEntry(1, "open"), itemEntry(2, "d2"), textEntry(3, "x")]), // d2 done Tue → 0%
    confirmed("2026-11-10", [itemEntry(1, "d2")]), // 100%
    { date: "2026-11-11", status: "draft", entries: [textEntry(1, "x", true)] }, // draft → no plan
    confirmed("2026-11-13", [textEntry(1, "a", true), textEntry(2, "b"), textEntry(3, "c")]), // 33%
    confirmed("2026-11-15", [textEntry(1, "next week", true)]), // outside the week
  ];
  const trend = weekTrend(plans, MON, xs);

  it("gives 7 values Sunday→Saturday with no plan as null", () => {
    expect(trend.days.map((d) => d.date)).toEqual([
      "2026-11-08", "2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14",
    ]);
    expect(trend.days.map((d) => d.value)).toEqual([0.5, 0, 1, null, null, 1 / 3, null]);
  });

  it("averages only the planned days", () => {
    expect(trend.average).toBeCloseTo((0.5 + 0 + 1 + 1 / 3) / 4);
  });

  it("flags days under 50% but not exactly 50% or no-plan days", () => {
    expect(trend.days.map((d) => d.flagged)).toEqual([false, true, false, false, false, true, false]);
    expect(trend.flagged).toEqual(["2026-11-09", "2026-11-13"]);
  });

  it("has a null average and no flags when nothing is planned", () => {
    const empty = weekTrend([], MON, []);
    expect(empty.days.every((d) => d.value === null && !d.flagged)).toBe(true);
    expect(empty.average).toBeNull();
    expect(empty.flagged).toEqual([]);
  });

  it("throws for a non-Monday", () => {
    expect(() => weekTrend([], THU, [])).toThrow(RangeError);
  });
});

describe("recentWeekAverages", () => {
  it("gives 8 weeks ending at the given Monday, oldest first, null for unplanned weeks", () => {
    const plans: DayPlan[] = [
      confirmed(MON, [textEntry(1, "a", true), textEntry(2, "b")]), // 50%
      confirmed("2026-11-01", [textEntry(1, "a", true)]), // 100%
    ];
    const r = recentWeekAverages(plans, MON, []);
    expect(r).toHaveLength(8);
    expect(r[0]!.sunday).toBe("2026-09-20");
    expect(r[7]).toEqual({ sunday: MON, average: 0.5 });
    expect(r[6]).toEqual({ sunday: "2026-11-01", average: 1 });
    expect(r[5]!.average).toBeNull();
  });
});

describe("restOfDay", () => {
  const mk = (id: string, org: OrgId, target: string | null, status: Item["status"] = "open"): Item => ({
    id,
    title: id,
    sub: "",
    week_id: null,
    code: null,
    carried_from: null,
    carried_weeks: 0,
    key_result_id: null,
    notes: "",
    org,
    priority: "C",
    due_date: target,
    status,
    move_count: 0,
    created_at: TS,
    updated_at: TS,
    completed_at: null,
  });
  it("groups open items due on or before the date by org, skipping top-3 entries", () => {
    const items = [
      mk("today", "truda", THU),
      mk("late", "truda", "2026-11-10"),
      mk("future", "truda", "2026-11-13"),
      mk("undated", "arena", null),
      mk("done", "arena", THU, "done"),
      mk("me", "personal", THU),
      mk("top", "theorem", THU),
    ];
    const plan: DayPlan = {
      date: THU,
      status: "confirmed",
      entries: [{ position: 1, item_id: "top", text: null, done: false }],
    };
    const groups = restOfDay(items, plan, THU);
    expect(groups.map((g) => [g.org, g.items.map((i) => i.id)])).toEqual([
      ["truda", ["late", "today"]],
      ["personal", ["me"]],
    ]);
  });
});
