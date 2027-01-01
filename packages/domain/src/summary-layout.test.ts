import { DEFAULT_SUMMARY_LAYOUT, moveColumn, normalizeLayout, toggleColumn } from "./summary-layout";

describe("summary layout", () => {
  it("drops unknown and repeated orgs and adds missing ones at the end", () => {
    expect(normalizeLayout({ order: ["personal", "nope", "personal"], minimized: ["arena", "arena", "x"] })).toEqual({
      order: ["personal", "truda", "theorem", "arena"],
      minimized: ["arena"],
    });
  });
  it("moves a column before or after another", () => {
    const d = DEFAULT_SUMMARY_LAYOUT;
    expect(moveColumn(d, "personal", { id: "truda", side: "before" }).order).toEqual(["personal", "truda", "theorem", "arena"]);
    expect(moveColumn(d, "truda", { id: "arena", side: "after" }).order).toEqual(["theorem", "arena", "truda", "personal"]);
    expect(moveColumn(d, "truda", null).order.at(-1)).toBe("truda");
  });
  it("minimizes and expands", () => {
    const m = toggleColumn(DEFAULT_SUMMARY_LAYOUT, "truda");
    expect(m.minimized).toEqual(["theorem", "truda"]);
    expect(toggleColumn(m, "truda").minimized).toEqual(["theorem"]);
  });
});
