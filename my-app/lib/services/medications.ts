import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import type { Medication } from "@/lib/generated/prisma/client";
import { maybeCreateRefillAlert } from "@/lib/services/alerts";
import { buildSchedule, courseWindow, doseTimesBetween } from "@/lib/schedule/buildSchedule";
import { parseFrequency } from "@/lib/schedule/frequency";
import { addDaysYmd, ymdInZone, zonedTimeToUtc } from "@/lib/schedule/time";
import { isSchedulable, FREQUENCY_ERROR, DURATION_ERROR } from "@/lib/agent/schemas";
import type { MedicationCreateInput, MedicationUpdateInput } from "@/lib/validation/medication";

export const DOSE_HORIZON_DAYS = 7;
const HORIZON_MS = DOSE_HORIZON_DAYS * 24 * 60 * 60 * 1000;

type ProfileRef = { id: string; timezone: string };

export async function listMedications(profileId: string, includeInactive: boolean) {
  return db.medication.findMany({
    where: { profileId, ...(includeInactive ? {} : { active: true }) },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: { precautions: { select: { id: true, text: true, severity: true } } },
  });
}

async function getOwnedMedication(profileId: string, medicationId: string): Promise<Medication> {
  const med = await db.medication.findFirst({ where: { id: medicationId, profileId } });
  if (!med) throw new ApiError(404, "NOT_FOUND", "Medicine not found.");
  return med;
}

/** Create future DoseEvents (now → +7 days) for a medicine; existing slots are skipped. */
export async function topUpDoses(
  med: Pick<Medication, "id" | "profileId" | "timesOfDay" | "startDate" | "endDate" | "active">,
  timeZone: string,
  now = new Date(),
): Promise<number> {
  if (!med.active || med.timesOfDay.length === 0) return 0;
  const times = doseTimesBetween(med, now, new Date(now.getTime() + HORIZON_MS), timeZone);
  if (times.length === 0) return 0;
  const res = await db.doseEvent.createMany({
    data: times.map((scheduledAt) => ({ medicationId: med.id, profileId: med.profileId, scheduledAt })),
    skipDuplicates: true,
  });
  return res.count;
}

/** Remove not-yet-due PENDING/SNOOZED doses (history is kept). */
async function clearFutureDoses(medicationId: string, now: Date): Promise<void> {
  await db.doseEvent.deleteMany({
    where: { medicationId, status: { in: ["PENDING", "SNOOZED"] }, scheduledAt: { gt: now } },
  });
}

export async function createMedication(profile: ProfileRef, input: MedicationCreateInput, now = new Date()) {
  const [entry] = buildSchedule([input]);
  const { startDate, endDate } = courseWindow(entry.durationDays, entry.ongoing, now, profile.timezone);
  const med = await db.medication.create({
    data: {
      profileId: profile.id,
      name: input.name,
      genericName: input.genericName,
      indication: input.indication,
      strength: entry.strength,
      form: entry.form,
      frequency: entry.frequencyLabel,
      timesOfDay: entry.timesOfDay,
      foodRelation: entry.foodRelation,
      startDate,
      endDate,
      pillsRemaining: input.pillsRemaining,
      refillThreshold: input.refillThreshold ?? 5,
      notes: input.notes,
    },
  });
  await topUpDoses(med, profile.timezone, now);
  await maybeCreateRefillAlert(med.id);
  return med;
}

/**
 * Partial update. If timing changes (frequency / times / food / duration), future pending
 * doses are regenerated from the new schedule; taken/missed history is untouched.
 */
export async function updateMedication(profile: ProfileRef, input: MedicationUpdateInput, now = new Date()) {
  const med = await getOwnedMedication(profile.id, input.id);
  const timingChanged =
    input.frequency !== undefined || input.timesOfDay !== undefined || input.foodRelation !== undefined;
  const durationChanged = input.durationDays !== undefined || input.ongoing !== undefined;

  let timesOfDay = med.timesOfDay;
  let frequency = input.frequency ?? med.frequency;
  if (timingChanged) {
    const explicit = input.timesOfDay ?? (input.frequency === undefined && !parseFrequency(med.frequency) ? med.timesOfDay : null);
    if (!isSchedulable({ frequency, timesOfDay: explicit })) {
      throw new ApiError(400, "VALIDATION_ERROR", FREQUENCY_ERROR, [{ path: "frequency", message: FREQUENCY_ERROR }]);
    }
    const [entry] = buildSchedule([
      {
        name: med.name,
        genericName: med.genericName,
        strength: input.strength ?? med.strength,
        form: input.form ?? med.form,
        frequency,
        timesOfDay: explicit,
        foodRelation: input.foodRelation ?? med.foodRelation,
        durationDays: null,
        ongoing: true,
        pillsRemaining: null,
        notes: null,
      },
    ]);
    timesOfDay = entry.timesOfDay;
    frequency = entry.frequencyLabel;
  }

  let endDate = med.endDate;
  if (durationChanged) {
    const ongoing = input.ongoing ?? med.endDate === null;
    const days = input.durationDays ?? null;
    if (!ongoing && days === null) {
      throw new ApiError(400, "VALIDATION_ERROR", DURATION_ERROR, [{ path: "durationDays", message: DURATION_ERROR }]);
    }
    endDate =
      ongoing || days === null
        ? null
        : zonedTimeToUtc(addDaysYmd(ymdInZone(med.startDate, profile.timezone), days - 1), "23:59", profile.timezone);
  }

  const updated = await db.medication.update({
    where: { id: med.id },
    data: {
      name: input.name,
      genericName: input.genericName,
      indication: input.indication,
      strength: input.strength,
      form: input.form,
      foodRelation: input.foodRelation,
      pillsRemaining: input.pillsRemaining,
      refillThreshold: input.refillThreshold,
      notes: input.notes,
      active: input.active,
      frequency,
      timesOfDay,
      endDate,
    },
  });

  if (timingChanged || durationChanged || input.active !== undefined) {
    await clearFutureDoses(med.id, now);
    await topUpDoses(updated, profile.timezone, now);
  }
  if (input.pillsRemaining !== undefined || input.refillThreshold !== undefined) {
    // Topping up the count resolves an open refill alert; going low raises one.
    if (!(updated.pillsRemaining !== null && updated.pillsRemaining <= updated.refillThreshold)) {
      await db.alert.updateMany({ where: { medicationId: med.id, type: "REFILL", readAt: null }, data: { readAt: now } });
    }
    await maybeCreateRefillAlert(med.id);
  }
  return updated;
}

/** "Delete" = deactivate: keeps dose history for adherence, removes future doses. */
export async function deactivateMedication(profile: ProfileRef, medicationId: string, now = new Date()) {
  const med = await getOwnedMedication(profile.id, medicationId);
  await clearFutureDoses(med.id, now);
  return db.medication.update({ where: { id: med.id }, data: { active: false } });
}
