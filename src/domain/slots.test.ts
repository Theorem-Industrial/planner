import { describe, expect, it } from "vitest";
import {
  assignSlot,
  checkSlot,
  clearSlot,
  focusAreaFor,
  occupantOf,
  priorityFor,
  requiredOrgKind,
  slotOf,
  slotsForFocusArea,
  type SlotResult,
  type WeekSlotState,
} from "./slots";
import { SLOTS, type Connection, type Item, type Slot, type SlotAssignment } from "./types";
import type { OrgId } from "./orgs";

const MONDAY = "2026-11-09";
const NEXT_MONDAY = "2026-11-16";
const TS = "2026-11-09T09:00:00.000Z";

function item(id: string, org: OrgId, extra: Partial<Item> = {}): Item {
  return {
    id,
    title: id,
    notes: "",
    org,
    priority: "C",
    target_date: null,
    status: "open",
    move_count: 0,
    created_at: TS,
    updated_at: TS,
    completed_at: null,
    ...extra,
  };
}

function conn(id: string): Connection {
  return { id, name: id, org: "truda", note: "", done: false };
}

function at(slot: Slot, id: string, extra: Partial<SlotAssignment> = {}): SlotAssignment {
  return { monday: MONDAY, slot, item_id: id, carried: false, ...extra };
}

const ITEMS: Item[] = [
  item("biz1", "truda"),
  item("biz2", "theorem"),
  item("biz3", "arena"),
  item("me1", "personal"),
  item("me2", "personal"),
  item("done1", "truda", { status: "done", completed_at: TS }),
  item("dropped1", "personal", { status: "dropped" }),
];
const CONNECTIONS: Connection[] = [conn("c1"), conn("c2")];

function state(assignments: SlotAssignment[] = [], items: Item[] = ITEMS): WeekSlotState {
  return { monday: MONDAY, assignments, items, connections: CONNECTIONS };
}

