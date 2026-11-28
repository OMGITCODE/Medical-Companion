import { z } from "zod";
import { MEMORY_CATEGORIES } from "@/lib/agent/schemas";
import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";

export const READING_KINDS = ["BLOOD_SUGAR", "BLOOD_PRESSURE", "PULSE", "SPO2", "WEIGHT", "TEMPERATURE"] as const;
const READING_UNITS: Record<(typeof READING_KINDS)[number], string> = {
  BLOOD_SUGAR: "mg/dL",
  BLOOD_PRESSURE: "mmHg",
  PULSE: "bpm",
  SPO2: "%",
  WEIGHT: "kg",
  TEMPERATURE: "°F",
};
const RANGES: Record<(typeof READING_KINDS)[number], [number, number]> = {
  BLOOD_SUGAR: [20, 700],
  BLOOD_PRESSURE: [60, 260],
  PULSE: [25, 230],
  SPO2: [50, 100],
  WEIGHT: [20, 250],
  TEMPERATURE: [93, 110],
};

/** Manual / device reading. Units are fixed per kind (mg/dL, mmHg, bpm, %, kg, °F). */
export const readingCreateSchema = z
  .object({
    kind: z.enum(READING_KINDS),
    value: z.number(),
    value2: z.number().nullable().optional(),
    context: z.enum(["FASTING", "AFTER_MEAL", "BEDTIME", "RANDOM"]).nullable().optional(),
    measuredAt: z.iso.datetime().optional(),
    note: z.string().trim().max(300).nullable().optional(),
    source: z.enum(["MANUAL", "DEVICE"]).default("MANUAL"),
  })
  .superRefine((r, ctx) => {
    const [lo, hi] = RANGES[r.kind];
    if (r.value < lo || r.value > hi) ctx.addIssue({ code: "custom", path: ["value"], message: `Must be between ${lo} and ${hi}.` });
    if (r.kind === "BLOOD_PRESSURE" && (r.value2 == null || r.value2 < 30 || r.value2 >= r.value)) {
      ctx.addIssue({ code: "custom", path: ["value2"], message: "Diastolic (lower number) is required and must be below systolic." });
    }
    if (r.context && r.kind !== "BLOOD_SUGAR") ctx.addIssue({ code: "custom", path: ["context"], message: "Only for blood sugar." });
  });

export const noteCreateSchema = z.object({
  text: z.string().trim().min(3).max(300),
  category: z.enum(MEMORY_CATEGORIES).default("OTHER"),
});

export async function getMemory(profileId: string, limit = 100) {
  const [readings, notes] = await Promise.all([
    db.healthReading.findMany({ where: { profileId }, orderBy: { measuredAt: "desc" }, take: limit }),
    db.memoryNote.findMany({ where: { profileId }, orderBy: { createdAt: "desc" }, take: limit }),
  ]);
  const latest: Partial<Record<(typeof READING_KINDS)[number], (typeof readings)[number]>> = {};
  for (const r of readings) latest[r.kind] ??= r;
  return { latest, readings, notes };
}

export async function addReading(profileId: string, input: z.infer<typeof readingCreateSchema>) {
  return db.healthReading.create({
    data: {
      profileId,
      kind: input.kind,
      value: input.value,
      value2: input.kind === "BLOOD_PRESSURE" ? (input.value2 ?? null) : null,
      unit: READING_UNITS[input.kind],
      context: input.context ?? null,
      measuredAt: input.measuredAt ? new Date(input.measuredAt) : new Date(),
      note: input.note ?? null,
      source: input.source,
    },
  });
}

export async function addNote(profileId: string, input: z.infer<typeof noteCreateSchema>) {
  return db.memoryNote.create({ data: { profileId, text: input.text, category: input.category, source: "MANUAL" } });
}

export async function deleteReading(profileId: string, id: string): Promise<void> {
  const res = await db.healthReading.deleteMany({ where: { id, profileId } });
  if (res.count === 0) throw new ApiError(404, "NOT_FOUND", "Reading not found.");
}

export async function deleteNote(profileId: string, id: string): Promise<void> {
  const res = await db.memoryNote.deleteMany({ where: { id, profileId } });
  if (res.count === 0) throw new ApiError(404, "NOT_FOUND", "Note not found.");
}
