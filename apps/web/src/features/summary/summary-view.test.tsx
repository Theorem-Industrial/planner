import { render, screen, waitFor, within } from "@testing-library/react";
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
  createKpiAction: vi.fn(),
  updateKpiAction: vi.fn(),
  deleteKpiAction: vi.fn(),
  moveObjectiveAction: vi.fn(),
  moveKeyResultAction: vi.fn(),
  moveKpiAction: vi.fn(),
  saveLayoutAction: vi.fn(),
}));

const TODAY = "2026-11-12";
let store: PlannerStore;

function actions(): SummaryActions {
  const wrap = <A,>(f: (a: A) => Promise<{ ok: boolean }>) => async (a: A) => {
    const r = await f(a);
    if (!r.ok) return { ok: false as const, message: "Could not save that change." };
    return { ok: true as const, objectives: await store.listObjectives(), keyResults: await store.listKeyResults(), kpis: await store.listKpis() };
  };
  return {
    createObjective: wrap((i) => store.createObjective(i)),
    updateObjective: wrap(({ id, ...p }) => store.updateObjective(id, p)),
    deleteObjective: wrap((id) => store.deleteObjective(id)),
    createKeyResult: wrap((i) => store.createKeyResult(i)),
    updateKeyResult: wrap(({ id, ...p }) => store.updateKeyResult(id, p)),
    deleteKeyResult: wrap((id) => store.deleteKeyResult(id)),
    createKpi: wrap((i) => store.createKpi(i)),
    updateKpi: wrap(({ id, ...p }) => store.updateKpi(id, p)),
    deleteKpi: wrap((id) => store.deleteKpi(id)),
    moveObjective: wrap(({ id, ...to }) => store.moveObjective(id, to)),
    moveKeyResult: wrap(({ id, ...to }) => store.moveKeyResult(id, to)),
    saveLayout: async (l) => {
      const r = await store.saveSummaryLayout(l);
      return r.ok ? { ok: true } : { ok: false, message: "Could not save that change." };
    },
    moveKpi: wrap(({ id, ...to }) => store.moveKpi(id, to)),
  };
}

