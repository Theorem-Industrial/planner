import { describe, expect, it } from "vitest";
import { ORG_IDS, ORGS, getOrg, isOrgId, orgKind, orgsOfKind } from "./orgs";

describe("orgs", () => {
  it("lists the four orgs from §1 in order", () => {
    expect(ORG_IDS).toEqual(["truda", "theorem", "arena", "personal"]);
    expect(ORGS.map((o) => o.label)).toEqual(["Truda", "Theorem", "Arena", "Personal"]);
  });
  it("has the right kinds", () => {
    expect(orgKind("truda")).toBe("business");
    expect(orgKind("theorem")).toBe("business");
    expect(orgKind("arena")).toBe("business");
    expect(orgKind("personal")).toBe("personal");
    expect(orgsOfKind("business")).toEqual(["truda", "theorem", "arena"]);
    expect(orgsOfKind("personal")).toEqual(["personal"]);
  });
  it("recognises org ids", () => {
    expect(isOrgId("arena")).toBe(true);
    expect(isOrgId("Arena")).toBe(false);
    expect(isOrgId("work")).toBe(false);
  });
  it("looks up an org", () => {
    expect(getOrg("theorem")).toEqual({ id: "theorem", label: "Theorem", kind: "business" });
  });
});