/** Narrow a result to its value, failing the test if it's an error. */
function value(r: SlotResult) {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.error)}`);
  return r.value;
}

function slotsOf(assignments: SlotAssignment[]) {
  return Object.fromEntries(
    assignments.filter((a) => a.monday === MONDAY).map((a) => [a.slot, a.item_id]),
  );
}

describe("slot classification", () => {
  it("A1–A2 need business, A3–A4 need personal, B slots have no org rule", () => {
    expect(requiredOrgKind("A1")).toBe("business");
    expect(requiredOrgKind("A2")).toBe("business");
    expect(requiredOrgKind("A3")).toBe("personal");
    expect(requiredOrgKind("A4")).toBe("personal");
    expect(requiredOrgKind("B1")).toBeNull();
    expect(requiredOrgKind("B12")).toBeNull();
  });

  it("maps B1–B9 to focus areas F1–F3, three each", () => {
    expect(["B1", "B2", "B3"].map((s) => focusAreaFor(s as Slot))).toEqual([1, 1, 1]);
    expect(["B4", "B5", "B6"].map((s) => focusAreaFor(s as Slot))).toEqual([2, 2, 2]);
    expect(["B7", "B8", "B9"].map((s) => focusAreaFor(s as Slot))).toEqual([3, 3, 3]);
    expect(focusAreaFor("A1")).toBeNull();
    expect(focusAreaFor("B10")).toBeNull();
    expect(slotsForFocusArea(1)).toEqual(["B1", "B2", "B3"]);
    expect(slotsForFocusArea(2)).toEqual(["B4", "B5", "B6"]);
    expect(slotsForFocusArea(3)).toEqual(["B7", "B8", "B9"]);
  });
});

describe("priorityFor", () => {
  it("follows the slot: A → A, B → B, none → C", () => {
    for (const s of SLOTS) expect(priorityFor(s)).toBe(s.startsWith("A") ? "A" : "B");
    expect(priorityFor(null)).toBe("C");
    expect(priorityFor(undefined)).toBe("C");
  });
});

describe("assignSlot", () => {
  it("assigns a business item to A1 and makes it A", () => {
    const v = value(assignSlot(state(), "A1", "biz1"));
    expect(v.assignments).toEqual([at("A1", "biz1")]);
    expect(v.priorityChanges).toEqual([{ item_id: "biz1", from: "C", to: "A" }]);
    expect(v.displaced).toBeNull();
    expect(v.movedFrom).toBeNull();
  });

  it("assigns a personal item to A3 and an item to a focus slot", () => {
    expect(value(assignSlot(state(), "A4", "me1")).priorityChanges).toEqual([
      { item_id: "me1", from: "C", to: "A" },
    ]);
    expect(value(assignSlot(state(), "B5", "me1")).priorityChanges).toEqual([
      { item_id: "me1", from: "C", to: "B" },
    ]);
  });

  it("allows any org in B1–B9", () => {
    expect(assignSlot(state(), "B1", "biz1").ok).toBe(true);
    expect(assignSlot(state(), "B9", "me1").ok).toBe(true);
  });

  it("rejects a personal item in A1–A2", () => {
    for (const s of ["A1", "A2"] as const) {
      expect(assignSlot(state(), s, "me1")).toEqual({
        ok: false,
        error: { code: "wrong_org_kind", slot: s, item_id: "me1", required: "business", actual: "personal" },
      });
    }
  });

  it("rejects a business item in A3–A4", () => {
    for (const s of ["A3", "A4"] as const) {
      expect(assignSlot(state(), s, "biz2")).toEqual({
        ok: false,
        error: { code: "wrong_org_kind", slot: s, item_id: "biz2", required: "personal", actual: "business" },
      });
    }
  });

  it("accepts connections in B10–B14 without changing any priority", () => {
    const v = value(assignSlot(state(), "B12", "c1"));
    expect(v.assignments).toEqual([at("B12", "c1")]);
    expect(v.priorityChanges).toEqual([]);
  });

  it("rejects an item in a connection slot", () => {
    expect(assignSlot(state(), "B10", "biz1")).toEqual({
      ok: false,
      error: { code: "connection_slot_needs_connection", slot: "B10", item_id: "biz1" },
    });
  });

  it("rejects a connection in an A or focus slot", () => {
    for (const s of ["A1", "A3", "B1", "B9"] as const) {
      expect(assignSlot(state(), s, "c1")).toEqual({
        ok: false,
        error: { code: "item_slot_needs_item", slot: s, connection_id: "c1" },
      });
    }
  });

  it("rejects unknown ids", () => {
    expect(assignSlot(state(), "A1", "nope")).toEqual({ ok: false, error: { code: "not_found", id: "nope" } });
    expect(assignSlot(state(), "B11", "nope")).toEqual({ ok: false, error: { code: "not_found", id: "nope" } });
  });

  it("rejects done and dropped items", () => {
    expect(assignSlot(state(), "A1", "done1")).toEqual({
      ok: false,
      error: { code: "item_not_open", item_id: "done1", status: "done" },
    });
    expect(assignSlot(state(), "B2", "dropped1")).toEqual({
      ok: false,
      error: { code: "item_not_open", item_id: "dropped1", status: "dropped" },
    });
  });

  it("does not change the input on a rule violation", () => {
    const s = state([at("A1", "biz1")]);
    const before = structuredClone(s);
    assignSlot(s, "A1", "me1");
    expect(s).toEqual(before);
  });

  it("does not mutate the input on success", () => {
    const s = state([at("A1", "biz1"), at("B1", "biz2")]);
    const before = structuredClone(s);
    value(assignSlot(s, "A1", "biz2"));
    expect(s).toEqual(before);
  });

  describe("one slot per item per week", () => {
    it("moves an item from A to B and the item becomes B", () => {
      const items = ITEMS.map((i) => (i.id === "biz1" ? { ...i, priority: "A" as const } : i));
      const v = value(assignSlot(state([at("A1", "biz1")], items), "B4", "biz1"));
      expect(slotsOf(v.assignments)).toEqual({ B4: "biz1" });
      expect(v.movedFrom).toBe("A1");
      expect(v.displaced).toBeNull();
      expect(v.priorityChanges).toEqual([{ item_id: "biz1", from: "A", to: "B" }]);
    });

    it("moves an item between A slots with no priority change", () => {
      const items = ITEMS.map((i) => (i.id === "biz1" ? { ...i, priority: "A" as const } : i));
      const v = value(assignSlot(state([at("A1", "biz1")], items), "A2", "biz1"));
      expect(slotsOf(v.assignments)).toEqual({ A2: "biz1" });
      expect(v.movedFrom).toBe("A1");
      expect(v.priorityChanges).toEqual([]);
    });

    it("moves a connection between connection slots", () => {
      const v = value(assignSlot(state([at("B10", "c1")]), "B14", "c1"));
      expect(slotsOf(v.assignments)).toEqual({ B14: "c1" });
      expect(v.movedFrom).toBe("B10");
    });

    it("treats re-assigning to the same slot as a no-op and keeps `carried`", () => {
      const items = ITEMS.map((i) => (i.id === "biz1" ? { ...i, priority: "A" as const } : i));
      const s = state([at("A1", "biz1", { carried: true })], items);
      const v = value(assignSlot(s, "A1", "biz1"));
      expect(v.assignments).toEqual([at("A1", "biz1", { carried: true })]);
      expect(v.priorityChanges).toEqual([]);
      expect(v.movedFrom).toBeNull();
      expect(v.displaced).toBeNull();
    });

    it("marks a moved carried item as no longer carried", () => {
      const v = value(assignSlot(state([at("A1", "biz1", { carried: true })]), "A2", "biz1"));
      expect(v.assignments).toEqual([at("A2", "biz1", { carried: false })]);
    });

    it("leaves other weeks alone", () => {
      const other = { monday: NEXT_MONDAY, slot: "A1" as const, item_id: "biz1", carried: true };
      const v = value(assignSlot(state([other, at("A1", "biz2")]), "A2", "biz1"));
      expect(v.assignments).toContainEqual(other);
      expect(v.movedFrom).toBeNull();
      expect(slotsOf(v.assignments)).toEqual({ A1: "biz2", A2: "biz1" });
    });
  });

  describe("displacement", () => {
    it("displacing from an A slot drops the old item to C (not B)", () => {
      const items = ITEMS.map((i) => (i.id === "biz1" ? { ...i, priority: "A" as const } : i));
      const v = value(assignSlot(state([at("A1", "biz1")], items), "A1", "biz2"));
      expect(slotsOf(v.assignments)).toEqual({ A1: "biz2" });
      expect(v.displaced).toBe("biz1");
      expect(v.priorityChanges).toEqual([
        { item_id: "biz1", from: "A", to: "C" },
        { item_id: "biz2", from: "C", to: "A" },
      ]);
    });

    it("displacing from a B slot drops the old item to C", () => {
      const items = ITEMS.map((i) => (i.id === "me1" ? { ...i, priority: "B" as const } : i));
      const v = value(assignSlot(state([at("B7", "me1")], items), "B7", "biz3"));
      expect(slotsOf(v.assignments)).toEqual({ B7: "biz3" });
      expect(v.displaced).toBe("me1");
      expect(v.priorityChanges).toEqual([
        { item_id: "me1", from: "B", to: "C" },
        { item_id: "biz3", from: "C", to: "B" },
      ]);
    });

    it("moving into an occupied slot vacates the old slot and displaces to C", () => {
      const items = ITEMS.map((i) =>
        i.id === "biz1" || i.id === "biz2" ? { ...i, priority: "A" as const } : i,
      );
      const v = value(assignSlot(state([at("A1", "biz1"), at("A2", "biz2")], items), "A1", "biz2"));
      expect(slotsOf(v.assignments)).toEqual({ A1: "biz2" });
      expect(v.movedFrom).toBe("A2");
      expect(v.displaced).toBe("biz1");
      expect(v.priorityChanges).toEqual([{ item_id: "biz1", from: "A", to: "C" }]);
    });

    it("displacing a connection removes it with no priority change", () => {
      const v = value(assignSlot(state([at("B10", "c1")]), "B10", "c2"));
      expect(slotsOf(v.assignments)).toEqual({ B10: "c2" });
      expect(v.displaced).toBe("c1");
      expect(v.priorityChanges).toEqual([]);
    });
  });
});

describe("clearSlot", () => {
  it("clearing an A slot makes the item C", () => {
    const items = ITEMS.map((i) => (i.id === "me1" ? { ...i, priority: "A" as const } : i));
    const v = value(clearSlot(state([at("A3", "me1"), at("A1", "biz1")], items), "A3"));
    expect(slotsOf(v.assignments)).toEqual({ A1: "biz1" });
    expect(v.priorityChanges).toEqual([{ item_id: "me1", from: "A", to: "C" }]);
  });

  it("clearing a B slot makes the item C", () => {
    const items = ITEMS.map((i) => (i.id === "biz2" ? { ...i, priority: "B" as const } : i));
    const v = value(clearSlot(state([at("B3", "biz2")], items), "B3"));
    expect(v.assignments).toEqual([]);
    expect(v.priorityChanges).toEqual([{ item_id: "biz2", from: "B", to: "C" }]);
  });

  it("clears a carried assignment the same way", () => {
    const items = ITEMS.map((i) => (i.id === "biz1" ? { ...i, priority: "A" as const } : i));
    const v = value(clearSlot(state([at("A2", "biz1", { carried: true })], items), "A2"));
    expect(v.assignments).toEqual([]);
    expect(v.priorityChanges).toEqual([{ item_id: "biz1", from: "A", to: "C" }]);
  });

  it("clearing a connection slot changes no priority", () => {
    const v = value(clearSlot(state([at("B11", "c1")]), "B11"));
    expect(v.assignments).toEqual([]);
    expect(v.priorityChanges).toEqual([]);
  });

  it("clearing an empty slot succeeds and changes nothing", () => {
    const v = value(clearSlot(state([at("A1", "biz1")]), "A2"));
    expect(v.assignments).toEqual([at("A1", "biz1")]);
    expect(v.priorityChanges).toEqual([]);
  });

  it("only clears the given week", () => {
    const other = { monday: NEXT_MONDAY, slot: "A1" as const, item_id: "biz1", carried: true };
    const v = value(clearSlot(state([at("A1", "biz1"), other]), "A1"));
    expect(v.assignments).toEqual([other]);
  });
});

describe("lookups and checkSlot", () => {
  it("finds an id's slot and a slot's occupant this week", () => {
    const s = state([at("A1", "biz1"), { monday: NEXT_MONDAY, slot: "B1", item_id: "me1", carried: false }]);
    expect(slotOf(s, "biz1")).toBe("A1");
    expect(slotOf(s, "me1")).toBeNull();
    expect(occupantOf(s, "A1")).toBe("biz1");
    expect(occupantOf(s, "B1")).toBeNull();
  });

  it("checkSlot reports the same errors without changing anything", () => {
    expect(checkSlot(state(), "A1", "biz1")).toBeNull();
    expect(checkSlot(state(), "A1", "me1")?.code).toBe("wrong_org_kind");
    expect(checkSlot(state(), "B10", "biz1")?.code).toBe("connection_slot_needs_connection");
  });
});
