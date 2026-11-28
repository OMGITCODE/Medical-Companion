import { END, START, StateGraph, type BaseCheckpointSaver } from "@langchain/langgraph";
import type { AgentDeps } from "@/lib/agent/deps";
import { nextMissing } from "@/lib/agent/intake";
import { answerNode } from "@/lib/agent/nodes/answer";
import { askMissingInfoNode } from "@/lib/agent/nodes/askMissingInfo";
import { buildScheduleNode } from "@/lib/agent/nodes/buildSchedule";
import { confirmWithCaregiverNode } from "@/lib/agent/nodes/confirmWithCaregiver";
import { extractPrescriptionNode } from "@/lib/agent/nodes/extractPrescription";
import { guardrailNode } from "@/lib/agent/nodes/guardrail";
import { loadProfileNode } from "@/lib/agent/nodes/loadProfile";
import { memorizeNode } from "@/lib/agent/nodes/memorize";
import { routerNode } from "@/lib/agent/nodes/router";
import { safetyCheckNode } from "@/lib/agent/nodes/safetyCheck";
import { saveToDbNode } from "@/lib/agent/nodes/saveToDb";
import { AgentState, type AgentStateT } from "@/lib/agent/state";

/**
 *   START → loadProfile → router → memorize ─┬─ ADD_PRESCRIPTION → extractPrescription → askMissingInfo ⟲
 *                                 │     → confirmWithCaregiver (interrupt) → buildSchedule → saveToDb ─┐
 *                                 └─ ASK_QUESTION / SMALL_TALK → safetyCheck → answer ────────────────┤
 *                                                                                    guardrail → END ┘
 * safetyCheck also runs for SMALL_TALK: it is cheap and deterministic, and protects against
 * a risky question being misrouted.
 */
export function buildAgentGraph(deps: AgentDeps, checkpointer?: BaseCheckpointSaver) {
  const graph = new StateGraph(AgentState)
    .addNode("loadProfile", loadProfileNode(deps))
    .addNode("router", routerNode(deps))
    .addNode("memorize", memorizeNode(deps))
    .addNode("extractPrescription", extractPrescriptionNode(deps))
    .addNode("askMissingInfo", askMissingInfoNode(deps))
    .addNode("confirmWithCaregiver", confirmWithCaregiverNode())
    .addNode("buildSchedule", buildScheduleNode(deps))
    .addNode("saveToDb", saveToDbNode(deps))
    .addNode("safetyCheck", safetyCheckNode(deps))
    .addNode("answer", answerNode(deps))
    .addNode("guardrail", guardrailNode(deps))

    .addEdge(START, "loadProfile")
    .addConditionalEdges("loadProfile", (s: AgentStateT) => (s.profileContext ? "router" : END), ["router", END])
    .addEdge("router", "memorize")
    .addConditionalEdges(
      "memorize",
      (s: AgentStateT) => (s.intent === "ADD_PRESCRIPTION" ? "extractPrescription" : "safetyCheck"),
      ["extractPrescription", "safetyCheck"],
    )
    .addConditionalEdges(
      "extractPrescription",
      (s: AgentStateT) => (s.extractedMeds.length > 0 && !s.finalAnswer ? "askMissingInfo" : END),
      ["askMissingInfo", END],
    )
    .addConditionalEdges(
      "askMissingInfo",
      (s: AgentStateT) => {
        if (s.finalAnswer || s.extractedMeds.length === 0) return END; // cancelled
        return nextMissing(s.extractedMeds) ? "askMissingInfo" : "confirmWithCaregiver";
      },
      ["askMissingInfo", "confirmWithCaregiver", END],
    )
    .addConditionalEdges(
      "confirmWithCaregiver",
      (s: AgentStateT) => (s.confirmed ? "buildSchedule" : END),
      ["buildSchedule", END],
    )
    .addEdge("buildSchedule", "saveToDb")
    .addEdge("saveToDb", "guardrail")
    .addEdge("safetyCheck", "answer")
    .addEdge("answer", "guardrail")
    .addEdge("guardrail", END);

  return graph.compile({ checkpointer });
}

export type AgentGraph = ReturnType<typeof buildAgentGraph>;
