import { vi } from "vitest";
import type { Item } from "@planner/domain/types";
import type { PlannerStore } from "@planner/domain/store/planner-store";
import { submitQuickAdd } from "./submit";

const TODAY = "2026-11-12"; // Thursday; week of 2026-11-08

function fakeStore(overrides: Partial<Record<keyof PlannerStore, unknown>> = {}) {
  const store = {
    createItem: vi.fn().mockResolvedValue({ ok: true, value: { id: "i1" } as Item }),
    startWeek: vi.fn().mockResolvedValue({ ok: true, value: {} }),
    assignSlot: vi.fn().mockResolvedValue({ ok: true, value: {} }),
    deleteItem: vi.fn().mockResolvedValue({ ok: true, value: undefined }),
    ...overrides,
  };
  return store as unknown as PlannerStore & typeof store;
}

describe("submitQuickAdd", () => {
  it("creates the item with parsed fields and the default org", async () => {
    const store = fakeStore();
    const out = await submitQuickAdd(store, { input: "Call Sam tomorrow", defaultOrg: "arena" }, TODAY);
    expect(out).toEqual({ ok: true, itemId: "i1" });
    expect(store.createItem).toHaveBeenCalledWith({
      title: "Call Sam",
      org: "arena",
      due_date: "2026-11-13",
      sunday: "2026-11-08", // joins this week's Weekly Focus straight away
    });
    expect(store.startWeek).toHaveBeenCalledWith("2026-11-08");
    expect(store.assignSlot).not.toHaveBeenCalled();
  });

  it("assigns the slot in the current week", async () => {
    const store = fakeStore();
    await submitQuickAdd(store, { input: "Ship #theorem !a1", defaultOrg: "personal" }, TODAY);
    expect(store.startWeek).toHaveBeenCalledWith("2026-11-08");
    expect(store.assignSlot).toHaveBeenCalledWith("2026-11-08", "A1", "i1");
  });

  it("returns parse errors without touching the store", async () => {
    const store = fakeStore();
    const out = await submitQuickAdd(store, { input: "x #nope", defaultOrg: "personal" }, TODAY);
    expect(out).toMatchObject({ ok: false, errors: [{ code: "unknown_org" }] });
    expect(store.createItem).not.toHaveBeenCalled();
  });

  it("rejects malformed input at the boundary", async () => {
    const store = fakeStore();
    const out = await submitQuickAdd(store, { input: 5, defaultOrg: "nope" }, TODAY);
    expect(out).toMatchObject({ ok: false, storeError: { code: "invalid" } });
    expect(store.createItem).not.toHaveBeenCalled();
  });

  it("removes the item when the slot is refused", async () => {
    const store = fakeStore({
      assignSlot: vi.fn().mockResolvedValue({ ok: false, error: { code: "invalid", message: "no" } }),
    });
    const out = await submitQuickAdd(store, { input: "x !a1 #truda", defaultOrg: "personal" }, TODAY);
    expect(out).toMatchObject({ ok: false, storeError: { code: "invalid" } });
    expect(store.deleteItem).toHaveBeenCalledWith("i1");
  });
});
