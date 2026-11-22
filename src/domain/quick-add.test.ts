import { describe, expect, it } from "vitest";
import { parseQuickAdd, type QuickAddError } from "./quick-add";

// 2026-11-12 is a Thursday.
const TODAY = "2026-11-12";

type Case = {
  name: string;
  input: string;
  title?: string;
  org?: string | null;
  priority?: string | null;
  slot?: string | null;
  date?: string | null;
  errors?: Partial<QuickAddError>[];
};

const cases: Case[] = [
  // plain
  { name: "title only", input: "Call the bank", title: "Call the bank", org: null, priority: null, slot: null, date: null, errors: [] },
  { name: "extra whitespace collapses", input: "  Call   the  bank ", title: "Call the bank" },
  { name: "trailing ! in a word stays in the title", input: "Ship it! #arena", title: "Ship it!", org: "arena", errors: [] },
  { name: "lone # and ! stay in the title", input: "a # b ! c", title: "a # b ! c", errors: [] },

  // orgs
  { name: "#truda", input: "Pay invoice #truda", title: "Pay invoice", org: "truda", errors: [] },
  { name: "#theorem", input: "#theorem Draft memo", title: "Draft memo", org: "theorem" },
  { name: "#arena", input: "Book venue #arena", org: "arena" },
  { name: "#personal", input: "Dentist #personal", org: "personal" },
  { name: "#ti alias", input: "Draft memo #ti", org: "theorem" },
  { name: "#me alias", input: "Run #me", org: "personal" },
  { name: "org is case-insensitive", input: "x #Truda", org: "truda", errors: [] },
  { name: "org in the middle", input: "Call #truda Sam", title: "Call Sam", org: "truda" },
  { name: "unknown org", input: "x #acme", title: "x", org: null, errors: [{ code: "unknown_org", token: "#acme" }] },
  { name: "second org is a duplicate", input: "x #truda #arena", org: "truda", errors: [{ code: "duplicate", field: "org" }] },

  // priority and slots
  { name: "!a", input: "x !a", priority: "A", slot: null, errors: [] },
  { name: "!b", input: "x !b", priority: "B", slot: null },
  { name: "!c", input: "x !c", priority: "C", slot: null },
  { name: "!A uppercase", input: "x !A", priority: "A" },
  { name: "!a1 business", input: "x #truda !a1", priority: "A", slot: "A1", errors: [] },
  { name: "!a2 business", input: "x #theorem !a2", slot: "A2", errors: [] },
  { name: "!a3 personal", input: "x #personal !a3", priority: "A", slot: "A3", errors: [] },
  { name: "!a4 via #me", input: "x #me !a4", slot: "A4", errors: [] },
  { name: "!b4 gives priority B", input: "x !b4", priority: "B", slot: "B4", errors: [] },
  { name: "!b9 any org", input: "x #personal !b9", priority: "B", slot: "B9", errors: [] },
  { name: "slot without org is fine", input: "x !a1", slot: "A1", org: null, errors: [] },
  { name: "!a5 is a bad slot", input: "x !a5", slot: null, errors: [{ code: "bad_slot", token: "!a5" }] },
  { name: "!b15 is a bad slot", input: "x !b15", errors: [{ code: "bad_slot", token: "!b15" }] },
  { name: "!a0 is a bad slot", input: "x !a0", errors: [{ code: "bad_slot", token: "!a0" }] },
  { name: "!z is a bad slot", input: "x !z", errors: [{ code: "bad_slot", token: "!z" }] },
  { name: "business org in a personal slot", input: "x #truda !a3", slot: "A3", errors: [{ code: "slot_org_mismatch", slot: "A3", org: "truda", required: "personal" }] },
  { name: "personal org in a business slot", input: "x #personal !a1", errors: [{ code: "slot_org_mismatch", slot: "A1", org: "personal", required: "business" }] },
  { name: "B1–B5 are connections: an ordinary item in a B slot", input: "Sam Lee #truda !b1", title: "Sam Lee", slot: "B1", priority: "B", org: "truda", errors: [] },
  { name: "B5 is the last connection slot", input: "x !b5", slot: "B5", priority: "B", errors: [] },
  { name: "B6–B14 are focus-area slots", input: "x !b6", slot: "B6", priority: "B", errors: [] },
  { name: "B14 is the last focus-area slot", input: "x !b14", slot: "B14", priority: "B", errors: [] },
  { name: "!b15 is a bad slot", input: "x !b15", errors: [{ code: "bad_slot", token: "!b15" }] },
  { name: "priority conflicting with slot", input: "x !b !a1", priority: "A", slot: "A1", errors: [{ code: "priority_slot_conflict", priority: "B", slot: "A1" }] },
  { name: "priority agreeing with slot", input: "x !a !a1", priority: "A", slot: "A1", errors: [] },
  { name: "two slots", input: "x !a1 !a2", slot: "A1", errors: [{ code: "duplicate", field: "slot" }] },

  // dates (today = Thu 2026-11-12)
  { name: "fri", input: "x fri", title: "x", date: "2026-11-13", errors: [] },
  { name: "Friday spelled out", input: "x Friday", date: "2026-11-13" },
  { name: "mon is next Monday", input: "x mon", date: "2026-11-16" },
  { name: "same weekday means next week", input: "x thu", date: "2026-11-19" },
  { name: "tomorrow", input: "x tomorrow", date: "2026-11-13" },
  { name: "today", input: "x today", date: "2026-11-12" },
  { name: "11/20", input: "x 11/20", title: "x", date: "2026-11-20" },
  { name: "11/12 is today", input: "x 11/12", date: "2026-11-12" },
  { name: "past m/d rolls to next year", input: "x 11/1", date: "2027-11-01" },
  { name: "m/d/yyyy", input: "x 3/4/2027", date: "2027-03-04" },
  { name: "impossible m/d stays in the title", input: "x 2/30", title: "x 2/30", date: null, errors: [] },
  { name: "+3d", input: "x +3d", date: "2026-11-15" },
  { name: "+2w", input: "x +2w", date: "2026-11-26" },
  { name: "+0d is today", input: "x +0d", date: "2026-11-12" },
  { name: "+3d crosses a month", input: "x +20d", date: "2026-12-02" },
  { name: "second date is a duplicate", input: "x fri tomorrow", date: "2026-11-13", errors: [{ code: "duplicate", field: "target_date" }] },
  { name: "month names stay in the title", input: "Plan may trip", title: "Plan may trip", date: null },
  { name: "bare numbers stay in the title", input: "Call 5 people", title: "Call 5 people", date: null },

  // combos and errors
  { name: "everything at once", input: "Send deck #ti !a1 fri", title: "Send deck", org: "theorem", priority: "A", slot: "A1", date: "2026-11-13", errors: [] },
  { name: "tokens in any order", input: "fri !b2 Send #arena deck", title: "Send deck", org: "arena", priority: "B", slot: "B2", date: "2026-11-13", errors: [] },
  { name: "empty input", input: "", title: "", errors: [{ code: "empty_title" }] },
  { name: "only shorthand", input: "#truda !a1", title: "", org: "truda", slot: "A1", errors: [{ code: "empty_title" }] },
];

