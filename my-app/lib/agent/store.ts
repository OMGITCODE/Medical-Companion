import "server-only";
import { db } from "@/lib/db";
import type { AgentStore } from "@/lib/agent/deps";
import { courseWindow, doseTimesBetween } from "@/lib/schedule/buildSchedule";

export const DOSE_HORIZON_DAYS = 7;

export const prismaAgentStore: AgentStore = {
  async loadProfileContext(profileId) {
    const p = await db.profile.findUnique({
      where: { id: profileId },
      include: {
        medications: { where: { active: true }, orderBy: { name: "asc" } },
        readings: { orderBy: { measuredAt: "desc" }, take: 12 },
        memoryNotes: { orderBy: { createdAt: "desc" }, take: 20 },
      },
    });
    if (!p) return null;
    return {
      id: p.id,
      name: p.name,
      age: p.age,
      gender: p.gender,
      conditions: p.conditions,
      allergies: p.allergies,
      language: p.language,
      timezone: p.timezone,
      recentReadings: p.readings.map((r) => ({
        kind: r.kind,
        value: r.value,
        value2: r.value2,
        unit: r.unit,
        context: r.context,
        measuredAt: r.measuredAt.toISOString(),
      })),
      memoryNotes: p.memoryNotes.map((n) => ({
        text: n.text,
        category: n.category,
        createdAt: n.createdAt.toISOString(),
      })),
      medications: p.medications.map((m) => ({
        id: m.id,
        name: m.name,
        genericName: m.genericName,
        strength: m.strength,
        form: m.form,
        frequency: m.frequency,
        timesOfDay: m.timesOfDay,
        foodRelation: m.foodRelation,
      })),
    };
  },

  async saveMemory({ profileId, readings, facts, threadId }) {
    if (readings.length > 0) {
      await db.healthReading.createMany({
        data: readings.map((r) => ({
          profileId,
          kind: r.kind,
          value: r.value,
          value2: r.value2,
          unit: r.unit,
          context: r.context,
          measuredAt: r.measuredAt,
          source: "CHAT" as const,
          note: r.note,
          threadId,
        })),
      });
    }
    const notes: string[] = [];
    for (const f of facts) {
      const text = f.text.trim().slice(0, 300);
      const exists = await db.memoryNote.count({
        where: { profileId, text: { equals: text, mode: "insensitive" } },
      });
      if (exists > 0) continue;
      await db.memoryNote.create({ data: { profileId, text, category: f.category, source: "CHAT", threadId } });
      notes.push(text);
    }
    return { readings: readings.length, notes };
  },

  async saveIntake({ profile, meds, schedule, precautions, now }) {
    const horizon = new Date(now.getTime() + DOSE_HORIZON_DAYS * 24 * 60 * 60 * 1000);
    return db.$transaction(async (tx) => {
      const created: { id: string; name: string }[] = [];
      let doseEventCount = 0;

      for (let i = 0; i < meds.length; i++) {
        const med = meds[i];
        const entry = schedule[i];
        const { startDate, endDate } = courseWindow(entry.durationDays, entry.ongoing, now, profile.timezone);
        const row = await tx.medication.create({
          data: {
            profileId: profile.id,
            name: med.name,
            genericName: med.genericName,
            strength: entry.strength,
            form: entry.form,
            frequency: entry.frequencyLabel,
            timesOfDay: entry.timesOfDay,
            foodRelation: entry.foodRelation,
            startDate,
            endDate,
            pillsRemaining: med.pillsRemaining,
            notes: med.notes,
            indication: med.indication,
          },
          select: { id: true, name: true },
        });
        created.push(row);

        // Only future doses: a dose earlier today was not "missed", it predates the medicine.
        const times = doseTimesBetween({ timesOfDay: entry.timesOfDay, startDate, endDate }, now, horizon, profile.timezone);
        if (times.length > 0) {
          const res = await tx.doseEvent.createMany({
            data: times.map((scheduledAt) => ({ medicationId: row.id, profileId: profile.id, scheduledAt })),
            skipDuplicates: true,
          });
          doseEventCount += res.count;
        }
      }

      const byName = new Map(created.map((m) => [m.name.toLowerCase(), m.id]));
      if (precautions.length > 0) {
        await tx.precaution.createMany({
          data: precautions.map((p) => ({
            profileId: profile.id,
            medicationId: p.medicineName ? (byName.get(p.medicineName.toLowerCase()) ?? null) : null,
            text: p.text,
            severity: p.severity,
          })),
        });
      }

      return { medications: created, doseEventCount };
    });
  },
};
