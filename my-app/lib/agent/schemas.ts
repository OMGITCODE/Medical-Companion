import { z } from "zod";
import { parseFrequency } from "@/lib/schedule/frequency";
import { HHMM_RE } from "@/lib/schedule/time";

export const MEDICATION_FORMS = ["TABLET", "CAPSULE", "SYRUP", "INSULIN", "DROPS", "OTHER"] as const;
export const FOOD_RELATIONS = ["BEFORE_FOOD", "AFTER_FOOD", "WITH_FOOD", "ANY"] as const;
export const INTENTS = ["ADD_PRESCRIPTION", "ASK_QUESTION", "SMALL_TALK"] as const;
export const SEVERITIES = ["INFO", "WARN", "ASK_DOCTOR"] as const;

export type MedicationFormT = (typeof MEDICATION_FORMS)[number];
export type FoodRelationT = (typeof FOOD_RELATIONS)[number];
export type Intent = (typeof INTENTS)[number];
export type SeverityT = (typeof SEVERITIES)[number];

const hhmm = z.string().regex(HHMM_RE, "Use 24-hour HH:MM");

// ---------------------------------------------------------------------------
// LLM structured outputs. Kept loose (plain types, every key present, nullable)
// so they work with OpenAI strict JSON schema; we normalise afterwards.
// ---------------------------------------------------------------------------

export const MEMORY_CATEGORIES = ["CONDITION", "EVENT", "DOCTOR_INSTRUCTION", "ALLERGY", "PREFERENCE", "OTHER"] as const;
export type MemoryCategoryT = (typeof MEMORY_CATEGORIES)[number];

export const llmIntentSchema = z.object({
  intent: z.enum(INTENTS).describe(
    "ADD_PRESCRIPTION: user gives medicines/prescription to add. ASK_QUESTION: a question about food, medicines, symptoms, readings or safety. SMALL_TALK: greetings, thanks, sharing news, anything else.",
  ),
  facts: z
    .array(
      z.object({
        text: z.string().describe("One short third-person sentence, e.g. 'Had a fall at home (Nov 2026).'"),
        category: z.enum(MEMORY_CATEGORIES),
      }),
    )
    .describe(
      "Important, lasting facts the user STATES in their latest message about the person: a diagnosis a doctor made, an event (fall, hospital visit, surgery), a doctor's instruction, a new allergy, a preference or routine. Empty if none. Never include numeric readings (sugar, BP, pulse…), questions, guesses or medicine doses.",
    ),
});
export type MemoryFact = z.infer<typeof llmIntentSchema>["facts"][number];

export const llmExtractedMedSchema = z.object({
  name: z.string().describe("Medicine name exactly as written (brand or generic)."),
  genericName: z.string().nullable().describe("Generic / active ingredient if clearly known, else null."),
  strength: z.string().nullable().describe("Strength with unit, e.g. '500 mg', '5 ml'. null if not written."),
  form: z.enum(MEDICATION_FORMS).nullable(),
  frequency: z
    .string()
    .nullable()
    .describe("How often, as written: e.g. '1-0-1', 'BD', 'twice daily', 'at night', 'SOS'. null if not written."),
  timesOfDay: z
    .array(z.string())
    .nullable()
    .describe("Only if exact clock times are written, as 24h 'HH:MM'. Otherwise null."),
  foodRelation: z.enum(FOOD_RELATIONS).nullable().describe("null if the prescription does not say."),
  durationDays: z.number().nullable().describe("Number of days to take it, e.g. '5 days' -> 5. null if not written."),
  ongoing: z.boolean().nullable().describe("true only if written as continuing / long-term / 'to continue'."),
  quantity: z.number().nullable().describe("Total pills/units dispensed if written, else null."),
  notes: z.string().nullable().describe("Any other instruction written for this medicine."),
});

export const llmExtractionSchema = z.object({
  medicines: z.array(llmExtractedMedSchema),
  unreadable: z.boolean().describe("true if the image/text is not a prescription or cannot be read."),
});

export const llmFieldAnswerSchema = z.object({
  value: z
    .string()
    .nullable()
    .describe("The user's answer rewritten in plain English for the requested field, or null if they did not give one."),
  userDoesNotKnow: z.boolean().describe("true if the user says they don't know or want to skip."),
});

export const llmPrecautionsSchema = z.object({
  precautions: z.array(
    z.object({
      medicineName: z.string().nullable().describe("Which medicine this is about, or null for general advice."),
      text: z.string().describe("One short, plain-language sentence."),
      severity: z.enum(SEVERITIES),
    }),
  ),
});

