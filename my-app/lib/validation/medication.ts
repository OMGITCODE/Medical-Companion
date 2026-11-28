import { z } from "zod";
import { DURATION_ERROR, FREQUENCY_ERROR, isSchedulable, medicationFields } from "@/lib/agent/schemas";
import { YMD_RE } from "@/lib/schedule/time";

const refillThreshold = z.number().int().min(0).max(1000);

/** POST /api/profiles/[id]/medications: add a medicine by hand (same rules as the confirmation card). */
export const medicationCreateSchema = z
  .object({ ...medicationFields, refillThreshold: refillThreshold.optional() })
  .refine(isSchedulable, { message: FREQUENCY_ERROR, path: ["frequency"] })
  .refine((m) => m.ongoing || m.durationDays !== null, { message: DURATION_ERROR, path: ["durationDays"] });

/** PATCH /api/profiles/[id]/medications: partial update of one medicine, by id. */
export const medicationUpdateSchema = z
  .object({
    id: z.string().min(1),
    indication: medicationFields.indication.nullable(),
    name: medicationFields.name.optional(),
    genericName: medicationFields.genericName.optional(),
    strength: medicationFields.strength.optional(),
    form: medicationFields.form.optional(),
    frequency: medicationFields.frequency.optional(),
    timesOfDay: medicationFields.timesOfDay.optional(),
    foodRelation: medicationFields.foodRelation.optional(),
    durationDays: medicationFields.durationDays.optional(),
    ongoing: medicationFields.ongoing.optional(),
    pillsRemaining: medicationFields.pillsRemaining.optional(),
    notes: medicationFields.notes.optional(),
    refillThreshold: refillThreshold.optional(),
    active: z.boolean().optional(),
  })
  .strict();

export type MedicationCreateInput = z.infer<typeof medicationCreateSchema>;
export type MedicationUpdateInput = z.infer<typeof medicationUpdateSchema>;

export const scheduleQuerySchema = z.object({
  date: z.string().regex(YMD_RE, "Use YYYY-MM-DD").optional(),
});

export const adherenceQuerySchema = z.object({
  range: z
    .string()
    .regex(/^\d{1,2}d$/, "Use a range like 7d or 30d")
    .default("7d")
    .transform((r) => Number(r.slice(0, -1)))
    .refine((n) => n >= 1 && n <= 90, "Range must be 1d–90d"),
});

export const snoozeSchema = z.object({
  minutes: z.number().int().min(5, "At least 5 minutes").max(120, "At most 2 hours").default(15),
});
