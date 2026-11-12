import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addDays,
  addWeeks,
  compareDates,
  daysBetween,
  isIsoDate,
  isOverdue,
  isoDate,
  mondayOf,
  weekDays,
  weekday,
} from "./dates";

describe("isIsoDate", () => {
  it.each(["2026-11-12", "2024-02-29", "2000-02-29", "0001-01-01"])("accepts %s", (s) => {
    expect(isIsoDate(s)).toBe(true);
  });
  it.each(["2026-13-01", "2026-02-29", "1900-02-29", "2026-11-31", "2026-1-5", "26-11-12", "2026-11-12T00:00", ""])(
    "rejects %s",
    (s) => {
      expect(isIsoDate(s)).toBe(false);
    },
  );
});

describe("mondayOf", () => {
  it("maps Sunday back to the previous Monday", () => {
    expect(mondayOf("2026-11-15")).toBe("2026-11-09"); // Sun
  });
  it("keeps a Monday as itself", () => {
    expect(mondayOf("2026-11-09")).toBe("2026-11-09");
  });
  it("maps every day of a week to the same Monday", () => {
    for (const d of ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"]) {
      expect(mondayOf(d)).toBe("2026-11-09");
    }
    expect(mondayOf("2026-11-16")).toBe("2026-11-16");
  });
  it("crosses a year boundary backwards", () => {
    // 2027-01-01 is a Friday; its week starts Mon 2026-12-28.
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
    expect(mondayOf("2027-01-03")).toBe("2026-12-28"); // Sunday
  });
  it("crosses a month boundary and leap day", () => {
    expect(mondayOf("2028-03-01")).toBe("2028-02-28"); // Wed, leap year
    expect(mondayOf("2024-03-03")).toBe("2024-02-26"); // Sun
  });
  it("throws on invalid input", () => {
    expect(() => mondayOf("2026-02-30")).toThrow(RangeError);
    expect(() => mondayOf("nope")).toThrow(RangeError);
  });
});

describe("weekday", () => {
  it("is 1 for Monday and 7 for Sunday", () => {
    expect(weekday("2026-11-09")).toBe(1);
    expect(weekday("2026-11-15")).toBe(7);
  });
});

describe("weekDays", () => {
  it("returns Monday..Sunday", () => {
    expect(weekDays("2026-11-09")).toEqual([
      "2026-11-09",
      "2026-11-10",
      "2026-11-11",
      "2026-11-12",
      "2026-11-13",
      "2026-11-14",
      "2026-11-15",
    ]);
  });
  it("spans a year boundary", () => {
    expect(weekDays("2026-12-28")).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });
  it("rejects a non-Monday", () => {
    expect(() => weekDays("2026-11-10")).toThrow(/Not a Monday/);
  });
});

describe("addWeeks / addDays", () => {
  it("adds and subtracts weeks", () => {
    expect(addWeeks("2026-11-09", 1)).toBe("2026-11-16");
    expect(addWeeks("2026-11-09", -1)).toBe("2026-11-02");
    expect(addWeeks("2026-11-09", 0)).toBe("2026-11-09");
  });
  it("crosses year boundaries both ways", () => {
    expect(addWeeks("2026-12-28", 1)).toBe("2027-01-04");
    expect(addWeeks("2027-01-04", -1)).toBe("2026-12-28");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  });
  it("handles a 53-week year (2026 has ISO week 53)", () => {
    expect(addWeeks("2026-01-05", 52)).toBe("2027-01-04");
  });
  it("handles leap days", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });
});

describe("daysBetween / compareDates", () => {
  it("counts whole days", () => {
    expect(daysBetween("2026-11-09", "2026-11-15")).toBe(6);
    expect(daysBetween("2026-11-15", "2026-11-09")).toBe(-6);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  });
  it("compares", () => {
    expect(compareDates("2026-11-09", "2026-11-10")).toBe(-1);
    expect(compareDates("2026-11-10", "2026-11-10")).toBe(0);
    expect(compareDates("2027-01-01", "2026-12-31")).toBe(1);
  });
});

describe("isOverdue", () => {
  const today = "2026-11-12";
  it("is true when the target is before today", () => {
    expect(isOverdue("2026-11-11", today)).toBe(true);
    expect(isOverdue("2025-12-31", today)).toBe(true);
  });
  it("is false when due today", () => {
    expect(isOverdue(today, today)).toBe(false);
  });
  it("is false when due later", () => {
    expect(isOverdue("2026-11-13", today)).toBe(false);
  });
  it("is false with no target date", () => {
    expect(isOverdue(null, today)).toBe(false);
    expect(isOverdue(undefined, today)).toBe(false);
  });
  it("works across a year boundary", () => {
    expect(isOverdue("2026-12-31", "2027-01-01")).toBe(true);
    expect(isOverdue("2027-01-01", "2026-12-31")).toBe(false);
  });
});

describe.each([
  // US: DST starts Sun 2026-03-08, ends Sun 2026-11-01.
  { tz: "America/New_York", start: "2026-03-08", end: "2026-11-01" },
  // EU: DST starts Sun 2026-03-29, ends Sun 2026-10-25.
  { tz: "Europe/Amsterdam", start: "2026-03-29", end: "2026-10-25" },
])("DST weeks in $tz", ({ tz, start, end }) => {
  let prevTz: string | undefined;
  beforeAll(() => {
    prevTz = process.env.TZ;
    process.env.TZ = tz;
  });
  afterAll(() => {
    if (prevTz === undefined) delete process.env.TZ;
    else process.env.TZ = prevTz;
  });

  it("runs in the requested zone", () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(tz);
  });

  it.each([start, end])("week containing the DST switch on %s has 7 distinct days", (sunday) => {
    const monday = mondayOf(sunday);
    expect(daysBetween(monday, sunday)).toBe(6);
    const days = weekDays(monday);
    expect(new Set(days).size).toBe(7);
    expect(days[6]).toBe(sunday);
    expect(addWeeks(monday, 1)).toBe(addDays(sunday, 1));
    expect(addWeeks(addWeeks(monday, 1), -1)).toBe(monday);
  });

  it.each([start, end])("isoDate reads the local calendar date around %s", (sunday) => {
    const [y, m, d] = sunday.split("-").map(Number) as [number, number, number];
    // Local midnight, just after the switch hour, and last minute of the day.
    expect(isoDate(new Date(y, m - 1, d, 0, 0))).toBe(sunday);
    expect(isoDate(new Date(y, m - 1, d, 3, 30))).toBe(sunday);
    expect(isoDate(new Date(y, m - 1, d, 23, 59))).toBe(sunday);
    // Stepping 24h from local midnight the day before lands on the switch day either way.
    const prevMidnight = new Date(y, m - 1, d - 1, 0, 0);
    expect(isoDate(new Date(prevMidnight.getTime() + 24 * 3_600_000 + 2 * 3_600_000))).toBe(sunday);
  });

  it("isoDate uses the local zone, not UTC", () => {
    // 23:30 local on Sun is already Monday in UTC for zones east of UTC, or still Sunday for west; either way local wins.
    const [y, m, d] = start.split("-").map(Number) as [number, number, number];
    expect(isoDate(new Date(y, m - 1, d, 23, 30))).toBe(start);
    expect(mondayOf(isoDate(new Date(y, m - 1, d, 23, 30)))).toBe(addDays(start, -6));
  });
});

describe("isoDate", () => {
  it("rejects an invalid Date", () => {
    expect(() => isoDate(new Date("x"))).toThrow(RangeError);
  });
  it("defaults to now", () => {
    expect(isIsoDate(isoDate())).toBe(true);
  });
});
