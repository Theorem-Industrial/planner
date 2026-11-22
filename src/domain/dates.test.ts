import { describe, expect, it } from "vitest";
import {
  addDays,
  addWeeks,
  compareDates,
  daysBetween,
  isIsoDate,
  isOverdue,
  isoDate,
  localIsoDate,
  sundayOf,
  weekDays,
  weekEnd,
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

describe("sundayOf", () => {
  it("is the same day for a Sunday", () => {
    expect(sundayOf("2026-11-15")).toBe("2026-11-15");
  });
  it("maps Monday..Saturday back to the previous Sunday", () => {
    for (const d of ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21"]) {
      expect(sundayOf(d)).toBe("2026-11-15");
    }
    expect(sundayOf("2026-11-22")).toBe("2026-11-22");
  });
  it("crosses year boundaries", () => {
    expect(sundayOf("2027-01-01")).toBe("2026-12-27"); // Fri
    expect(sundayOf("2027-01-02")).toBe("2026-12-27"); // Sat
    expect(sundayOf("2027-01-03")).toBe("2027-01-03"); // Sun
  });
  it("handles leap years", () => {
    expect(sundayOf("2028-03-01")).toBe("2028-02-27"); // Wed
    expect(sundayOf("2024-03-03")).toBe("2024-03-03"); // Sun
  });
  it("rejects invalid dates", () => {
    expect(() => sundayOf("2026-02-30")).toThrow(RangeError);
    expect(() => sundayOf("nope")).toThrow(RangeError);
  });
});

describe("weekday", () => {
  it("is 7 for Sunday and 1 for Monday", () => {
    expect(weekday("2026-11-15")).toBe(7);
    expect(weekday("2026-11-16")).toBe(1);
  });
});

describe("weekEnd", () => {
  it("is the Saturday six days after the Sunday", () => {
    expect(weekEnd("2026-11-15")).toBe("2026-11-21");
    expect(weekEnd("2026-12-27")).toBe("2027-01-02");
  });
});

describe("weekDays", () => {
  it("returns Sunday..Saturday", () => {
    expect(weekDays("2026-11-15")).toEqual([
      "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21",
    ]);
  });
  it("spans a year boundary", () => {
    expect(weekDays("2026-12-27")).toEqual([
      "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02",
    ]);
  });
  it("rejects a non-Sunday, Monday included", () => {
    expect(() => weekDays("2026-11-16")).toThrow(/Not a Sunday/);
    expect(() => weekDays("2026-11-21")).toThrow(/Not a Sunday/);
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

describe("America/Chicago weeks", () => {
  // US DST starts Sun 2026-03-08 and ends Sun 2026-11-01: both are week starts.
  const SWITCH_SUNDAYS = ["2026-03-08", "2026-11-01"];

  it.each(SWITCH_SUNDAYS)("the week starting on the DST switch %s has 7 distinct days", (sunday) => {
    expect(sundayOf(sunday)).toBe(sunday);
    const days = weekDays(sunday);
    expect(new Set(days).size).toBe(7);
    expect(days[6]).toBe(weekEnd(sunday));
    expect(daysBetween(sunday, days[6]!)).toBe(6);
    expect(addWeeks(addWeeks(sunday, 1), -1)).toBe(sunday);
  });

  it.each(SWITCH_SUNDAYS)("the Saturday before %s belongs to the previous week", (sunday) => {
    expect(sundayOf(addDays(sunday, -1))).toBe(addDays(sunday, -7));
  });

  it("isoDate reads the Chicago date, not UTC", () => {
    // 2026-11-22 03:30 UTC is still Sat 2026-11-21 evening (21:30 CST) in Chicago.
    expect(isoDate(new Date("2026-11-22T03:30:00Z"))).toBe("2026-11-21");
    expect(sundayOf(isoDate(new Date("2026-11-22T03:30:00Z")))).toBe("2026-11-15");
    // 06:00 UTC is midnight CST (UTC-6): the first moment of Sunday in Chicago.
    expect(isoDate(new Date("2026-11-22T05:59:59Z"))).toBe("2026-11-21");
    expect(isoDate(new Date("2026-11-22T06:00:00Z"))).toBe("2026-11-22");
  });

  it("isoDate follows the DST offset change (CDT UTC-5 until 2026-11-01, then CST UTC-6)", () => {
    expect(isoDate(new Date("2026-10-31T04:59:59Z"))).toBe("2026-10-30");
    expect(isoDate(new Date("2026-10-31T05:00:00Z"))).toBe("2026-10-31");
    expect(isoDate(new Date("2026-11-01T05:59:59Z"))).toBe("2026-11-01"); // 00:59 CDT
    expect(isoDate(new Date("2026-11-02T05:59:59Z"))).toBe("2026-11-01"); // 23:59 CST
    expect(isoDate(new Date("2026-11-02T06:00:00Z"))).toBe("2026-11-02");
    // Spring forward 2026-03-08: midnight is UTC-6 before the switch, UTC-5 after.
    expect(isoDate(new Date("2026-03-08T05:59:59Z"))).toBe("2026-03-07");
    expect(isoDate(new Date("2026-03-08T06:00:00Z"))).toBe("2026-03-08");
    expect(isoDate(new Date("2026-03-09T04:59:59Z"))).toBe("2026-03-08");
    expect(isoDate(new Date("2026-03-09T05:00:00Z"))).toBe("2026-03-09");
  });

  it.each(["UTC", "Asia/Tokyo", "America/Los_Angeles"])("isoDate ignores the machine zone (%s)", (tz) => {
    const prev = process.env.TZ;
    process.env.TZ = tz;
    try {
      expect(isoDate(new Date("2026-11-22T05:59:59Z"))).toBe("2026-11-21");
      expect(isoDate(new Date("2026-11-22T06:00:00Z"))).toBe("2026-11-22");
    } finally {
      if (prev === undefined) delete process.env.TZ;
      else process.env.TZ = prev;
    }
  });
});

describe("localIsoDate", () => {
  it("reads a Date built from local fields", () => {
    expect(localIsoDate(new Date(2026, 10, 22, 23, 30))).toBe("2026-11-22");
    expect(localIsoDate(new Date(2026, 10, 22, 0, 0))).toBe("2026-11-22");
  });
  it("rejects an invalid Date", () => {
    expect(() => localIsoDate(new Date("x"))).toThrow(RangeError);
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
