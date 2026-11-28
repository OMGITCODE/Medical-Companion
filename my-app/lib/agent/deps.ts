import type { BaseMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import type {
  ConfirmedMed,
  Intent,
  IntakeField,
  LlmExtraction,
  LlmFieldAnswer,
  MemoryFact,
  PrecautionDraft,
  SafetyFlag,
  ScheduleEntry,
} from "@/lib/agent/schemas";
import type { InputMode, ProfileContext, SavedMemory } from "@/lib/agent/state";
import type { ParsedReading } from "@/lib/memory/readings";
import type { DrugInfoClient } from "@/lib/safety/openfda";

/**
 * Everything the graph needs from the outside world. The real implementation uses
 * OpenAI + Prisma; tests pass fakes, so the graph logic is testable offline.
 */
export interface AgentLLM {
  /** Intent + any important facts stated in the latest message (one LLM call). */
  classifyIntent(
    input: { messages: BaseMessage[]; profile: ProfileContext },
    config?: RunnableConfig,
  ): Promise<{ intent: Intent; facts: MemoryFact[] }>;
  extractPrescription(
    input: { text: string; imageDataUrl: string | null; profile: ProfileContext },
    config?: RunnableConfig,
  ): Promise<LlmExtraction>;
  normalizeFieldAnswer(
    input: { field: IntakeField; question: string; answer: string; medicineName: string },
    config?: RunnableConfig,
  ): Promise<LlmFieldAnswer>;
  writePrecautions(
    input: { profile: ProfileContext; schedule: ScheduleEntry[] },
    config?: RunnableConfig,
  ): Promise<PrecautionDraft[]>;
  /** Free-text answer. Called with the node's config so tokens stream to the client. */
  answer(
    input: {
      messages: BaseMessage[];
      profile: ProfileContext;
      inputMode: InputMode;
      safetyFlags: SafetyFlag[];
      drugNotes: string[];
      savedMemory?: SavedMemory;
      /** Fixed-rule verdicts for foods named in the question (lib/ivr/food). */
      foodNotes?: string | null;
    },
    config?: RunnableConfig,
  ): Promise<string>;
  /** Rewrites an answer that broke a guardrail rule. */
  rewriteAnswer(
    input: { answer: string; problems: string[]; profile: ProfileContext; inputMode: InputMode },
    config?: RunnableConfig,
  ): Promise<string>;
}

export type SavedIntake = {
  medications: { id: string; name: string }[];
  doseEventCount: number;
};

export interface AgentStore {
  loadProfileContext(profileId: string): Promise<ProfileContext | null>;
  saveIntake(input: {
    profile: ProfileContext;
    meds: ConfirmedMed[];
    schedule: ScheduleEntry[];
    precautions: PrecautionDraft[];
    now: Date;
  }): Promise<SavedIntake>;
  /** Long-term memory. Notes already stored (same text) are skipped. */
  saveMemory(input: {
    profileId: string;
    readings: (ParsedReading & { measuredAt: Date; note: string })[];
    facts: MemoryFact[];
    threadId: string | null;
  }): Promise<{ readings: number; notes: string[] }>;
}

export type AgentDeps = {
  llm: AgentLLM;
  store: AgentStore;
  drugInfo: DrugInfoClient;
  now: () => Date;
};

/** Thrown by AgentLLM implementations; nodes turn it into a friendly message. */
export class AgentLLMError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "AgentLLMError";
  }
}