describe("parseQuickAdd", () => {
  it.each(cases)("$name", (c) => {
    const r = parseQuickAdd(c.input, TODAY);
    if (c.title !== undefined) expect(r.title).toBe(c.title);
    if (c.org !== undefined) expect(r.org).toBe(c.org);
    if (c.priority !== undefined) expect(r.priority).toBe(c.priority);
    if (c.slot !== undefined) expect(r.slot).toBe(c.slot);
    if (c.date !== undefined) expect(r.target_date).toBe(c.date);
    if (c.errors !== undefined) {
      expect(r.errors).toHaveLength(c.errors.length);
      c.errors.forEach((e, i) => expect(r.errors[i]).toMatchObject(e));
    }
  });

  it("resolves dates against the given today, not the clock", () => {
    expect(parseQuickAdd("x fri", "2027-01-01").target_date).toBe("2027-01-08");
    expect(parseQuickAdd("x 12/31", "2026-12-31").target_date).toBe("2026-12-31");
  });

  it("rolls 2/29 forward only when the next year has one", () => {
    expect(parseQuickAdd("x 2/29", "2027-06-01").title).toBe("x 2/29");
    expect(parseQuickAdd("x 2/29", "2027-01-01").title).toBe("x 2/29");
    expect(parseQuickAdd("x 2/29", "2027-01-01").errors).toEqual([]);
  });
});
