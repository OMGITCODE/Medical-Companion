import { describe, expect, it } from "vitest";
import type { ConfirmedMed } from "@/lib/agent/schemas";
import { buildSchedule, courseWindow, doseTimesBetween } from "@/lib/schedule/buildSchedule";
import { parseFrequency } from "@/lib/schedule/frequency";
import { hhmmInZone, shiftClock, ymdInZone, zonedTimeToUtc } from "@/lib/schedule/time";

function med(overrides: Partial<ConfirmedMed>): ConfirmedMed {
  return {
    name: "Metformin",
    genericName: null,
    strength: "500 mg",
    form: "TABLET",
    frequency: "twice daily",
    timesOfDay: null,
    foodRelation: "AFTER_FOOD",
    durationDays: null,
    ongoing: true,
    pillsRemaining: null,
    notes: null,
    ...overrides,
  };
}

describe("parseFrequency", () => {
  it.each([
    ["once daily", ["08:00"]],
    ["OD", ["08:00"]],
    ["twice a day", ["08:00", "21:00"]],
    ["BD", ["08:00", "21:00"]],
    ["TDS", ["08:00", "14:00", "21:00"]],
    ["thrice daily", ["08:00", "14:00", "21:00"]],
    ["QID", ["08:00", "12:00", "16:00", "21:00"]],
    ["1-0-1", ["08:00", "21:00"]],
    ["1-1-1", ["08:00", "14:00", "21:00"]],
    ["0-0-1", ["21:00"]],
    ["½-0-½", ["08:00", "21:00"]],
    ["HS", ["21:00"]],
    ["at bedtime", ["21:00"]],
    ["once daily at night", ["21:00"]],
    ["morning and night", ["08:00", "21:00"]],
    ["every 12 hours", ["08:00", "20:00"]],
    ["q8h", ["08:00", "16:00", "00:00"]],
    ["दिन में दो बार", ["08:00", "21:00"]],
  ])("%s -> %j", (text, times) => {
    expect(parseFrequency(text)?.times).toEqual(times);
  });

  it("recognises as-needed medicines", () => {
    expect(parseFrequency("SOS")).toMatchObject({ asNeeded: true, times: [] });
    expect(parseFrequency("when required for pain")).toMatchObject({ asNeeded: true });
  });

  it("returns null for things that are not a frequency", () => {
    expect(parseFrequency("after food")).toBeNull();
    expect(parseFrequency("500 mg")).toBeNull();
    expect(parseFrequency("")).toBeNull();
    expect(parseFrequency(null)).toBeNull();
    expect(parseFrequency("0-0-0")).toBeNull();
  });
});

describe("buildSchedule", () => {
  it("uses default slots for after-food medicines", () => {
    const [s] = buildSchedule([med({ frequency: "BD", foodRelation: "AFTER_FOOD" })]);
    expect(s.timesOfDay).toEqual(["08:00", "21:00"]);
    expect(s.asNeeded).toBe(false);
  });

  it("moves before-food doses 30 minutes earlier", () => {
    const [s] = buildSchedule([med({ frequency: "1-1-1", foodRelation: "BEFORE_FOOD" })]);
    expect(s.timesOfDay).toEqual(["07:30", "13:30", "20:30"]);
  });

  it("keeps explicit prescription times as written (no offset) and sorts them", () => {
    const [s] = buildSchedule([med({ timesOfDay: ["22:00", "07:00"], foodRelation: "BEFORE_FOOD" })]);
    expect(s.timesOfDay).toEqual(["07:00", "22:00"]);
  });

  it("schedules nothing for as-needed medicines", () => {
    const [s] = buildSchedule([med({ frequency: "SOS" })]);
    expect(s).toMatchObject({ asNeeded: true, timesOfDay: [] });
  });

  it("carries duration through", () => {
    const [s] = buildSchedule([med({ ongoing: false, durationDays: 5 })]);
    expect(s).toMatchObject({ durationDays: 5, ongoing: false });
  });

  it("throws on an unparseable frequency (guarded by confirmedMedSchema upstream)", () => {
    expect(() => buildSchedule([med({ frequency: "whenever" })])).toThrow();
  });
});

describe("time helpers", () => {
  it("converts Asia/Kolkata wall-clock time to UTC", () => {
    expect(zonedTimeToUtc("2026-03-10", "08:00", "Asia/Kolkata").toISOString()).toBe("2026-03-10T02:30:00.000Z");
  });

  it("handles DST in New York", () => {
    expect(zonedTimeToUtc("2026-01-15", "08:00", "America/New_York").toISOString()).toBe("2026-01-15T13:00:00.000Z");
    expect(zonedTimeToUtc("2026-07-15", "08:00", "America/New_York").toISOString()).toBe("2026-07-15T12:00:00.000Z");
  });

  it("reads the local calendar date in a zone", () => {
    const instant = new Date("2026-03-10T20:00:00Z"); // 01:30 next day in India
    expect(ymdInZone(instant, "Asia/Kolkata")).toBe("2026-03-11");
    expect(hhmmInZone(instant, "Asia/Kolkata")).toBe("01:30");
  });

  it("wraps clock shifts around midnight", () => {
    expect(shiftClock("00:15", -30)).toBe("23:45");
  });
});

describe("doseTimesBetween / courseWindow", () => {
  const tz = "Asia/Kolkata";

  it("generates only future doses inside the window", () => {
    const now = zonedTimeToUtc("2026-03-10", "12:00", tz);
    const { startDate, endDate } = courseWindow(null, true, now, tz);
    const to = new Date(now.getTime() + 2 * 86_400_000);
    const times = doseTimesBetween({ timesOfDay: ["08:00", "21:00"], startDate, endDate }, now, to, tz);
    expect(times.map((t) => `${ymdInZone(t, tz)} ${hhmmInZone(t, tz)}`)).toEqual([
      "2026-03-10 21:00",
      "2026-03-11 08:00",
      "2026-03-11 21:00",
      "2026-03-12 08:00",
    ]);
  });

  it("stops at the end of a finite course", () => {
    const now = zonedTimeToUtc("2026-03-10", "07:00", tz);
    const { startDate, endDate } = courseWindow(2, false, now, tz);
    const to = new Date(now.getTime() + 7 * 86_400_000);
    const times = doseTimesBetween({ timesOfDay: ["08:00"], startDate, endDate }, now, to, tz);
    expect(times.map((t) => ymdInZone(t, tz))).toEqual(["2026-03-10", "2026-03-11"]);
  });

  it("returns nothing for as-needed medicines", () => {
    const now = new Date();
    expect(doseTimesBetween({ timesOfDay: [], startDate: now, endDate: null }, now, new Date(now.getTime() + 1e9), tz)).toEqual([]);
  });
});
