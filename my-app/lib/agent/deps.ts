import type { BaseMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import type {
  ConfirmedMed,
  Intent,
  IntakeField,
  LlmExtraction,
  LlmFieldAnswer,
  PrecautionDraft,
  SafetyFlag,
  ScheduleEntry,
} from "@/lib/agent/schemas";
import type { InputMode, ProfileContext } from "@/lib/agent/state";
import type { DrugInfoClient } from "@/lib/safety/openfda";

/**
 * Everything the graph needs from the outside world. The real implementation uses
 * OpenAI + Prisma; tests pass fakes, so the graph logic is testable offline.
 */
export interface AgentLLM {
  classifyIntent(
    input: { messages: BaseMessage[]; profile: ProfileContext },
    config?: RunnableConfig,
  ): Promise<Intent>;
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
