import { db } from "@/lib/db";
import { sendPush } from "@/lib/notify";
import { maybeCreateRefillAlert } from "@/lib/services/alerts";
import { topUpDoses } from "@/lib/services/medications";
import { hhmmInZone } from "@/lib/schedule/time";
import { MISSED_GRACE_MS, missedDoseMessage } from "@/lib/tracking/adherence";

/** Doses older than this are marked MISSED silently (no alert storm after downtime). */
const ALERT_LOOKBACK_MS = 24 * 60 * 60 * 1000;

export type CheckMissedResult = {
  markedMissed: number;
  missedAlerts: number;
  refillAlerts: number;
  coursesEnded: number;
  dosesCreated: number;
};

/**
 * Idempotent maintenance job (POST /api/jobs/check-missed, every ~5 min):
 *  1. PENDING doses 30 min past their time, and SNOOZED doses 30 min past the snooze → MISSED,
 *     with a MISSED_DOSE alert + push to the caregiver (one alert per dose, enforced by a unique key);
 *  2. ends finished courses (endDate passed → inactive);
 *  3. refill check: pillsRemaining <= refillThreshold → REFILL alert (one open alert per medicine);
 *  4. tops up DoseEvents so every active medicine has the next 7 days scheduled.
 */
export async function runCheckMissed(now = new Date()): Promise<CheckMissedResult> {
  const cutoff = new Date(now.getTime() - MISSED_GRACE_MS);

  // 1. Missed doses.
  const overdue = await db.doseEvent.findMany({
    where: {
      OR: [
        { status: "PENDING", scheduledAt: { lt: cutoff } },
        { status: "SNOOZED", snoozedUntil: { lt: cutoff } },
      ],
    },
    select: { id: true },
  });
  const ids = overdue.map((d) => d.id);
  let markedMissed = 0;
  let missedAlerts = 0;
  if (ids.length > 0) {
    // Status guard: a dose marked TAKEN in the meantime is left alone.
    const res = await db.doseEvent.updateMany({
      where: { id: { in: ids }, status: { in: ["PENDING", "SNOOZED"] } },
      data: { status: "MISSED" },
    });
    markedMissed = res.count;

    const recent = await db.doseEvent.findMany({
      where: {
        id: { in: ids },
        status: "MISSED",
        scheduledAt: { gte: new Date(now.getTime() - ALERT_LOOKBACK_MS) },
      },
      include: {
        medication: { select: { name: true, strength: true } },
        profile: { select: { id: true, name: true, ownerId: true, language: true, timezone: true } },
      },
    });
    for (const d of recent) {
      const time = hhmmInZone(d.scheduledAt, d.profile.timezone);
      const message = missedDoseMessage(d.profile.language, d.profile.name, d.medication, time);
      const created = await db.alert.createMany({
        data: [{ profileId: d.profileId, medicationId: d.medicationId, doseEventId: d.id, type: "MISSED_DOSE", message }],
        skipDuplicates: true, // doseEventId is unique: re-runs never duplicate
      });
      if (created.count === 1) {
        missedAlerts += 1;
        await sendPush(d.profile.ownerId, {
          type: "MISSED_DOSE",
          title: d.profile.language === "hi" ? "खुराक छूट गई" : "Missed dose",
          body: message,
          data: { profileId: d.profileId, medicationId: d.medicationId, doseEventId: d.id },
        });
      }
    }
  }

  // 2. Finished courses.
  const ended = await db.medication.updateMany({
    where: { active: true, endDate: { lt: now } },
    data: { active: false },
  });

  // 3. Refill check.
  const low = await db.medication.findMany({
    where: { active: true, pillsRemaining: { not: null, lte: db.medication.fields.refillThreshold } },
    select: { id: true },
  });
  let refillAlerts = 0;
  for (const m of low) if (await maybeCreateRefillAlert(m.id)) refillAlerts += 1;

  // 4. Keep 7 days of doses scheduled.
  const active = await db.medication.findMany({
    where: { active: true, NOT: { timesOfDay: { isEmpty: true } } },
    include: { profile: { select: { timezone: true } } },
  });
  let dosesCreated = 0;
  for (const m of active) dosesCreated += await topUpDoses(m, m.profile.timezone, now);

  return { markedMissed, missedAlerts, refillAlerts, coursesEnded: ended.count, dosesCreated };
}
