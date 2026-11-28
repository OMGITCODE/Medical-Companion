import type { ConfirmedMed, FoodRelationT, ScheduleEntry } from "@/lib/agent/schemas";
import { parseFrequency } from "@/lib/schedule/frequency";
import { addDaysYmd, shiftClock, sortClockTimes, ymdInZone, zonedTimeToUtc } from "@/lib/schedule/time";

/** Before-food doses move this many minutes earlier than the default slot. */
export const BEFORE_FOOD_OFFSET_MIN = -30;

export function foodOffsetMinutes(food: FoodRelationT): number {
  return food === "BEFORE_FOOD" ? BEFORE_FOOD_OFFSET_MIN : 0;
}

/**
 * Deterministic (no LLM): confirmed medicines -> daily clock times.
 * - Explicit prescription times are used as written (no offset).
 * - Otherwise frequency -> default slots (08:00 / 14:00 / 21:00 …), then before-food -30 min.
 */
export function buildSchedule(meds: ConfirmedMed[]): ScheduleEntry[] {
  return meds.map((m) => {
    const explicit = m.timesOfDay && m.timesOfDay.length > 0 ? m.timesOfDay : null;
    const parsed = parseFrequency(m.frequency);
    if (!explicit && !parsed) {
      // confirmedMedSchema guarantees one of the two; this protects direct callers.
      throw new Error(`Cannot schedule "${m.name}": unknown frequency "${m.frequency}"`);
    }
    const offset = foodOffsetMinutes(m.foodRelation);
    const times = explicit ?? (parsed?.times ?? []).map((t) => shiftClock(t, offset));
    return {
      name: m.name,
      strength: m.strength,
      form: m.form,
      foodRelation: m.foodRelation,
      frequencyLabel: explicit ? `at ${sortClockTimes(explicit).join(", ")}` : (parsed?.label ?? m.frequency),
      timesOfDay: sortClockTimes(times),
      asNeeded: !explicit && (parsed?.asNeeded ?? false),
      durationDays: m.ongoing ? null : m.durationDays,
      ongoing: m.ongoing,
    };
  });
}

export type DoseWindowMed = {
  timesOfDay: string[];
  startDate: Date;
  endDate: Date | null;
};

/**
 * All dose instants for a medication in [from, to), honouring start/end dates.
 * Times are wall-clock in `timeZone`. Used by saveToDb and the top-up job.
 */
export function doseTimesBetween(med: DoseWindowMed, from: Date, to: Date, timeZone: string): Date[] {
  if (med.timesOfDay.length === 0) return [];
  const out: Date[] = [];
  const lastYmd = ymdInZone(to, timeZone);
  for (let ymd = ymdInZone(from, timeZone); ymd <= lastYmd; ymd = addDaysYmd(ymd, 1)) {
    for (const t of med.timesOfDay) {
      const at = zonedTimeToUtc(ymd, t, timeZone);
      if (at < from || at >= to) continue;
      if (at < med.startDate) continue;
      if (med.endDate && at > med.endDate) continue;
      out.push(at);
    }
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}

/** Start (00:00) of today in the zone, and end of the course (23:59 on the last day) if finite. */
export function courseWindow(
  durationDays: number | null,
  ongoing: boolean,
  now: Date,
  timeZone: string,
): { startDate: Date; endDate: Date | null } {
  const today = ymdInZone(now, timeZone);
  const startDate = zonedTimeToUtc(today, "00:00", timeZone);
  if (ongoing || !durationDays) return { startDate, endDate: null };
  const lastDay = addDaysYmd(today, durationDays - 1);
  return { startDate, endDate: zonedTimeToUtc(lastDay, "23:59", timeZone) };
}
