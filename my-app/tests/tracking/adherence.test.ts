import { describe, expect, it } from "vitest";
import { zonedTimeToUtc } from "@/lib/schedule/time";
import {
  computeAdherence,
  effectiveStatus,
  missedDoseMessage,
  needsRefill,
  refillMessage,
  type DoseLike,
} from "@/lib/tracking/adherence";

const TZ = "Asia/Kolkata";
const at = (ymd: string, hhmm: string) => zonedTimeToUtc(ymd, hhmm, TZ);
const dose = (ymd: string, hhmm: string, status: DoseLike["status"], medicationId = "m1", snoozedUntil: Date | null = null): DoseLike => ({
  medicationId,
  scheduledAt: at(ymd, hhmm),
  status,
  snoozedUntil,
});

describe("effectiveStatus", () => {
  const now = at("2026-03-10", "09:00");
  it("treats a pending dose as missed 30 min after its time", () => {
    expect(effectiveStatus(dose("2026-03-10", "08:00", "PENDING"), now)).toBe("MISSED");
    expect(effectiveStatus(dose("2026-03-10", "08:45", "PENDING"), now)).toBe("PENDING");
  });
  it("counts from the end of a snooze", () => {
    expect(effectiveStatus(dose("2026-03-10", "08:00", "SNOOZED", "m1", at("2026-03-10", "08:50")), now)).toBe("SNOOZED");
    expect(effectiveStatus(dose("2026-03-10", "08:00", "SNOOZED", "m1", at("2026-03-10", "08:15")), now)).toBe("MISSED");
  });
  it("never changes TAKEN", () => {
    expect(effectiveStatus(dose("2026-03-01", "08:00", "TAKEN"), now)).toBe("TAKEN");
  });
});

describe("computeAdherence", () => {
  const now = at("2026-03-10", "12:00");
  const doses = [
    dose("2026-03-08", "08:00", "TAKEN"),
    dose("2026-03-08", "21:00", "MISSED"),
    dose("2026-03-09", "08:00", "TAKEN"),
    dose("2026-03-09", "21:00", "TAKEN"),
    dose("2026-03-10", "08:00", "TAKEN", "m2"),
    dose("2026-03-10", "11:00", "PENDING", "m2"), // overdue -> missed
    dose("2026-03-10", "11:45", "PENDING", "m2"), // within grace -> pending
    dose("2026-03-01", "08:00", "MISSED"), // outside the 3-day range
  ];
  const r = computeAdherence(doses, now, TZ, 3);

  it("buckets by local day, oldest first", () => {
    expect(r.days.map((d) => [d.date, d.taken, d.missed, d.pending, d.percent])).toEqual([
      ["2026-03-08", 1, 1, 0, 50],
      ["2026-03-09", 2, 0, 0, 100],
      ["2026-03-10", 1, 1, 1, 50],
    ]);
  });

  it("computes overall and per-medicine %", () => {
    expect(r.overall).toEqual({ taken: 4, missed: 2, pending: 1, percent: 67 });
    expect(r.byMedication.m1).toEqual({ taken: 3, missed: 1, percent: 75 });
    expect(r.byMedication.m2).toEqual({ taken: 1, missed: 1, percent: 50 });
  });

  it("reports null % when nothing was due", () => {
    const empty = computeAdherence([], now, TZ, 7);
    expect(empty.days).toHaveLength(7);
    expect(empty.overall.percent).toBeNull();
  });
});

describe("refill + wording", () => {
  it("needsRefill only with a known count at/below threshold", () => {
    expect(needsRefill(5, 5)).toBe(true);
    expect(needsRefill(6, 5)).toBe(false);
    expect(needsRefill(null, 5)).toBe(false);
  });
  it("messages in English and Hindi", () => {
    expect(missedDoseMessage("en", "Mom", { name: "Metformin", strength: "500 mg" }, "08:00")).toBe(
      "Mom missed Metformin 500 mg at 08:00.",
    );
    expect(refillMessage("en", { name: "Amlodipine", strength: "5 mg" }, 3)).toContain("3 left");
    expect(refillMessage("en", { name: "Amlodipine", strength: "5 mg" }, 0)).toContain("run out");
    expect(refillMessage("hi", { name: "Amlodipine", strength: "5 mg" }, 3)).toContain("मँगवाएँ");
  });
});
