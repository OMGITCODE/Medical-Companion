import { db } from "@/lib/db";
import { formatPhone } from "@/lib/validation/phone";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Everything the Android app needs for offline mode.
 * - Without `since`: a full snapshot (profiles, all medicines, doses from 7 days ago to 7 days
 *   ahead, precautions, last 30 days of alerts).
 * - With `since`: only rows changed after it. `profileIds` is always the full current list, so
 *   the app can drop profiles deleted on another device. Medicines are never hard-deleted
 *   (they become `active: false`), so they sync as updates.
 * Use `serverTime` from the response as the next `since`.
 */
export async function buildSync(ownerId: string, since: Date | null, now = new Date()) {
  const changed = since ? { gt: since } : undefined;
  const profiles = await db.profile.findMany({ where: { ownerId }, orderBy: { createdAt: "asc" } });
  const profileIds = profiles.map((p) => p.id);
  const inProfiles = { profileId: { in: profileIds } };

  const [user, medications, doseEvents, precautions, alerts, readings, memoryNotes] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: ownerId }, select: { id: true, name: true, email: true, phone: true } }),
    db.medication.findMany({ where: { ...inProfiles, ...(changed ? { updatedAt: changed } : {}) } }),
    db.doseEvent.findMany({
      where: {
        ...inProfiles,
        ...(changed
          ? { updatedAt: changed }
          : { scheduledAt: { gte: new Date(now.getTime() - 7 * DAY), lte: new Date(now.getTime() + 8 * DAY) } }),
      },
      orderBy: { scheduledAt: "asc" },
    }),
    db.precaution.findMany({ where: { ...inProfiles, ...(changed ? { createdAt: changed } : {}) } }),
    db.alert.findMany({
      where: { ...inProfiles, ...(changed ? { updatedAt: changed } : { createdAt: { gte: new Date(now.getTime() - 30 * DAY) } }) },
      orderBy: { createdAt: "desc" },
    }),
    db.healthReading.findMany({
      where: { ...inProfiles, ...(changed ? { updatedAt: changed } : { measuredAt: { gte: new Date(now.getTime() - 90 * DAY) } }) },
      orderBy: { measuredAt: "desc" },
    }),
    db.memoryNote.findMany({ where: { ...inProfiles, ...(changed ? { updatedAt: changed } : {}) } }),
  ]);

  return {
    serverTime: now.toISOString(),
    full: since === null,
    user: { ...user, phoneDisplay: formatPhone(user.phone) },
    profileIds,
    profiles: since ? profiles.filter((p) => p.updatedAt > since) : profiles,
    medications,
    doseEvents,
    precautions,
    alerts,
    readings,
    memoryNotes,
  };
}