async function view() {
  const [weeks, items, snapshots, objectives, keyResults, kpis] = await Promise.all([
    store.listWeeks(), store.listItems(), store.listSnapshots(), store.listObjectives(), store.listKeyResults(), store.listKpis(),
  ]);
  return render(
    <SummaryView
      annual={annualSection(weeks, snapshots, items, TODAY)}
      quarter={quarterSection(weeks, snapshots, items, TODAY)}
      objectives={objectives}
      keyResults={keyResults}
      kpis={kpis}
      layout={await store.getSummaryLayout()}
      week={{ done: 1, total: 3, pct: 100 / 3, offFocus: true }}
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

/** An annual Truda objective with one key result. */
async function seedObjective(target = 2, steps: { text: string; done: boolean }[] = []) {
  const o = await store.createObjective({ level: "annual", period: "2026", title: "Ship it" });
  if (!o.ok) throw new Error();
  const k = await store.createKeyResult({ objective_id: o.value.id, label: "Signed pilots", target, steps });
  if (!k.ok) throw new Error();
  return { objective: o.value, kr: k.value };
}

describe("SummaryView", () => {
  it("shows the week, quarter and year signal in one strip; off focus is said in words", async () => {
    await view();
    const strip = screen.getByRole("region", { name: "Focus signal" });
    expect(within(strip).getByRole("group", { name: "Signal This week" })).toHaveTextContent("33%Off focus");
    expect(within(strip).getByTestId("quarter-signal")).toHaveTextContent("33%");
    expect(within(strip).getByTestId("annual-signal")).toHaveTextContent("33%");
    expect(screen.getByRole("listitem", { name: "Q4: 33%, off focus" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "Q1: no A items" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "Nov 8: 33%, off focus" })).toBeInTheDocument();
  });

  it("puts each org's objectives in its own column; Theorem starts minimized", async () => {
    const user = userEvent.setup();
    await seedObjective();
    await store.createObjective({ org: "personal", level: "annual", period: "2026", title: "Feel strong" });
    await view();
    expect(within(screen.getByRole("region", { name: "Truda" })).getByRole("article", { name: "Ship it" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Personal" })).getByRole("article", { name: "Feel strong" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Arena" })).toHaveTextContent("No objectives for 2026 yet.");
    expect(screen.queryByRole("button", { name: "Add Theorem objective" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Expand Theorem" }));
    expect(screen.getByRole("button", { name: "Add Theorem objective" })).toBeInTheDocument();
  });

  it("adds an annual objective, then a quarterly one that supports it, in the period on screen", async () => {
    const user = userEvent.setup();
    await view();
    await user.click(screen.getByRole("button", { name: "Add Arena objective" }));
    let form = screen.getByRole("form", { name: "New Arena objective" });
    await user.type(within(form).getByLabelText("Objective"), "Help founders");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("article", { name: "Help founders" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "2026 Q4, this quarter" }));
    expect(screen.queryByRole("article", { name: "Help founders" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add Arena objective" }));
    form = screen.getByRole("form", { name: "New Arena objective" });
    await user.type(within(form).getByLabelText("Objective"), "First cohort");
    await user.selectOptions(within(form).getByLabelText("Supports"), "Help founders");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("article", { name: "First cohort" })).toHaveTextContent("Supports “Help founders”");
    expect((await store.listObjectives()).map((o) => [o.org, o.level, o.period])).toEqual([["arena", "annual", "2026"], ["arena", "quarterly", "2026-Q4"]]);
  });

  it("clicking a key result edits it in place; the score follows and is grey until there is progress", async () => {
    const user = userEvent.setup();
    await seedObjective();
    await view();
    const card = screen.getByRole("article", { name: "Ship it" });
    expect(within(card).getByLabelText("KR1 score 0.0, Not started")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Edit KR1: Signed pilots" }));
    const form = within(card).getByRole("form", { name: "Edit KR1" });
    await user.clear(within(form).getByLabelText("Current"));
    await user.type(within(form).getByLabelText("Current"), "1");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(card).findByLabelText("KR1 score 0.5, Progress, short of target")).toBeInTheDocument();
    expect(within(card).getByLabelText("Ship it score 0.5, Progress, short of target")).toBeInTheDocument();
    expect(within(card).getByRole("listitem", { name: "KR1: Signed pilots" })).toHaveTextContent("1 / 2");
  });

  it("rejects a blank current value and keeps the form open", async () => {
    const user = userEvent.setup();
    await seedObjective();
    await view();
    await user.click(screen.getByRole("button", { name: "Edit KR1: Signed pilots" }));
    await user.clear(screen.getByLabelText("Current"));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a number");
    expect(screen.getByRole("form", { name: "Edit KR1" })).toBeInTheDocument();
  });

  it("checks off a step without changing the score, and editing the list keeps what is done", async () => {
    const user = userEvent.setup();
    await seedObjective(1, [{ text: "Draft", done: false }, { text: "Sign", done: false }]);
    await view();
    await user.click(screen.getByRole("checkbox", { name: "Draft" }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Draft" })).toBeChecked());
    expect(screen.getByLabelText("KR1 score 0.0, Not started")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit KR1: Signed pilots" }));
    await user.type(screen.getByLabelText("Steps, one per line"), "\nInvoice");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("checkbox", { name: "Invoice" })).not.toBeChecked();
    expect((await store.listKeyResults())[0]!.steps).toEqual([{ text: "Draft", done: true }, { text: "Sign", done: false }, { text: "Invoice", done: false }]);
  });

  it("adds a key result with a compact number and deletes the objective after confirming", async () => {
    const user = userEvent.setup();
    await store.createObjective({ level: "annual", period: "2026", title: "Raise" });
    await view();
    const card = screen.getByRole("article", { name: "Raise" });
    await user.click(within(card).getByRole("button", { name: "Add key result to Raise" }));
    await user.type(within(card).getByLabelText("Key result"), "Committed $");
    await user.type(within(card).getByLabelText("Target"), "2000000");
    await user.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByRole("listitem", { name: "KR1: Committed $" })).toHaveTextContent("0 / 2M");
    await user.click(within(card).getByRole("button", { name: "Edit objective: Raise" }));
    await user.click(within(card).getByRole("button", { name: "Delete" }));
    await user.click(within(card).getByRole("button", { name: /^Confirm/ }));
    await waitFor(() => expect(screen.queryByRole("article", { name: "Raise" })).not.toBeInTheDocument());
    expect(await store.listKeyResults()).toEqual([]);
  });

  it("moves an objective to another column and changes its kind", async () => {
    const user = userEvent.setup();
    await seedObjective();
    await view();
    await user.click(screen.getByRole("button", { name: "Edit objective: Ship it" }));
    await user.selectOptions(screen.getByLabelText("Column"), "arena");
    await user.selectOptions(screen.getByLabelText("Kind"), "aspirational");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await within(screen.getByRole("region", { name: "Arena" })).findByRole("article", { name: "Ship it" })).toHaveTextContent("Aspirational, 0.7 is a win");
  });

  it("adds a KPI, then records a reading against its target", async () => {
    const user = userEvent.setup();
    await view();
    const truda = screen.getByRole("region", { name: "Truda" });
    await user.click(within(truda).getByRole("button", { name: "Add Truda KPI" }));
    await user.type(within(truda).getByLabelText("KPI"), "Net burn");
    await user.type(within(truda).getByLabelText("Target"), "70000");
    await user.selectOptions(within(truda).getByLabelText("Unit"), "usd");
    await user.selectOptions(within(truda).getByLabelText("Better when"), "lower");
    await user.click(within(truda).getByRole("button", { name: "Save" }));
    await user.click(await within(truda).findByRole("button", { name: "Edit KPI Net burn: – against at most $70K" }));
    await user.type(within(truda).getByLabelText("Current"), "60000");
    await user.click(within(truda).getByRole("button", { name: "Save" }));
    expect(await within(truda).findByRole("button", { name: "Edit KPI Net burn: $60K against at most $70K, On track" })).toBeInTheDocument();
  });

  it("keeps other years' objectives behind a disclosure", async () => {
    await store.createObjective({ level: "annual", period: "2025", title: "Old goal" });
    await view();
    expect(screen.getByText("Other years (1)")).toBeInTheDocument();
  });
});

describe("Summary drag and drop", () => {
  async function seed() {
    const ids: string[] = [];
    for (const [org, title] of [["truda", "First"], ["truda", "Second"], ["arena", "Third"]] as const) {
      const o = await store.createObjective({ org, level: "annual", period: "2026", title });
      if (!o.ok) throw new Error("seed");
      ids.push(o.value.id);
    }
    for (const label of ["One", "Two"]) await store.createKeyResult({ objective_id: ids[0]!, label, target: 2, current: 1 });
    await store.createKpi({ org: "truda", label: "Alpha" });
    await store.createKpi({ org: "truda", label: "Beta" });
  }
  const pick = async (user: ReturnType<typeof userEvent.setup>, name: string, keys: string) => {
    screen.getByRole("button", { name: `Pick up ${name}` }).focus();
    await user.keyboard(" ");
    await user.keyboard(keys);
    await user.keyboard(" ");
  };
  const order = (region: string) => within(screen.getByRole("region", { name: region })).getAllByRole("article").map((a) => a.getAttribute("aria-label"));

  it("reorders objectives and moves one to another column", async () => {
    const user = userEvent.setup();
    await seed();
    await view();
    await pick(user, "First", "{ArrowDown}");
    await waitFor(() => expect(order("Truda")).toEqual(["Second", "First"]));
    await pick(user, "First", "{ArrowDown}{ArrowDown}{ArrowDown}"); // past the Truda and Theorem columns, onto Third
    await waitFor(() => expect(order("Arena")).toEqual(["First", "Third"]));
    await waitFor(async () => expect((await store.listObjectives()).map((o) => `${o.title}:${o.org}`)).toEqual(["Second:truda", "First:arena", "Third:arena"]));
  });

  it("reorders key results and moves one to another objective with its progress", async () => {
    const user = userEvent.setup();
    await seed();
    await view();
    await pick(user, "Two", "{ArrowUp}");
    await waitFor(async () => expect((await store.listKeyResults()).map((k) => k.label)).toEqual(["Two", "One"]));
    await pick(user, "One", "{ArrowDown}{ArrowDown}"); // First itself, then Second
    await waitFor(() => expect(within(screen.getByRole("article", { name: "Second" })).getByText("One")).toBeInTheDocument());
    await waitFor(async () => expect((await store.listKeyResults()).find((k) => k.label === "One")).toMatchObject({ current: 1, target: 2 }));
  });

  it("moves a KPI to an empty column", async () => {
    const user = userEvent.setup();
    await seed();
    await view();
    await pick(user, "Alpha", "{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}"); // Beta, Truda, Theorem, Arena
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Arena KPIs" })).getByText("Alpha")).toBeInTheDocument());
  });

  it("puts things back when the move does not save", async () => {
    const user = userEvent.setup();
    await seed();
    await view();
    vi.spyOn(store, "moveObjective").mockResolvedValue({ ok: false, error: { code: "invalid", message: "no" } });
    await pick(user, "First", "{ArrowDown}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save");
    expect(order("Truda")).toEqual(["First", "Second"]);
  });
});

describe("Summary columns", () => {
  const columns = () => screen.getAllByRole("region").map((r) => r.getAttribute("aria-label")).filter((l) => l !== "Focus signal");

  it("reorders columns and remembers it", async () => {
    const user = userEvent.setup();
    const { unmount } = await view();
    expect(columns()).toEqual(["Truda", "Theorem", "Arena", "Personal"]);
    screen.getByRole("button", { name: "Pick up Personal column" }).focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}");
    await user.keyboard(" ");
    await waitFor(() => expect(columns()).toEqual(["Personal", "Truda", "Theorem", "Arena"]));
    unmount();
    await view();
    expect(columns()).toEqual(["Personal", "Truda", "Theorem", "Arena"]);
  });

  it("minimizes and expands a column and remembers it", async () => {
    const user = userEvent.setup();
    const { unmount } = await view();
    await user.click(screen.getByRole("button", { name: "Minimize Arena" }));
    expect(screen.queryByRole("button", { name: "Add Arena objective" })).not.toBeInTheDocument();
    unmount();
    await view();
    await user.click(screen.getByRole("button", { name: "Expand Arena" }));
    expect(screen.getByRole("button", { name: "Add Arena objective" })).toBeInTheDocument();
  });

  it("puts the layout back when it does not save", async () => {
    const user = userEvent.setup();
    await view();
    vi.spyOn(store, "saveSummaryLayout").mockResolvedValue({ ok: false, error: { code: "invalid", message: "no" } });
    await user.click(screen.getByRole("button", { name: "Minimize Truda" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save");
    expect(screen.getByRole("button", { name: "Minimize Truda" })).toBeInTheDocument();
  });
});
