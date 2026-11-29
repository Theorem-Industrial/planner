import { describe, expect, it } from "vitest";
import { mapNotionCsv, parseCsv, parseNotionDate } from "./notion";

const NOW = "2026-11-28T12:00:00.000Z";

describe("parseCsv", () => {
  it("handles quotes, commas, doubled quotes, newlines in a field and a BOM", () => {
    const rows = parseCsv('﻿Name,Notes\r\n"Call, then email","said ""hi""\nsecond line"\nPlain,\n');
    expect(rows).toEqual([["Name", "Notes"], ["Call, then email", 'said "hi"\nsecond line'], ["Plain", ""]]);
  });
});

describe("parseNotionDate", () => {
  it.each([
    ["November 12, 2026", "2026-11-12"],
    ["Nov 3, 2026", "2026-11-03"],
    ["2026-11-12", "2026-11-12"],
    ["11/5/2026", "2026-11-05"],
    ["November 12, 2026 → November 14, 2026", "2026-11-12"],
    ["", null],
    ["someday", null],
    ["February 31, 2026", null],
  ])("%s → %s", (raw, out) => expect(parseNotionDate(raw)).toBe(out));
});

const CSV = [
  "Name,Status,Due date,Category,Notes",
  "Send deck to Sam,Not started,\"December 1, 2026\",Truda,\"v3, with appendix\"",
  "Book flights,Done,,personal,",
  "Old idea,Dropped,,Nonsense,",
  "Pay invoice,In progress,not a date,,",
  "Send deck to Sam,Not started,\"December 1, 2026\",Truda,dupe",
].join("\n");

describe("mapNotionCsv", () => {
  it("imports backlog C items with title, org, due date, status and notes", () => {
    const { items } = mapNotionCsv(CSV, NOW);
    expect(items.map((i) => [i.title, i.org, i.due_date, i.status, i.notes])).toEqual([
      ["Send deck to Sam", "truda", "2026-12-01", "open", "v3, with appendix"],
      ["Book flights", "personal", null, "done", ""],
      ["Old idea", "personal", null, "dropped", ""],
      ["Pay invoice", "personal", null, "open", ""],
    ]);
    expect(items.every((i) => i.week_start === null && i.lane === null && i.priority === "C")).toBe(true);
  });

  it("derives stable ids, drops in-file duplicates and warns about what it guessed", () => {
    const a = mapNotionCsv(CSV, NOW);
    const b = mapNotionCsv(CSV, "2031-01-01T00:00:00.000Z");
    expect(a.items.map((i) => i.id)).toEqual(b.items.map((i) => i.id));
    expect(a.warnings.join("\n")).toMatch(/Duplicate row/);
    expect(a.warnings.join("\n")).toMatch(/project I don't recognise/);
    expect(a.warnings.join("\n")).toMatch(/due date I could not read/);
  });

  it("uses an id/URL column for identity when there is one", () => {
    const withId = "Name,URL\nTask,https://notion.so/a1\nTask,https://notion.so/b2";
    expect(mapNotionCsv(withId, NOW).items).toHaveLength(2);
  });

  it("imports nothing and says why when there is no title column", () => {
    const r = mapNotionCsv("Foo,Bar\n1,2", NOW);
    expect(r.items).toEqual([]);
    expect(r.warnings[0]).toMatch(/No title column/);
  });
});

describe("Nick's Weekly Project Hub export", () => {
  const HUB = '﻿Task," Project",Next Action,Notes\nInvoice AES,Theorem Industrial,"December 1, 2026",\nPRE (lease),AES,"November 30, 2026",\nrepay loans,HD Ventures,,\nMcCarthy Follow Up,Next Venture,"November 30, 2026",\nFinal updates,The Arena Project,"November 29, 2026",\nOld thing,Personal,"November 14, 2026",\nLater,Next Venture,"December 14, 2026",\nTransfer 401K + close,,,\n';
  const week = { start_date: "2026-11-29", end_date: "2026-12-05" };

  it("reads 'Next Action' as the due date and maps project names to orgs", () => {
    const { items, warnings } = mapNotionCsv(HUB, NOW);
    const by = Object.fromEntries(items.map((i) => [i.title, i]));
    expect(by["Invoice AES"]).toMatchObject({ org: "theorem", due_date: "2026-12-01", sub: "" });
    expect(by["PRE (lease)"]).toMatchObject({ org: "theorem", sub: "AES" });
    expect(by["repay loans"]).toMatchObject({ org: "personal", sub: "HD Ventures", due_date: null });
    expect(by["McCarthy Follow Up"]!.org).toBe("truda");
    expect(by["Final updates"]!.org).toBe("arena");
    expect(by["Transfer 401K + close"]!.org).toBe("personal");
    expect(warnings).toEqual([]);
  });

  it("with --week, open items due by Saturday (overdue too) go into that week; the rest stay in the backlog", () => {
    const { items } = mapNotionCsv(HUB, NOW, { week });
    const where = Object.fromEntries(items.map((i) => [i.title, i.week_start]));
    expect(where).toMatchObject({
      "Invoice AES": "2026-11-29",
      "Old thing": "2026-11-29",
      Later: null,
      "repay loans": null,
    });
    expect(items.every((i) => i.lane === null && i.priority === "C")).toBe(true);
  });
});
