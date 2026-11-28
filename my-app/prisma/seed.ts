import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";
import { pgPoolConfig } from "../lib/pg-url";
import { addDaysYmd, ymdInZone, zonedTimeToUtc } from "../lib/schedule/time";

const db = new PrismaClient({
  adapter: new PrismaPg(pgPoolConfig()), // same TLS handling as the app (Supabase etc.)
});

export const DEMO_EMAIL = "demo@medcompanion.test";
export const DEMO_PASSWORD = "demo1234";
/** Deliberately not a real mobile (Indian mobiles never start with 1). */
export const DEMO_PHONE = "+911234567890";

const TZ = "Asia/Kolkata";

/** Today (in the profile's zone) at HH:MM, shifted by `dayOffset` days. */
function at(time: string, dayOffset = 0): Date {
  return zonedTimeToUtc(addDaysYmd(ymdInZone(new Date(), TZ), dayOffset), time, TZ);
}

async function main(): Promise<void> {
  // Idempotent, and keeps the demo user's id stable so existing sessions stay valid.
  // Re-seeding wipes the demo profiles (cascades to meds, doses, alerts, chat threads).
  // Old LangGraph checkpoints for those threads become orphaned; harmless in dev.
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const user = await db.user.upsert({
    where: { email: DEMO_EMAIL },
    update: { name: "Demo Caregiver", passwordHash, phone: DEMO_PHONE },
    create: { name: "Demo Caregiver", email: DEMO_EMAIL, passwordHash, phone: DEMO_PHONE },
  });
  await db.profile.deleteMany({ where: { ownerId: user.id } });

  const mom = await db.profile.create({
    data: {
      ownerId: user.id,
      name: "Mom",
      age: 68,
      gender: "female",
      conditions: ["diabetes", "hypertension"],
      allergies: ["sulfa"],
      language: "en",
      voiceSpeed: 0.9,
    },
  });

  await db.profile.create({
    data: {
      ownerId: user.id,
      name: "Dad",
      age: 72,
      gender: "male",
      conditions: [],
      allergies: [],
      language: "hi",
    },
  });

  const metformin = await db.medication.create({
    data: {
      profileId: mom.id,
      name: "Metformin",
      genericName: "metformin hydrochloride",
      strength: "500 mg",
      form: "TABLET",
      frequency: "twice daily",
      timesOfDay: ["08:00", "21:00"],
      foodRelation: "AFTER_FOOD",
      startDate: at("00:00", -14),
      pillsRemaining: 20,
      refillThreshold: 5,
      notes: "Take with meals to reduce stomach upset.",
    },
  });

  const amlodipine = await db.medication.create({
    data: {
      profileId: mom.id,
      name: "Amlodipine",
      genericName: "amlodipine besylate",
      strength: "5 mg",
      form: "TABLET",
      frequency: "once daily",
      timesOfDay: ["08:00"],
      foodRelation: "ANY",
      startDate: at("00:00", -14),
      pillsRemaining: 4, // below threshold -> demo refill alert
      refillThreshold: 5,
    },
  });

  await db.precaution.createMany({
    data: [
      {
        profileId: mom.id,
        medicationId: metformin.id,
        text: "Take Metformin after meals. Avoid alcohol while on this medicine.",
        severity: "WARN",
      },
      {
        profileId: mom.id,
        medicationId: amlodipine.id,
        text: "Stand up slowly if you feel dizzy. Avoid grapefruit juice.",
        severity: "INFO",
      },
    ],
  });

  // Dose events: 7 days of history + today + 7 days ahead.
  const doses: {
    medicationId: string;
    profileId: string;
    scheduledAt: Date;
    status: "PENDING" | "TAKEN" | "MISSED";
    takenAt: Date | null;
  }[] = [];
  const now = Date.now();
  for (const med of [metformin, amlodipine]) {
    for (let day = -7; day <= 7; day++) {
      for (const t of med.timesOfDay) {
        const scheduledAt = at(t, day);
        const past = scheduledAt.getTime() < now - 30 * 60_000;
        // Deterministic "mostly adherent" history: miss every 5th past dose.
        const missed = past && (day + t.length + med.name.length) % 5 === 0;
        doses.push({
          medicationId: med.id,
          profileId: mom.id,
          scheduledAt,
          status: past ? (missed ? "MISSED" : "TAKEN") : "PENDING",
          takenAt: past && !missed ? new Date(scheduledAt.getTime() + 10 * 60_000) : null,
        });
      }
    }
  }
  await db.doseEvent.createMany({ data: doses });

  await db.alert.create({
    data: {
      profileId: mom.id,
      type: "REFILL",
      message: "Amlodipine 5 mg is running low (4 left). Please arrange a refill.",
    },
  });

  console.log(`Seeded demo user ${DEMO_EMAIL} / ${DEMO_PASSWORD} with profiles Mom & Dad.`);
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
