import type { AgentDeps, AgentLLM, AgentStore, SavedIntake } from "@/lib/agent/deps";
import type {
  ConfirmedMed,
  Intent,
  LlmExtractedMed,
  LlmFieldAnswer,
  PrecautionDraft,
  SafetyFlag,
  ScheduleEntry,
} from "@/lib/agent/schemas";
import type { DrugInfoClient, DrugLabel } from "@/lib/safety/openfda";
import type { ProfileContext } from "@/lib/agent/state";

export const PROFILE: ProfileContext = {
  id: "p1",
  name: "Mom",
  age: 68,
  gender: "female",
  conditions: ["diabetes"],
  allergies: [],
  language: "en",
  timezone: "Asia/Kolkata",
  medications: [],
};

export function llmMed(overrides: Partial<LlmExtractedMed> = {}): LlmExtractedMed {
  return {
    name: "Metformin",
    genericName: null,
    strength: null,
    form: "TABLET",
    frequency: null,
    timesOfDay: null,
    foodRelation: null,
    durationDays: null,
    ongoing: null,
    quantity: null,
    notes: null,
    ...overrides,
  };
}

export type FakeOptions = {
  intent?: Intent;
  medicines?: LlmExtractedMed[];
  normalized?: LlmFieldAnswer;
  failExtraction?: boolean;
  failPrecautions?: boolean;
  /** Text the answer LLM returns. */
  answerText?: string;
  /** Text the rewrite LLM returns ("throw" to fail). */
  rewriteText?: string;
  precautions?: PrecautionDraft[];
  profile?: Partial<ProfileContext>;
  labels?: Record<string, DrugLabel | null>;
};

export type Recorder = {
  saved: { meds: ConfirmedMed[]; schedule: ScheduleEntry[]; precautions: PrecautionDraft[] }[];
  extractionImages: (string | null)[];
  answerInputs: { safetyFlags: SafetyFlag[]; drugNotes: string[] }[];
  rewrites: string[][];
  labelLookups: string[];
};

export function makeDeps(opts: FakeOptions = {}): { deps: AgentDeps; rec: Recorder } {
  const rec: Recorder = { saved: [], extractionImages: [], answerInputs: [], rewrites: [], labelLookups: [] };
  const profile: ProfileContext = { ...PROFILE, ...opts.profile };
  const llm: AgentLLM = {
    async classifyIntent() {
      return opts.intent ?? "ADD_PRESCRIPTION";
    },
    async extractPrescription({ imageDataUrl }) {
      rec.extractionImages.push(imageDataUrl);
      if (opts.failExtraction) throw new Error("boom");
      return { medicines: opts.medicines ?? [llmMed()], unreadable: false };
    },
    async normalizeFieldAnswer() {
      return opts.normalized ?? { value: null, userDoesNotKnow: false };
    },
    async writePrecautions() {
      if (opts.failPrecautions) throw new Error("boom");
      return opts.precautions ?? [{ medicineName: "Metformin", text: "Avoid alcohol.", severity: "WARN" as const }];
    },
    async answer({ safetyFlags, drugNotes }) {
      rec.answerInputs.push({ safetyFlags, drugNotes });
      return opts.answerText ?? "Here is a simple answer.";
    },
    async rewriteAnswer({ problems }) {
      rec.rewrites.push(problems);
      if (opts.rewriteText === "throw") throw new Error("boom");
      return opts.rewriteText ?? "A doctor or pharmacist can advise on this.";
    },
  };
  const drugInfo: DrugInfoClient = {
    async getLabel(name) {
      rec.labelLookups.push(name);
      return opts.labels?.[name] ?? null;
    },
  };
  const store: AgentStore = {
    async loadProfileContext(id) {
      return id === PROFILE.id ? profile : null;
    },
    async saveIntake({ meds, schedule, precautions }): Promise<SavedIntake> {
      rec.saved.push({ meds, schedule, precautions });
      return { medications: meds.map((m, i) => ({ id: `m${i}`, name: m.name })), doseEventCount: 14 };
    },
  };
  return { deps: { llm, store, drugInfo, now: () => new Date("2026-03-10T03:00:00Z") }, rec };
}

export function approveAll(overrides: Partial<ConfirmedMed> = {}): { action: "approve"; meds: ConfirmedMed[] } {
  return {
    action: "approve",
    meds: [
      {
        name: "Metformin",
        genericName: null,
        strength: "500 mg",
        form: "TABLET",
        frequency: "twice a day",
        timesOfDay: null,
        foodRelation: "BEFORE_FOOD",
        durationDays: null,
        ongoing: true,
        pillsRemaining: 30,
        notes: null,
        ...overrides,
      },
    ],
  };
}
