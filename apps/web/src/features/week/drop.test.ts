import { CLEAR_ZONE, dropToCommand, nextDropId, slotDropId } from "./drop";

describe("dropToCommand", () => {
  it("maps a drop on another slot to assign", () => {
    expect(dropToCommand({ activeSlot: "A1", activeId: "x", overId: slotDropId("B4") })).toEqual({
      type: "assign",
      slot: "B4",
      id: "x",
    });
  });
  it("maps a drop on the clear zone to clear of the source slot", () => {
    expect(dropToCommand({ activeSlot: "B2", activeId: "x", overId: CLEAR_ZONE })).toEqual({
      type: "clear",
      slot: "B2",
    });
  });
  it("ignores drops outside, on the own slot, or on unknown targets", () => {
    expect(dropToCommand({ activeSlot: "A1", activeId: "x", overId: null })).toBeNull();
    expect(dropToCommand({ activeSlot: "A1", activeId: "x", overId: undefined })).toBeNull();
    expect(dropToCommand({ activeSlot: "A1", activeId: "x", overId: slotDropId("A1") })).toBeNull();
    expect(dropToCommand({ activeSlot: "A1", activeId: "x", overId: "slot:Z9" })).toBeNull();
    expect(dropToCommand({ activeSlot: "A1", activeId: "x", overId: "other" })).toBeNull();
  });
});

describe("nextDropId", () => {
  const order = ["slot:A1", "slot:A2", CLEAR_ZONE];
  it("steps forward and back, clamped", () => {
    expect(nextDropId(order, "slot:A1", "ArrowDown")).toBe("slot:A2");
    expect(nextDropId(order, "slot:A2", "ArrowLeft")).toBe("slot:A1");
    expect(nextDropId(order, "slot:A1", "ArrowUp")).toBe("slot:A1");
    expect(nextDropId(order, CLEAR_ZONE, "ArrowRight")).toBe(CLEAR_ZONE);
  });
  it("ignores other keys and starts from an end when nothing is current", () => {
    expect(nextDropId(order, "slot:A1", "a")).toBeNull();
    expect(nextDropId(order, null, "ArrowDown")).toBe("slot:A1");
  });
});
