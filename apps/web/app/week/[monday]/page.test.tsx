import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { getStore } from "@/store";
import WeekPage from "./page";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NOTFOUND");
  },
  usePathname: () => "/week",
}));

// Today is Wed 2026-11-25 in Chicago: this week starts Sun 2026-11-22, next week 2026-11-29.
const THIS = "2026-11-22";
const NEXT = "2026-11-29";

const page = (monday: string) => WeekPage({ params: Promise.resolve({ monday }) });

describe("Weekly Focus page", () => {
  const saved = { s: process.env.PLANNER_STORE, f: process.env.PLANNER_DATA_FILE };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-25T18:00:00Z"));
    process.env.PLANNER_STORE = "file";
    process.env.PLANNER_DATA_FILE = join(mkdtempSync(join(tmpdir(), "week-page-")), "planner.json");
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const [k, v] of [["PLANNER_STORE", saved.s], ["PLANNER_DATA_FILE", saved.f]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("opens this week, starts it, and shows Weekly Focus as the active tab", async () => {
    render(await page(THIS));
    expect(await getStore().getWeek(THIS)).not.toBeNull();
    expect(screen.getAllByRole("link", { name: "Weekly Focus" })[0]).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { name: "Nov 22–28" })).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Add item" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Back to this week" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next week" })).toHaveAttribute("href", `/week/${NEXT}`);
  });

  it("carries unfinished items into this week as new rows when it starts", async () => {
    const store = getStore();
    const made = await store.createItem({ title: "Unfinished A", org: "truda" });
    if (!made.ok) throw new Error("setup");
    await store.startWeek("2026-11-08");
    await store.assignSlot("2026-11-08", "A1", made.value.id);
    const done = await store.createItem({ title: "Finished A", org: "truda" });
    if (!done.ok) throw new Error("setup");
    await store.assignSlot("2026-11-08", "A2", done.value.id);
    await store.updateItem(done.value.id, { status: "done" });

    render(await page(THIS));
    // The status board (default) shows the carried card with its derived label.
    expect(screen.getByRole("listitem", { name: /^A1: Unfinished A/ })).toHaveTextContent("Carried · 1 week");
    fireEvent.click(screen.getByRole("button", { name: "Priority plan" }));
    expect(screen.getByRole("listitem", { name: /^A1: Unfinished A/ })).toHaveTextContent("Carried · 1 week");
    expect(screen.getByRole("button", { name: /^A2: empty/ })).toBeInTheDocument();
    // The old row stays in its own week, still open.
    expect((await store.getItem(made.value.id))!.week_id).not.toBe((await store.getWeek(THIS))!.week.id);
  });

  it("next week is viewable and editable, with a way back and no way further ahead", async () => {
    render(await page(NEXT));
    expect(await getStore().getWeek(NEXT)).not.toBeNull();
    expect(screen.getByRole("link", { name: "Back to this week" })).toHaveAttribute("href", `/week/${THIS}`);
    expect(screen.getByRole("link", { name: "Previous week" })).toHaveAttribute("href", `/week/${THIS}`);
    expect(screen.getByLabelText("Next week (not available)")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("form", { name: "Add item" })).toBeInTheDocument();
    expect(screen.queryByText(/read only/)).not.toBeInTheDocument();
  });

  it("sends anything further ahead than next week to next week", async () => {
    await expect(page("2026-12-06")).rejects.toThrow(`REDIRECT:/week/${NEXT}`);
    await expect(page("2027-03-07")).rejects.toThrow(`REDIRECT:/week/${NEXT}`);
  });

  it("never creates a past week: an unknown past week goes back to this week", async () => {
    await expect(page("2026-11-01")).rejects.toThrow(`REDIRECT:/week/${THIS}`);
    expect(await getStore().getWeek("2026-11-01")).toBeNull();
  });

  it("rejects a date that is not a Sunday", async () => {
    await expect(page("2026-11-23")).rejects.toThrow("NOTFOUND");
  });

  it("opens a past week read only, with its own signal, history and a way back", async () => {
    const store = getStore();
    await store.startWeek("2026-11-08");
    const a1 = await store.createItem({ title: "Old A1", org: "truda", sunday: "2026-11-08" });
    const a2 = await store.createItem({ title: "Old A2", org: "theorem", sunday: "2026-11-08" });
    if (!a1.ok || !a2.ok) throw new Error("setup");
    await store.assignSlot("2026-11-08", "A1", a1.value.id);
    await store.assignSlot("2026-11-08", "A2", a2.value.id);
    await store.updateItem(a1.value.id, { status: "done" });

    render(await page("2026-11-08"));
    expect(screen.getByText("This week has ended, so it is read only.")).toBeInTheDocument();
    expect(screen.getByTestId("signal-value")).toHaveTextContent("50%");
    expect(screen.getByRole("heading", { name: "Nov 8–14" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to this week" })).toHaveAttribute("href", `/week/${THIS}`);
    expect(screen.getByRole("checkbox", { name: "Mark done: Old A1" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Mark done: Old A1" })).toBeChecked();
    expect(screen.queryByRole("form", { name: "Add item" })).not.toBeInTheDocument();

    // History lists every week with its date range and signal.
    const list = screen.getByRole("navigation", { name: "Week picker" });
    expect(within(list).getByRole("link", { name: /Nov 8–14\s*50%/ })).toHaveAttribute("aria-current", "page");
    expect(within(list).getByRole("link", { name: /Nov 22–28 · this week/ })).toBeInTheDocument();
    // The week was not changed by opening it, and it is not a snapshot target yet.
    expect((await store.getItem(a2.value.id))!.status).toBe("open");
  });

  it("the previous arrow points at the latest earlier week that exists", async () => {
    const store = getStore();
    await store.startWeek("2026-11-01");
    await store.startWeek("2026-11-08");
    render(await page(THIS));
    expect(screen.getByRole("link", { name: "Previous week" })).toHaveAttribute("href", "/week/2026-11-08");
  });
});
