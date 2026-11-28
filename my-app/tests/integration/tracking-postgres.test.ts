/**
 * Phase 4 against the real database: manual medicine, schedule, taken / snooze,
 * pill count + refill alert, missed-dose job (idempotent), top-up, adherence, sync.
 *   RUN_DB_TESTS=1 npm test
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { runCheckMissed } from "@/lib/jobs/check-missed";
import { setNotifier, type PushPayload } from "@/lib/notify";
import { getPgPool } from "@/lib/pg-pool";
import { listAlerts, markAlertRead } from "@/lib/services/alerts";
import { adherenceReport, markDoseTaken, scheduleForDate, snoozeDose } from "@/lib/services/doses";
import { createMedication, deactivateMedication, updateMedication } from "@/lib/services/medications";
import { buildSync } from "@/lib/services/sync";

const enabled = process.env.RUN_DB_TESTS === "1";
const HOUR = 60 * 60 * 1000;

describe.skipIf(!enabled)("tracking + Postgres", () => {
  const pushes: PushPayload[] = [];
  let userId = "";
  let profile = { id: "", timezone: "Asia/Kolkata" };

  beforeAll(async () => {
    setNotifier({ sendPush: async (_u, p) => void pushes.push(p) });
    const u = await db.user.create({
      data: { name: "IT", email: `track-${crypto.randomUUID()}@medcompanion.test`, passwordHash: "x" },
    });
    userId = u.id;
    const p = await db.profile.create({ data: { ownerId: u.id, name: "Nani", timezone: "Asia/Kolkata" } });
    profile = { id: p.id, timezone: p.timezone };
  });

  afterAll(async () => {
    if (userId) await db.user.delete({ where: { id: userId } });
    await getPgPool().end();
  });

  it("runs the whole tracking loop", async () => {
    // Add by hand: 3 times a day before food, 7 pills left, refill at 5.
    const med = await createMedication(profile, {
      name: "Glimepiride",
      genericName: null,
      strength: "1 mg",
      form: "TABLET",
      frequency: "TDS",
      timesOfDay: null,
      foodRelation: "BEFORE_FOOD",
      durationDays: null,
      ongoing: true,
      pillsRemaining: 7,
      notes: null,
      refillThreshold: 5,
    });
    expect(med.timesOfDay).toEqual(["07:30", "13:30", "20:30"]);
    const future = await db.doseEvent.count({ where: { medicationId: med.id } });
    expect(future).toBeGreaterThanOrEqual(19); // ~3 a day for 7 days

    // Simulate two doses earlier today that weren't taken (and one 10 minutes ago).
    const now = new Date();
    const old1 = await db.doseEvent.create({ data: { medicationId: med.id, profileId: profile.id, scheduledAt: new Date(now.getTime() - 3 * HOUR) } });
    const old2 = await db.doseEvent.create({ data: { medicationId: med.id, profileId: profile.id, scheduledAt: new Date(now.getTime() - 2 * HOUR) } });
    const recent = await db.doseEvent.create({ data: { medicationId: med.id, profileId: profile.id, scheduledAt: new Date(now.getTime() - 10 * 60_000) } });

    // Taken: decrements pills (7 -> 6), idempotent on a second tap.
    const t1 = await markDoseTaken(userId, old1.id);
    expect(t1.dose.status).toBe("TAKEN");
    expect(t1.dose.medication.pillsRemaining).toBe(6);
    const t2 = await markDoseTaken(userId, old1.id);
    expect(t2.alreadyTaken).toBe(true);
    expect((await db.medication.findUniqueOrThrow({ where: { id: med.id } })).pillsRemaining).toBe(6);

    // Snooze the recent one; snoozing a taken dose is refused.
    const s = await snoozeDose(userId, recent.id, 15);
    expect(s.status).toBe("SNOOZED");
    await expect(snoozeDose(userId, old1.id, 15)).rejects.toThrow(/already taken/);

    // Job: old2 becomes MISSED with exactly one alert + push; the snoozed dose is left alone.
    const r1 = await runCheckMissed();
    expect(r1.markedMissed).toBeGreaterThanOrEqual(1);
    expect((await db.doseEvent.findUniqueOrThrow({ where: { id: old2.id } })).status).toBe("MISSED");
    expect((await db.doseEvent.findUniqueOrThrow({ where: { id: recent.id } })).status).toBe("SNOOZED");
    const missedAlerts = await db.alert.findMany({ where: { profileId: profile.id, type: "MISSED_DOSE" } });
    expect(missedAlerts).toHaveLength(1);
    expect(missedAlerts[0].message).toMatch(/^Nani missed Glimepiride 1 mg at \d\d:\d\d\.$/);
    expect(pushes.some((p) => p.type === "MISSED_DOSE")).toBe(true);

    // Re-running is idempotent.
    const r2 = await runCheckMissed();
    expect(r2.missedAlerts).toBe(0);
    expect(await db.alert.count({ where: { profileId: profile.id, type: "MISSED_DOSE" } })).toBe(1);

    // Taking a missed dose late resolves its alert.
    await markDoseTaken(userId, old2.id);
    expect((await db.alert.findUniqueOrThrow({ where: { id: missedAlerts[0].id } })).readAt).not.toBeNull();

    // Pills 5 <= threshold 5 -> one refill alert, not repeated by the job.
    const refills = await db.alert.findMany({ where: { medicationId: med.id, type: "REFILL" } });
    expect(refills).toHaveLength(1);
    expect(refills[0].message).toContain("5 left");
    await runCheckMissed();
    expect(await db.alert.count({ where: { medicationId: med.id, type: "REFILL", readAt: null } })).toBe(1);

    // Refilling (PATCH pillsRemaining) closes the refill alert.
    await updateMedication(profile, { id: med.id, pillsRemaining: 60 });
    expect(await db.alert.count({ where: { medicationId: med.id, type: "REFILL", readAt: null } })).toBe(0);

    // Changing timing regenerates only future doses; history stays.
    await updateMedication(profile, { id: med.id, frequency: "once daily", foodRelation: "AFTER_FOOD" });
    const after = await db.medication.findUniqueOrThrow({ where: { id: med.id } });
    expect(after.timesOfDay).toEqual(["08:00"]);
    const pendingTimes = await db.doseEvent.findMany({
      where: { medicationId: med.id, status: "PENDING", scheduledAt: { gt: new Date() } },
    });
    expect(pendingTimes.length).toBeGreaterThanOrEqual(6);
    expect(pendingTimes.length).toBeLessThanOrEqual(8);
    expect(await db.doseEvent.count({ where: { id: { in: [old1.id, old2.id] } } })).toBe(2);

    // Today's schedule + adherence.
    const today = await scheduleForDate(profile, undefined);
    expect(today.items.some((i) => i.doseId === old1.id && i.status === "TAKEN")).toBe(true);
    const adh = await adherenceReport(profile, 7);
    expect(adh.overall.taken).toBeGreaterThanOrEqual(2);
    expect(adh.medications[med.id]).toBe("Glimepiride");

    // Alerts API helpers.
    const alerts = await listAlerts(userId, { unreadOnly: false, profileId: profile.id, limit: 50 });
    expect(alerts.length).toBeGreaterThanOrEqual(2);
    await markAlertRead(userId, alerts[0].id);

    // Sync: full snapshot, then an incremental one that only has newer changes.
    const full = await buildSync(userId, null);
    expect(full.full).toBe(true);
    expect(full.profileIds).toEqual([profile.id]);
    expect(full.medications.map((m) => m.id)).toContain(med.id);
    const since = new Date(full.serverTime);
    await new Promise((r) => setTimeout(r, 20));
    await markDoseTaken(userId, recent.id);
    const inc = await buildSync(userId, since);
    expect(inc.full).toBe(false);
    expect(inc.doseEvents.map((d) => d.id)).toContain(recent.id);
    expect(inc.profiles).toEqual([]);

    // Deactivate: future doses removed, history kept, job won't top it up.
    await deactivateMedication(profile, med.id);
    expect(await db.doseEvent.count({ where: { medicationId: med.id, status: "PENDING", scheduledAt: { gt: new Date() } } })).toBe(0);
    await runCheckMissed();
    expect(await db.doseEvent.count({ where: { medicationId: med.id, status: "PENDING", scheduledAt: { gt: new Date() } } })).toBe(0);

    // Ownership: another user can't touch these doses.
    await expect(markDoseTaken("someone-else", old1.id)).rejects.toThrow(/not found/i);
  });
});
