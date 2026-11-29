import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getStore } from "@/store";
import { addTaskAction } from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe("addTaskAction (All Tasks)", () => {
  const saved = { s: process.env.PLANNER_STORE, f: process.env.PLANNER_DATA_FILE };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-25T18:00:00Z")); // Wed; this week starts 2026-11-22
    process.env.PLANNER_STORE = "file";
    process.env.PLANNER_DATA_FILE = join(mkdtempSync(join(tmpdir(), "item-actions-")), "planner.json");
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const [k, v] of [["PLANNER_STORE", saved.s], ["PLANNER_DATA_FILE", saved.f]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("adds a backlog task with no week by default", async () => {
    const out = await addTaskAction({ title: "Renew domain", org: "theorem" });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.item.week_id).toBeNull();
    expect(out.item.priority).toBe("C");
    expect(await getStore().getItem(out.item.id)).not.toBeNull();
  });

  it("adds to this week's C list, starting the week if needed", async () => {
    const out = await addTaskAction({ title: "Call bank", org: "personal", where: "week", due_date: "2026-11-27" });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const view = await getStore().getWeek("2026-11-22");
    expect(view).not.toBeNull();
    expect(out.item.week_id).toBe(view!.week.id);
    expect(out.item.due_date).toBe("2026-11-27");
  });

  it("refuses an empty title or unknown category", async () => {
    expect((await addTaskAction({ title: "  ", org: "truda" })).ok).toBe(false);
    expect((await addTaskAction({ title: "x", org: "acme" })).ok).toBe(false);
  });
});
