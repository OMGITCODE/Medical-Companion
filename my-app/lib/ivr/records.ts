import { db } from "@/lib/db";

/** The caller's own record, limited to current, active prescriptions. Null if the profile is not on this number. */
export async function loadRecord(profileId: string, phone: string, now = new Date()) {
  return db.profile.findFirst({
    where: { id: profileId, owner: { phone } },
    select: {
      name: true, ivrCredential: { select: { hash: true } }, conditions: true, allergies: true,
      medications: {
        where: { active: true, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] },
        select: { name: true, strength: true, genericName: true, indication: true, frequency: true, timesOfDay: true, foodRelation: true },
        orderBy: { name: "asc" },
      },
    },
  });
}
