/**
 * Deterministic output guardrail, applied to every answer:
 *  1. never tell the user to start, stop or change a dose;
 *  2. never diagnose;
 *  3. never reassure ("it's safe", "no problem") when a WARN / ASK_DOCTOR flag exists;
 *  4. every WARN / ASK_DOCTOR warning appears in the final text, plus a "confirm with your
 *     doctor or pharmacist" line, so a flag can never be dropped or downgraded by the LLM.
 */
import type { SafetyFlag } from "@/lib/agent/schemas";
import type { InputMode } from "@/lib/agent/state";

export type ViolationKind = "DOSE_CHANGE" | "DIAGNOSIS" | "DOWNGRADE";
export type Violation = { kind: ViolationKind; match: string };

export const DISCLAIMER = {
  en: "Please confirm with your doctor or pharmacist.",
  hi: "कृपया अपने डॉक्टर या फार्मासिस्ट से पुष्टि करें।",
} as const;

const DOSE_CHANGE_PATTERNS: RegExp[] = [
  /\b(stop|discontinue|quit|start|begin|resume|restart)\s+(taking|using)\b/gi,
  /\b(stop|discontinue|quit|skip)\s+(your|her|his|the|this|that)\s+(medicine|medication|tablets?|pills?|insulin|dose|doses)\b/gi,
  /\b(increase|decrease|reduce|lower|raise|double|halve|change|adjust|cut|split)\s+(your|her|his|the|this|that)?\s*(dose|dosage|medicine|medication|insulin|tablets?|pills?)\b/gi,
  /\btake\s+(an?\s+)?(extra|another|additional|double|more|less|fewer|half)\s+(dose|tablet|pill|of)/gi,
  /\btake\s+(two|three|2|3)\s+(tablets|pills|doses)\s+instead\b/gi,
  /\b(skip|miss)\s+(a|one|the|your|her|his)\s+(dose|tablet|pill)\b/gi,
  /दवा\s*(लेना\s*)?(बंद|छोड़)/g,
  /(खुराक|डोज़|डोज)\s*(बढ़ा|घटा|कम\s*कर|ज़्यादा\s*कर|दोगुनी)/g,
];

const DIAGNOSIS_PATTERNS: RegExp[] = [
  /\b(you|she|he|they)\s+(probably|likely|might|may|could|must)?\s*(have|has|are suffering from|is suffering from|have got|has got)\s+(an?\s+)?([a-z]+\s+)?(diabetes|hypertension|infection|disease|disorder|syndrome|cancer|deficiency|anemia|anaemia|pneumonia|covid|flu|stroke|heart attack|\w+itis|\w+osis|\w+emia)\b/gi,
  /\b(this|that|these symptoms|it)\s+(means|indicates|suggests|sounds like|looks like)\s+(you|she|he)\s+(have|has)\b/gi,
  /\b(my|the)\s+diagnosis\s+is\b/gi,
  /\byou are diabetic\b/gi,
];

const REASSURANCE_PATTERNS: RegExp[] = [
  /\b(it'?s|it is|that'?s|that is|this is|they'?re|they are)\s+(completely|perfectly|totally|absolutely|generally|usually)?\s*(safe|fine|okay|ok|harmless|no problem)\b/gi,
  /\bno (need to worry|problem|risk|harm|issue)\b/gi,
  /\bnothing to worry\b/gi,
  /\bgo ahead\b/gi,
  /\byou can (safely|freely|easily)\b/gi,
  /\b(won'?t|will not|doesn'?t|does not) (cause|do) (any )?(harm|problems?)\b/gi,
  /कोई (दिक्कत|परेशानी|खतरा) नहीं/g,
  /बिल्कुल (सुरक्षित|ठीक)/g,
];

/** "Don't stop taking it without asking your doctor" is good advice, not a dose change. */
function isNegated(text: string, index: number, length: number): boolean {
  const before = text.slice(Math.max(0, index - 30), index).toLowerCase();
  const after = text.slice(index + length, index + length + 60).toLowerCase();
  return (
    /\b(don'?t|do not|never|not|shouldn'?t|should not|avoid|before you|without)\b[^.]*$/.test(before) ||
    /^[^.]*\b(without|unless|until)\s+(talking|asking|checking|speaking|consulting|your doctor)/.test(after) ||
    /^[^.]*\b(only if|if) (your|the|her|his) (doctor|pharmacist)/.test(after) ||
    /मत|न करें|बिना डॉक्टर/.test(before + after)
  );
}

export function findViolations(text: string, flags: SafetyFlag[], knownConditions: string[] = []): Violation[] {
  const out: Violation[] = [];
  const known = knownConditions.map((c) => c.toLowerCase());
  for (const re of DOSE_CHANGE_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const at = m.index ?? 0;
      // "a double dose", "risk of a double dose" are noun phrases, not instructions.
      if (/\b(a|an|of|the risk of)\s+$/i.test(text.slice(Math.max(0, at - 12), at))) continue;
      if (!isNegated(text, at, m[0].length)) out.push({ kind: "DOSE_CHANGE", match: m[0] });
    }
  }
  for (const re of DIAGNOSIS_PATTERNS) {
    for (const m of text.matchAll(re)) {
      // "Because she has diabetes…" restates a condition already on the profile: not a diagnosis.
      const said = m[0].toLowerCase();
      if (known.some((c) => c && said.includes(c))) continue;
      if (isNegated(text, m.index ?? 0, m[0].length)) continue;
      out.push({ kind: "DIAGNOSIS", match: m[0] });
    }
  }
  if (flags.some((f) => f.severity !== "INFO")) {
    for (const re of REASSURANCE_PATTERNS) {
      for (const m of text.matchAll(re)) {
        if (!isNegated(text, m.index ?? 0, m[0].length)) out.push({ kind: "DOWNGRADE", match: m[0] });
      }
    }
  }
  return out;
}

/** Appends every WARN / ASK_DOCTOR warning not already present, then the disclaimer. */
export function composeFinal(answer: string, flags: SafetyFlag[], language: string, mode: InputMode): string {
  const serious = flags.filter((f) => f.severity !== "INFO");
  if (serious.length === 0) return answer.trim();
  const disclaimer = language === "hi" ? DISCLAIMER.hi : DISCLAIMER.en;
  const missing = serious.filter((f) => !answer.includes(f.message));
  let out = answer.trim();

  if (mode === "voice") {
    // Spoken: plain sentences, no headings or bullets.
    if (missing.length > 0) out += ` ${missing.map((f) => f.message).join(" ")}`;
    if (!out.includes(disclaimer)) out += ` ${disclaimer}`;
    return out.trim();
  }
  if (missing.length > 0) {
    const heading = language === "hi" ? "**ज़रूरी:**" : "**Important:**";
    out += `\n\n${heading}\n${missing.map((f) => `- ${f.message}`).join("\n")}`;
  }
  if (!out.includes(disclaimer)) out += `\n\n${disclaimer}`;
  return out;
}

/** Used when the answer breaks a rule and a rewrite fails or still breaks it. */
export function safeFallback(language: string): string {
  return language === "hi"
    ? "मैं दवा शुरू करने, बंद करने या उसकी खुराक बदलने की सलाह नहीं दे सकता, और कोई बीमारी नहीं बता सकता। इस बारे में डॉक्टर या फार्मासिस्ट ही सही सलाह देंगे।"
    : "I can't advise starting, stopping or changing a medicine dose, and I can't diagnose. A doctor or pharmacist is the right person to advise on this.";
}
