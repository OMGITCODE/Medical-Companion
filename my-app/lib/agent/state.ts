import { Annotation, messagesStateReducer } from "@langchain/langgraph";
import type { BaseMessage } from "@langchain/core/messages";
import type { ReadingContextT, ReadingKindT } from "@/lib/memory/readings";
import type {
  ConfirmedMed,
  ExtractedMed,
  Intent,
  MemoryFact,
  PrecautionDraft,
  SafetyFlag,
  ScheduleEntry,
} from "@/lib/agent/schemas";

export type InputMode = "text" | "voice";

export type SavedMemory = { readings: string[]; notes: string[] };

export type ProfileContext = {
  id: string;
  name: string;
  age: number | null;
  gender: string | null;
  conditions: string[];
  allergies: string[];
  language: string;
  timezone: string;
  /** Long-term memory: latest readings (newest first) and important notes. */
  recentReadings: {
    kind: ReadingKindT;
    value: number;
    value2: number | null;
    unit: string;
    context: ReadingContextT | null;
    measuredAt: string;
  }[];
  memoryNotes: { text: string; category: string; createdAt: string }[];
  medications: {
    id: string;
    name: string;
    genericName: string | null;
    strength: string;
    form: string;
    frequency: string;
    timesOfDay: string[];
    foodRelation: string;
  }[];
};

/** Plain "last write wins" channel with a default. */
function value<T>(initial: () => T) {
  return Annotation<T>({ reducer: (_prev: T, next: T) => next, default: initial });
}

export const AgentState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({ reducer: messagesStateReducer, default: () => [] }),
  profileId: value<string>(() => ""),
  inputMode: value<InputMode>(() => "text"),
  intent: value<Intent | null>(() => null),
  profileContext: value<ProfileContext | null>(() => null),
  /** Medicines being added in the current intake; null fields are still unknown. */
  extractedMeds: value<ExtractedMed[]>(() => []),
  /** Failed attempts at the current missing-info question (skip after 2). */
  askAttempts: value<number>(() => 0),
  confirmed: value<boolean>(() => false),
  confirmedMeds: value<ConfirmedMed[]>(() => []),
  schedule: value<ScheduleEntry[]>(() => []),
  precautions: value<PrecautionDraft[]>(() => []),
  safetyFlags: value<SafetyFlag[]>(() => []),
  /** Short OpenFDA label excerpts given to the answer LLM as context. */
  drugNotes: value<string[]>(() => []),
  /** Facts the router found in the latest message, saved by the memorize node. */
  pendingFacts: value<MemoryFact[]>(() => []),
  /** What this turn saved to long-term memory (shown to the user). */
  savedMemory: value<SavedMemory>(() => ({ readings: [], notes: [] })),
  finalAnswer: value<string | null>(() => null),
});

export type AgentStateT = typeof AgentState.State;
export type AgentUpdate = typeof AgentState.Update;
