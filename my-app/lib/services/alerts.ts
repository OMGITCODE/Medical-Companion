import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import type { Prisma } from "@/lib/generated/prisma/client";
import { sendPush } from "@/lib/notify";
import { needsRefill, refillMessage } from "@/lib/tracking/adherence";

type Tx = Prisma.TransactionClient;

/**
 * Creates a REFILL alert (and push) when a medicine is at/below its threshold,
 * unless an unread refill alert for that medicine already exists. Returns true if created.
 */
export async function maybeCreateRefillAlert(
  medicationId: string,
  client: Tx | typeof db = db,
): Promise<boolean> {
  const med = await client.medication.findUnique({
    where: { id: medicationId },
    include: { profile: { select: { id: true, ownerId: true, language: true } } },
  });
  if (!med || !med.active || !needsRefill(med.pillsRemaining, med.refillThreshold)) return false;
  const open = await client.alert.count({ where: { medicationId, type: "REFILL", readAt: null } });
  if (open > 0) return false;
  const message = refillMessage(med.profile.language, med, med.pillsRemaining ?? 0);
  await client.alert.create({ data: { profileId: med.profileId, medicationId, type: "REFILL", message } });
  await sendPush(med.profile.ownerId, {
    type: "REFILL",
    title: med.profile.language === "hi" ? "दवा दोबारा मँगवाएँ" : "Refill needed",
    body: message,
    data: { profileId: med.profileId, medicationId },
  });
  return true;
}

export async function listAlerts(
  ownerId: string,
  opts: { unreadOnly: boolean; profileId?: string; limit: number },
) {
  return db.alert.findMany({
    where: {
      profile: { ownerId },
      ...(opts.profileId ? { profileId: opts.profileId } : {}),
      ...(opts.unreadOnly ? { readAt: null } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: opts.limit,
    include: { profile: { select: { name: true } } },
  });
}

export async function markAlertRead(ownerId: string, alertId: string) {
  const alert = await db.alert.findFirst({ where: { id: alertId, profile: { ownerId } } });
  if (!alert) throw new ApiError(404, "NOT_FOUND", "Alert not found.");
  if (alert.readAt) return alert;
  return db.alert.update({ where: { id: alertId }, data: { readAt: new Date() } });
}
