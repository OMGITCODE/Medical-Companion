import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import type { AgentDeps } from "@/lib/agent/deps";
import { lastHumanInput, precedingTexts } from "@/lib/agent/messages";
import type { AgentStateT, AgentUpdate } from "@/lib/agent/state";
import { formatReading, looksLikeMeasurement, parseReadingsInContext } from "@/lib/memory/readings";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Long-term memory, every turn:
 *  - readings (sugar, BP, pulse, SpO2, weight, temperature) parsed DETERMINISTICALLY from the
 *    message, saved only when it reports a measurement (not "Is 180 high?");
 *  - important facts the router's LLM call noticed ("had a fall last week").
 * The fresh readings are added to profileContext so the answer can use them right away.
 * A storage failure never blocks the answer.
 */
export function memorizeNode(deps: AgentDeps) {
  return async (state: AgentStateT, config: LangGraphRunnableConfig): Promise<AgentUpdate> => {
    const profile = state.profileContext;
    const input = lastHumanInput(state.messages);
    if (!profile || !input?.text) return {};

    const now = deps.now();
    // Short replies ("150") are read against the assistant's last question ("…blood pressure?").
    const readings = looksLikeMeasurement(input.text)
      ? parseReadingsInContext(input.text, precedingTexts(state.messages)).map((r) => ({
          ...r,
          measuredAt: new Date(now.getTime() - r.daysAgo * DAY_MS),
          note: input.text.slice(0, 300),
        }))
      : [];
    const facts = state.pendingFacts.filter((f) => f.text.trim().length > 3).slice(0, 5);
    if (readings.length === 0 && facts.length === 0) return {};

    const threadId =
      typeof config.configurable?.thread_id === "string" ? config.configurable.thread_id : null;
    try {
      const saved = await deps.store.saveMemory({ profileId: profile.id, readings, facts, threadId });
      const fresh = readings.map((r) => ({
        kind: r.kind,
        value: r.value,
        value2: r.value2,
        unit: r.unit,
        context: r.context,
        measuredAt: r.measuredAt.toISOString(),
      }));
      return {
        profileContext: {
          ...profile,
          recentReadings: [...fresh, ...profile.recentReadings],
          memoryNotes: [
            ...saved.notes.map((text) => ({ text, category: "OTHER", createdAt: now.toISOString() })),
            ...profile.memoryNotes,
          ],
        },
        savedMemory: {
          readings: readings.map((r) => formatReading(r, profile.language)),
          notes: saved.notes,
        },
      };
    } catch (err) {
      console.error("[agent] saving memory failed", err);
      return {};
    }
  };
}
