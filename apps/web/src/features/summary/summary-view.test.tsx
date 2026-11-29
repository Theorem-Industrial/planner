import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { createMemoryStore } from "@planner/domain/store/memory-store";
import type { PlannerStore } from "@planner/domain/store/planner-store";
import { annualSection, quarterSection } from "@planner/domain/summary";
import type { SummaryActions } from "./summary-view";
import { SummaryView } from "./summary-view";

vi.mock("./actions", () => ({
  createObjectiveAction: vi.fn(),
  updateObjectiveAction: vi.fn(),
  deleteObjectiveAction: vi.fn(),
  createKeyResultAction: vi.fn(),
  updateKeyResultAction: vi.fn(),
  deleteKeyResultAction: vi.fn(),
}));

const TODAY = "2026-11-12";
let store: PlannerStore;

function actions(): SummaryActions {
  const outcome = async () => ({ ok: true as const, objectives: await store.listObjectives(), keyResults: await store.listKeyResults() });
  const wrap = <A,>(f: (a: A) => Promise<{ ok: boolean; error?: unknown }>) => async (a: A) => {
    const r = await f(a);
    return r.ok ? outcome() : { ok: false as const, message: "Could not save that change." };
  };
  return {
    createObjective: wrap((i) => store.createObjective(i)),
    updateObjective: wrap(({ id, ...p }: { id: string; title?: string; parent_id?: string | null; kind?: "committed" | "aspirational" }) => store.updateObjective(id, p)),
    deleteObjective: wrap((id: string) => store.deleteObjective(id)),
    createKeyResult: wrap((i) => store.createKeyResult(i)),
    updateKeyResult: wrap(({ id, ...p }: { id: string; current?: number }) => store.updateKeyResult(id, p)),
    deleteKeyResult: wrap((id: string) => store.deleteKeyResult(id)),
  };
}

async function view() {
  const [weeks, items, snapshots, objectives, keyResults] = await Promise.all([
    store.listWeeks(), store.listItems(), store.listSnapshots(), store.listObjectives(), store.listKeyResults(),
  ]);
  return render(
    <SummaryView
      annual={annualSection(weeks, snapshots, items, TODAY)}
      quarter={quarterSection(weeks, snapshots, items, TODAY)}
      objectives={objectives}
      keyResults={keyResults}
      year="2026"
      quarterLabel="2026-Q4"
      actions={actions()}
    />,
  );
}

beforeEach(async () => {
  store = createMemoryStore();
  await store.startWeek("2026-11-08");
  for (const [title, slot, done] of [["a", "A1", true], ["b", "A2", false], ["c", "A3", false]] as const) {
    const r = await store.createItem({ title, org: slot === "A3" ? "personal" : "truda", sunday: "2026-11-08" });
    if (!r.ok) throw new Error("seed");
    await store.assignSlot("2026-11-08", slot, r.value.id);
    if (done) await store.updateItem(r.value.id, { status: "done" });
  }
});

