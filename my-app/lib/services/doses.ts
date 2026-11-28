import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { maybeCreateRefillAlert } from "@/lib/services/alerts";
import { addDaysYmd, hhmmInZone, ymdInZone, zonedTimeToUtc } from "@/lib/schedule/time";
import { computeAdherence, effectiveStatus, type AdherenceReport } from "@/lib/tracking/adherence";

async function getOwnedDose(ownerId: string, doseId: string) {
  const dose = await db.doseEvent.findFirst({
    where: { id: doseId, profile: { ownerId } },
    include: { medication: true },
  });
  if (!dose) throw new ApiError(404, "NOT_FOUND", "Dose not found.");
  return dose;
}

/**
 * Marks a dose taken (also allowed late, for a MISSED dose). Idempotent: a second tap
 * changes nothing. The first time, pillsRemaining goes down by one and the refill check runs.
 */
export async function markDoseTaken(ownerId: string, doseId: string, now = new Date()) {
  const dose = await getOwnedDose(ownerId, doseId);
  if (dose.status === "TAKEN") return { dose, alreadyTaken: true };

  const updated = await db.$transaction(async (tx) => {
    // Status guard makes concurrent taps safe: only one transition wins.
    const res = await tx.doseEvent.updateMany({
      where: { id: dose.id, status: { not: "TAKEN" } },
      data: { status: "TAKEN", takenAt: now, snoozedUntil: null },
    });
    if (res.count === 1 && dose.medication.pillsRemaining !== null && dose.medication.pillsRemaining > 0) {
      await tx.medication.update({
        where: { id: dose.medicationId },
        data: { pillsRemaining: { decrement: 1 } },
      });
    }
    if (res.count === 1) {
      // A late "taken" resolves its missed-dose alert.
      await tx.alert.updateMany({ where: { doseEventId: dose.id, readAt: null }, data: { readAt: now } });
    }
    return tx.doseEvent.findUniqueOrThrow({ where: { id: dose.id }, include: { medication: true } });
  });

  await maybeCreateRefillAlert(dose.medicationId);
  return { dose: updated, alreadyTaken: false };
}

export async function snoozeDose(ownerId: string, doseId: string, minutes: number, now = new Date()) {
  const dose = await getOwnedDose(ownerId, doseId);
  if (dose.status === "TAKEN") throw new ApiError(409, "BAD_REQUEST", "This dose is already taken.");
  if (effectiveStatus(dose, now) === "MISSED") {
    throw new ApiError(409, "BAD_REQUEST", "This dose was missed. Mark it as taken if it was taken late.");
  }
  return db.doseEvent.update({
    where: { id: dose.id },
    data: { status: "SNOOZED", snoozedUntil: new Date(now.getTime() + minutes * 60_000) },
    include: { medication: true },
  });
}

export type ScheduleItem = {
  doseId: string;
  medicationId: string;
  name: string;
  strength: string;
  form: string;
  foodRelation: string;
  notes: string | null;
  time: string;
  scheduledAt: Date;
  status: string;
  takenAt: Date | null;
  snoozedUntil: Date | null;
};

/** All doses on one local calendar day for a profile, in time order. */
export async function scheduleForDate(
  profile: { id: string; timezone: string },
  date: string | undefined,
  now = new Date(),
): Promise<{ date: string; timezone: string; items: ScheduleItem[] }> {
  const day = date ?? ymdInZone(now, profile.timezone);
  const from = zonedTimeToUtc(day, "00:00", profile.timezone);
  const to = zonedTimeToUtc(addDaysYmd(day, 1), "00:00", profile.timezone);
  const doses = await db.doseEvent.findMany({
    where: { profileId: profile.id, scheduledAt: { gte: from, lt: to } },
    include: { medication: true },
    orderBy: { scheduledAt: "asc" },
  });
  return {
    date: day,
    timezone: profile.timezone,
    items: doses.map((d) => ({
      doseId: d.id,
      medicationId: d.medicationId,
      name: d.medication.name,
      strength: d.medication.strength,
      form: d.medication.form,
      foodRelation: d.medication.foodRelation,
      notes: d.medication.notes,
      time: hhmmInZone(d.scheduledAt, profile.timezone),
      scheduledAt: d.scheduledAt,
      status: effectiveStatus(d, now),
      takenAt: d.takenAt,
      snoozedUntil: d.snoozedUntil,
    })),
  };
}

export async function adherenceReport(
  profile: { id: string; timezone: string },
  range: number,
  now = new Date(),
): Promise<AdherenceReport & { medications: Record<string, string> }> {
  const from = zonedTimeToUtc(addDaysYmd(ymdInZone(now, profile.timezone), -(range - 1)), "00:00", profile.timezone);
  const doses = await db.doseEvent.findMany({
    where: { profileId: profile.id, scheduledAt: { gte: from, lte: now } },
    select: { medicationId: true, scheduledAt: true, status: true, snoozedUntil: true },
  });
  const report = computeAdherence(doses, now, profile.timezone, range);
  const meds = await db.medication.findMany({
    where: { id: { in: Object.keys(report.byMedication) } },
    select: { id: true, name: true },
  });
  return { ...report, medications: Object.fromEntries(meds.map((m) => [m.id, m.name])) };
}
