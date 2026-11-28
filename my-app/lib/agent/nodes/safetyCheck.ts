import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import type { AgentDeps } from "@/lib/agent/deps";
import { lastHumanInput, precedingTexts } from "@/lib/agent/messages";
import type { AgentStateT, AgentUpdate, ProfileContext } from "@/lib/agent/state";
import { parseReadingsInContext } from "@/lib/memory/readings";
import { ALCOHOL_TERMS, CONDITION_SYNONYMS, GRAPEFRUIT_TERMS } from "@/lib/safety/lexicon";
import { evaluateReadings } from "@/lib/safety/vitals";
import { checkLabelInteractions } from "@/lib/safety/openfda";
import {
  evaluateQuestion,
  hasAnyTerm,
  ingredientsOfMed,
  mentionedDrugs,
  mergeFlags,
  unknownDrugCandidates,
  type SafetyProfile,
} from "@/lib/safety/rules";

export function toSafetyProfile(p: ProfileContext): SafetyProfile {
  return {
    name: p.name,
    conditions: p.conditions,
    allergies: p.allergies,
    language: p.language,
    medications: p.medications.map((m) => ({ name: m.name, genericName: m.genericName })),
  };
}

/**
 * DETERMINISTIC safety check, before any answer LLM call:
 *  1. rules engine (sugar / salt / alcohol / duplicates / allergies / grapefruit / NSAIDs);
 *  2. OpenFDA label lookup for the medicines involved (5 s timeout, silent fallback).
 */
export function safetyCheckNode(deps: AgentDeps) {
  return async (state: AgentStateT, config: LangGraphRunnableConfig): Promise<AgentUpdate> => {
    const profile = state.profileContext;
    const input = lastHumanInput(state.messages);
    if (!profile || !input?.text) return { safetyFlags: [], drugNotes: [] };

    const text = input.text;
    const sp = toSafetyProfile(profile);
    // Food / drug rules + any vital signs in the message ("sugar 320", "BP 190/120") checked against
    // general ranges, whether or not the reading was saved.
    const hasDiabetes = profile.conditions.some((c) => CONDITION_SYNONYMS[c.toLowerCase().trim()] === "diabetes");
    const ruleFlags = mergeFlags(
      evaluateQuestion(text, sp),
      evaluateReadings(parseReadingsInContext(text, precedingTexts(state.messages)), profile.language, hasDiabetes),
    );

    // What to look for in labels: drugs named in the question, unknown drug-like words, alcohol, grapefruit.
    const mentioned = mentionedDrugs(text).flatMap((m) => m.ingredients);
    const unknown = unknownDrugCandidates(text);
    const terms = [
      ...mentioned.map((i) => ({ term: i, display: i })),
      ...unknown.map((u) => ({ term: u, display: u })),
      ...(hasAnyTerm(text, ALCOHOL_TERMS) ? [{ term: "alcohol", display: "alcohol" }] : []),
      ...(hasAnyTerm(text, GRAPEFRUIT_TERMS) ? [{ term: "grapefruit", display: "grapefruit" }] : []),
    ];
    const active = [...new Set(profile.medications.flatMap((m) => ingredientsOfMed({ name: m.name, genericName: m.genericName })))];
    const asked = [...new Set([...mentioned, ...unknown])].filter((d) => !active.includes(d));
    if (terms.length === 0 || active.length === 0) return { safetyFlags: ruleFlags, drugNotes: [] };

    // A) labels of their current medicines, searched for what the question mentions;
    // B) labels of the drugs they asked about, searched for their current medicines.
    // Both lookups run in parallel and each request has a 5 s timeout.
    const [a, b] = await Promise.all([
      checkLabelInteractions(deps.drugInfo, { lookup: active, terms, language: profile.language }, config.signal),
      checkLabelInteractions(
        deps.drugInfo,
        { lookup: asked, terms: active.map((i) => ({ term: i, display: i })), language: profile.language },
        config.signal,
      ),
    ]);
    return {
      safetyFlags: mergeFlags(ruleFlags, a.flags, b.flags),
      drugNotes: [...a.notes, ...b.notes].slice(0, 4),
    };
  };
}