describe("SummaryView", () => {
  it("shows year and quarter signal; a bar under 50% says off focus in text, not just color", async () => {
    await view();
    expect(screen.getByTestId("annual-signal")).toHaveTextContent("33%");
    expect(screen.getByTestId("quarter-signal")).toHaveTextContent("33%");
    expect(screen.getByRole("listitem", { name: "Q4: 33%, off focus" })).toHaveTextContent("Off focus");
    expect(screen.getByRole("listitem", { name: "Q1: no A items" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "Nov 8: 33%, off focus" })).toBeInTheDocument();
  });

  it("adds an annual and a quarterly objective that supports it", async () => {
    const user = userEvent.setup();
    await view();
    const form = screen.getByRole("form", { name: "New objective" });
    await user.selectOptions(within(form).getByLabelText("Level"), "annual");
    expect(within(form).getByLabelText("Period")).toHaveValue("2026");
    await user.type(within(form).getByLabelText("Objective"), "Raise seed");
    await user.click(within(form).getByRole("button", { name: "Add objective" }));
    expect(await screen.findByRole("article", { name: "Raise seed" })).toHaveTextContent("Committed · Annual 2026");

    await user.selectOptions(within(form).getByLabelText("Level"), "quarterly");
    await user.type(within(form).getByLabelText("Objective"), "Two pilots");
    await user.selectOptions(within(form).getByLabelText("Supports"), "Raise seed");
    await user.click(within(form).getByRole("button", { name: "Add objective" }));
    expect(await screen.findByRole("article", { name: "Two pilots" })).toHaveTextContent("Supports “Raise seed”");
  });

  it("editing a key result's current value updates its 0.0–1.0 score and the objective's", async () => {
    const o = await store.createObjective({ level: "quarterly", period: "2026-Q4", title: "Two pilots" });
    if (!o.ok) throw new Error();
    await store.createKeyResult({ objective_id: o.value.id, label: "Signed pilots", target: 2 });
    await view();
    const card = screen.getByRole("article", { name: "Two pilots" });
    expect(within(card).getByRole("progressbar", { name: "KR1 score" })).toHaveAttribute("aria-valuenow", "0");
    fireEvent.change(within(card).getByLabelText("Current value for KR1: Signed pilots"), { target: { value: "1" } });
    fireEvent.click(within(card).getByRole("button", { name: "Update" }));
    await waitFor(() => expect(within(card).getByRole("progressbar", { name: "KR1 score" })).toHaveAttribute("aria-valuenow", "0.5"));
    expect(within(card).getByRole("progressbar", { name: "Two pilots score" })).toHaveAttribute("aria-valuetext", "0.5, Progress, short of target");
    expect(within(card).getByRole("listitem", { name: "KR1: Signed pilots" })).toHaveTextContent("1 of 2");
  });

  it("adds a key result and deletes an objective after confirming", async () => {
    const user = userEvent.setup();
    const o = await store.createObjective({ level: "annual", period: "2026", title: "Raise" });
    if (!o.ok) throw new Error();
    await view();
    const card = screen.getByRole("article", { name: "Raise" });
    await user.click(within(card).getByRole("button", { name: "Add key result to Raise" }));
    await user.type(within(card).getByLabelText("Key result"), "Committed $");
    await user.type(within(card).getByLabelText("Target"), "2000000");
    await user.click(within(card).getByRole("button", { name: "Add key result" }));
    expect(await within(card).findByRole("listitem", { name: "KR1: Committed $" })).toHaveTextContent("0 of 2,000,000");
    await user.click(within(card).getByRole("button", { name: "Delete objective: Raise" }));
    await user.click(within(card).getByRole("button", { name: "Delete it and its key results" }));
    await waitFor(() => expect(screen.queryByRole("article", { name: "Raise" })).not.toBeInTheDocument());
    expect(await store.listKeyResults()).toEqual([]);
  });

  it("leads with KPIs: this week, the quarter and the year", async () => {
    const [weeks, items, snapshots] = await Promise.all([store.listWeeks(), store.listItems(), store.listSnapshots()]);
    render(
      <SummaryView
        annual={annualSection(weeks, snapshots, items, TODAY)}
        quarter={quarterSection(weeks, snapshots, items, TODAY)}
        week={{ done: 1, total: 3, pct: 100 / 3, offFocus: true }}
        objectives={[]}
        keyResults={[]}
        year="2026"
        quarterLabel="2026-Q4"
        actions={actions()}
      />,
    );
    const kpis = screen.getByRole("region", { name: "KPIs" });
    expect(within(kpis).getByRole("group", { name: "Signal This week" })).toHaveTextContent("33%Off focus");
    expect(within(kpis).getByTestId("quarter-kpi-signal")).toHaveTextContent("33%");
    expect(screen.getByRole("heading", { name: "2026 Q4 OKRs" })).toBeInTheDocument();
  });

  it("scores in bands with words, shows the kind's expectation, and nudges toward 3–5 key results", async () => {
    const o = await store.createObjective({ level: "quarterly", period: "2026-Q4", title: "Moonshot", kind: "aspirational" });
    if (!o.ok) throw new Error();
    await store.createKeyResult({ objective_id: o.value.id, label: "Pilots", target: 10, current: 8 });
    await store.createKeyResult({ objective_id: o.value.id, label: "Revenue", target: 10, current: 6 });
    await view();
    const card = screen.getByRole("article", { name: "Moonshot" });
    expect(card).toHaveTextContent("Aspirational · 2026 Q4");
    expect(within(card).getByLabelText("Moonshot score 0.7, On track")).toBeInTheDocument();
    expect(within(card).getByLabelText("KR2 score 0.6, Progress, short of target")).toBeInTheDocument();
    expect(card).toHaveTextContent("Aspirational target of 0.7 met.");
    expect(card).toHaveTextContent("Add 1 more: 3–5 key results");
  });

  it("changes an objective's kind from committed to aspirational", async () => {
    const user = userEvent.setup();
    const o = await store.createObjective({ level: "annual", period: "2026", title: "Raise" });
    if (!o.ok) throw new Error();
    await view();
    const card = screen.getByRole("article", { name: "Raise" });
    await user.click(within(card).getByRole("button", { name: "Edit objective: Raise" }));
    await user.selectOptions(within(card).getByLabelText("Kind"), "aspirational");
    await user.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(card).toHaveTextContent("Aspirational · Annual 2026"));
    expect((await store.listObjectives())[0]!.kind).toBe("aspirational");
  });
});