export type LlmExtractedMed = z.infer<typeof llmExtractedMedSchema>;
export type LlmExtraction = z.infer<typeof llmExtractionSchema>;
export type LlmFieldAnswer = z.infer<typeof llmFieldAnswerSchema>;
export type PrecautionDraft = z.infer<typeof llmPrecautionsSchema>["precautions"][number];

// ---------------------------------------------------------------------------
// Intake state (graph state) and the caregiver-confirmed medicine.
// ---------------------------------------------------------------------------

export const INTAKE_FIELDS = ["strength", "frequency", "foodRelation", "duration"] as const;
export type IntakeField = (typeof INTAKE_FIELDS)[number];

/** A medicine as extracted; null = not known yet (never guessed). */
export const extractedMedSchema = z.object({
  name: z.string().min(1),
  genericName: z.string().nullable(),
  strength: z.string().nullable(),
  form: z.enum(MEDICATION_FORMS).nullable(),
  frequency: z.string().nullable(),
  timesOfDay: z.array(hhmm).nullable(),
  foodRelation: z.enum(FOOD_RELATIONS).nullable(),
  durationDays: z.number().int().positive().nullable(),
  ongoing: z.boolean().nullable(),
  quantity: z.number().int().nonnegative().nullable(),
  notes: z.string().nullable(),
  /** Fields the user said they don't know; the caregiver fills them in on the confirmation card. */
  skipped: z.array(z.enum(INTAKE_FIELDS)),
});
export type ExtractedMed = z.infer<typeof extractedMedSchema>;

/** Fields of a medicine as the caregiver confirms or edits it. Shared with the medications API. */
export const medicationFields = {
  indication: z.string().trim().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(100),
  genericName: z.string().trim().max(100).nullable(),
  strength: z.string().trim().min(1, "Dose is required").max(50),
  form: z.enum(MEDICATION_FORMS),
  frequency: z.string().trim().min(1, "How often is required").max(100),
  timesOfDay: z.array(hhmm).max(8).nullable(),
  foodRelation: z.enum(FOOD_RELATIONS),
  durationDays: z.number().int().min(1).max(3650).nullable(),
  ongoing: z.boolean(),
  pillsRemaining: z.number().int().min(0).max(10000).nullable(),
  notes: z.string().trim().max(500).nullable(),
};

type MedShape = {
  frequency: string;
  timesOfDay: string[] | null;
  ongoing: boolean;
  durationDays: number | null;
};

export const FREQUENCY_ERROR = "Couldn't understand how often. Try '1-0-1', 'twice daily' or set exact times.";
export const DURATION_ERROR = "Set a number of days, or mark it as ongoing.";

export function isSchedulable(m: Pick<MedShape, "frequency" | "timesOfDay">): boolean {
  return (m.timesOfDay?.length ?? 0) > 0 || parseFrequency(m.frequency) !== null;
}

/** What the caregiver approves (possibly edited) on the confirmation card. Everything required. */
export const confirmedMedSchema = z
  .object(medicationFields)
  .refine(isSchedulable, { message: FREQUENCY_ERROR, path: ["frequency"] })
  .refine((m) => m.ongoing || m.durationDays !== null, { message: DURATION_ERROR, path: ["durationDays"] });
export type ConfirmedMed = z.infer<typeof confirmedMedSchema>;

/** Resume payload for the confirmation interrupt. Only ever sent from a UI tap. */
export const confirmationDecisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), meds: z.array(confirmedMedSchema).min(1).max(20) }),
  z.object({ action: z.literal("cancel") }),
]);
export type ConfirmationDecision = z.infer<typeof confirmationDecisionSchema>;

// ---------------------------------------------------------------------------
// Schedule + safety (safety flags are filled in by phase 3's rules engine).
// ---------------------------------------------------------------------------

export type ScheduleEntry = {
  name: string;
  strength: string;
  form: MedicationFormT;
  foodRelation: FoodRelationT;
  frequencyLabel: string;
  /** Final clock times (food offset applied), sorted. Empty for as-needed medicines. */
  timesOfDay: string[];
  asNeeded: boolean;
  durationDays: number | null;
  ongoing: boolean;
};

export type SafetyFlag = {
  ruleId: string;
  severity: SeverityT;
  message: string;
};

// ---------------------------------------------------------------------------
// Interrupt payloads (what the client receives while the graph is paused).
// ---------------------------------------------------------------------------

export type MissingInfoInterrupt = {
  kind: "missing_info";
  question: string;
  medicineName: string;
  field: IntakeField;
};

export type ConfirmMedsInterrupt = {
  kind: "confirm_meds";
  meds: ExtractedMed[];
  /** Per-medicine list of fields still empty, so the card can highlight them. */
  missing: IntakeField[][];
};

export type AgentInterrupt = MissingInfoInterrupt | ConfirmMedsInterrupt;
