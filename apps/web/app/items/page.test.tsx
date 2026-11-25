import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { getStore } from "@/store";
import OrgItemsPage from "./[org]/page";
import ItemsPage from "./page";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOTFOUND");
  },
  usePathname: () => "/items",
}));

describe("All Tasks", () => {
  const saved = { s: process.env.PLANNER_STORE, f: process.env.PLANNER_DATA_FILE };
  beforeEach(() => {
    process.env.PLANNER_STORE = "file";
    process.env.PLANNER_DATA_FILE = join(mkdtempSync(join(tmpdir(), "items-page-")), "planner.json");
  });
  afterEach(() => {
    for (const [k, v] of [["PLANNER_STORE", saved.s], ["PLANNER_DATA_FILE", saved.f]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  async function seed() {
    const store = getStore();
    const carried = await store.createItem({ title: "Carried task", org: "truda" });
    const backlog = await store.createItem({ title: "Backlog idea", org: "personal" });
    const finished = await store.createItem({ title: "Finished task", org: "truda" });
    if (!carried.ok || !backlog.ok || !finished.ok) throw new Error("setup");
    await store.startWeek("2026-11-01");
    await store.assignSlot("2026-11-01", "A1", carried.value.id);
    await store.assignSlot("2026-11-01", "A2", finished.value.id);
    await store.updateItem(finished.value.id, { status: "done" });
    await store.startWeek("2026-11-08"); // carries "Carried task" into a new row
    await store.startWeek("2026-11-15"); // and again
  }

  it("lists every open task across weeks once, backlog items included, under the All Tasks title", async () => {
    await seed();
    render(await ItemsPage());
    expect(screen.getByRole("heading", { name: "All Tasks" })).toBeInTheDocument();
    // One row for the carried task (the newest), not one per week; the backlog item shows; done items do not.
    expect(screen.getAllByText("Carried task")).toHaveLength(1);
    expect(screen.getByText("Backlog idea")).toBeInTheDocument();
    expect(screen.queryByText("Finished task")).not.toBeInTheDocument();
    // The surviving row is the newest one, an A item carried twice.
    const rows = (await getStore().listItems()).filter((i) => i.title === "Carried task");
    expect(rows).toHaveLength(3);
    const newest = rows.find((r) => r.carried_weeks === 2)!;
    expect(newest.priority).toBe("A");
    const aSection = screen.getByRole("region", { name: /A · Top priorities/ });
    expect(within(aSection).getByText("Carried task")).toBeInTheDocument();
  });

  it("filters by category", async () => {
    await seed();
    render(await OrgItemsPage({ params: Promise.resolve({ org: "personal" }) }));
    expect(screen.getByRole("heading", { name: "Personal · All Tasks" })).toBeInTheDocument();
    expect(screen.getByText("Backlog idea")).toBeInTheDocument();
    expect(screen.queryByText("Carried task")).not.toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Category filter" });
    expect(within(nav).getByRole("link", { name: "Personal" })).toHaveAttribute("aria-current", "page");
  });
});
