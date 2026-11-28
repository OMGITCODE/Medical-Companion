/**
 * Deterministic safety rules engine. Runs BEFORE any LLM call; the LLM may explain these
 * flags but can never remove or soften them (enforced by the guardrail node).
 */
import type { SafetyFlag, SeverityT } from "@/lib/agent/schemas";
import {
  ALCOHOL_TERMS,
  ALLERGY_CLASSES,
  BLOOD_THINNERS,
  CONDITION_SYNONYMS,
  DRUG_INGREDIENTS,
  GRAPEFRUIT_SENSITIVE,
  GRAPEFRUIT_TERMS,
  NSAIDS,
  SALTY_FOODS,
  SWEET_DRINKS,
  SWEET_FOODS,
  SWEETENERS,
} from "@/lib/safety/lexicon";
import { parseQuantities, type Quantity } from "@/lib/safety/quantity-parser";

export type SafetyProfile = {
  name: string;
  conditions: string[];
  allergies: string[];
  language: string;
  medications: { name: string; genericName: string | null }[];
};

const SEVERITY_RANK: Record<SeverityT, number> = { INFO: 0, WARN: 1, ASK_DOCTOR: 2 };

export function maxSeverity(flags: SafetyFlag[]): SeverityT | null {
  let best: SeverityT | null = null;
  for (const f of flags) if (!best || SEVERITY_RANK[f.severity] > SEVERITY_RANK[best]) best = f.severity;
  return best;
}

export function isSerious(f: SafetyFlag): boolean {
  return f.severity !== "INFO";
}

/** Dedupe by ruleId (+ message), keeping the most severe; most severe first. */
export function mergeFlags(...lists: SafetyFlag[][]): SafetyFlag[] {
  const byKey = new Map<string, SafetyFlag>();
  for (const f of lists.flat()) {
    const key = `${f.ruleId}|${f.message}`;
    const prev = byKey.get(key);
    if (!prev || SEVERITY_RANK[f.severity] > SEVERITY_RANK[prev.severity]) byKey.set(key, f);
  }
  return [...byKey.values()].sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
}

// ---------------------------------------------------------------------------
// Text matching
// ---------------------------------------------------------------------------

function normalize(text: string): string {
  return ` ${text.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim()} `;
}

const isLatin = (s: string) => /^[a-z0-9 '\-]+$/.test(s);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function termRegex(term: string): RegExp {
  // Latin: whole word with an optional plural "s"; Devanagari: plain substring.
  return isLatin(term) ? new RegExp(`(^|[^a-z])${escape(term)}s?(?=[^a-z]|$)`) : new RegExp(escape(term));
}

function hasTerm(text: string, term: string): boolean {
  return termRegex(term).test(text);
}

function findTerms(text: string, terms: readonly string[]): string[] {
  return terms.filter((t) => hasTerm(text, t));
}

/** Whole-word match of any term ("gin" does not match "ginger"). */
export function hasAnyTerm(text: string, terms: readonly string[]): boolean {
  return findTerms(normalize(text), terms).length > 0;
}

function t(lang: string, en: string, hi: string): string {
  return lang === "hi" ? hi : en;
}

function canonicalConditions(conditions: string[]): Set<string> {
  const out = new Set<string>();
  for (const c of conditions) {
    const key = c.toLowerCase().trim();
    out.add(CONDITION_SYNONYMS[key] ?? key);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Drugs
// ---------------------------------------------------------------------------

export type DrugMention = { term: string; ingredients: string[] };

/** Known drug names in the text. Longest names first, so "telma-am" isn't also read as "telma". */
export function mentionedDrugs(text: string): DrugMention[] {
  let rest = normalize(text);
  const found: DrugMention[] = [];
  const names = Object.keys(DRUG_INGREDIENTS).sort((a, b) => b.length - a.length);
  for (const name of names) {
    const re = termRegex(name);
    if (re.test(rest)) {
      found.push({ term: name, ingredients: DRUG_INGREDIENTS[name] });
      rest = rest.replace(new RegExp(re.source, "g"), "$1 ");
    }
  }
  return found;
}

/** Active ingredients of a saved medication (dictionary lookup, else its generic/brand name). */
export function ingredientsOfMed(med: { name: string; genericName: string | null }): string[] {
  const fromName = mentionedDrugs(med.name).flatMap((m) => m.ingredients);
  const fromGeneric = med.genericName ? mentionedDrugs(med.genericName).flatMap((m) => m.ingredients) : [];
  const all = new Set([...fromName, ...fromGeneric]);
  if (all.size === 0) all.add((med.genericName ?? med.name).toLowerCase().trim());
  return [...all];
}

/** Words after "take / have / with …" that aren't in our lexicons: candidates for an OpenFDA lookup. */
export function unknownDrugCandidates(text: string): string[] {
  const known = new Set(Object.keys(DRUG_INGREDIENTS));
  const skip = new Set([
    "this", "that", "it", "them", "my", "her", "his", "medicine", "medicines", "tablet", "tablets", "pill", "pills",
    "food", "water", "milk", "tea", "coffee", "breakfast", "lunch", "dinner", "meal", "meals", "sugar", "salt",
    "the", "a", "an", "some", "any", "both", "together", "along", "after", "before", "same", "time", "these", "those",
  ]);
  const out = new Set<string>();
  for (const m of normalize(text).matchAll(/\b(?:take|taking|have|having|use|using|with|plus|and)\s+([a-z][a-z-]{3,30})/g)) {
    const w = m[1];
    if (!known.has(w) && !skip.has(w) && !ALCOHOL_TERMS.includes(w) && !SWEET_FOODS.includes(w)) out.add(w);
  }
  return [...out].slice(0, 2);
}

// ---------------------------------------------------------------------------
// Sugar estimate (grams of sugar), used to scale the diabetes rule
// ---------------------------------------------------------------------------

type SugarKind = "sweetener" | "food" | "drink";

function sugarKind(item: string): SugarKind | null {
  if (!item) return null;
  const s = normalize(item);
  if (findTerms(s, SWEETENERS).length) return "sweetener";
  if (findTerms(s, SWEET_DRINKS).length) return "drink";
  if (findTerms(s, SWEET_FOODS).length) return "food";
  return null;
}

function sugarGrams(q: Quantity, kind: SugarKind): number | null {
  const a = q.amount;
  switch (kind) {
    case "sweetener":
      if (q.grams !== null) return q.grams;
      if (q.unit === "tsp") return 4 * a;
      if (q.unit === "tbsp") return 12 * a;
      if (q.unit === "cup") return 200 * a;
      if (q.unit === "pinch") return 0.5 * a;
      if (q.unit === null || q.unit === "piece") return 4 * a; // cubes / spoons
      return null;
    case "food":
      if (q.grams !== null) return q.grams * 0.5;
      if (q.unit === null || q.unit === "piece") return 20 * a;
      if (q.unit === "slice") return 25 * a;
      if (q.unit === "scoop") return 15 * a;
      if (q.unit === "bowl" || q.unit === "plate" || q.unit === "cup") return 30 * a;
      if (q.unit === "tsp") return 3 * a;
      return null;
    case "drink":
      if (q.ml !== null) return q.ml * 0.1;
      if (q.unit === "glass" || q.unit === null) return 25 * a;
      if (q.unit === "cup") return 20 * a;
      if (q.unit === "can") return 35 * a;
      if (q.unit === "bottle") return 50 * a;
      return null;
  }
}

/** "sugar-free biscuits", "diet coke", "unsweetened lassi": the negator AND the item it describes. */
const SUGAR_NEGATION_RE =
  /(?:sugar[- ]?free|unsweetened|diet|zero[- ]sugar|शुगर फ्री)\s+(?:ice cream|gulab jamun|soft drinks?|cold drinks?|kaju katli|[a-zऀ-ॿ]+)|sugar[- ]?free|no (?:added )?sugar|without sugar|(?:coke|pepsi) zero|बिना (?:चीनी|शक्कर)(?:\s+\S+)?|शुगर फ्री/g;

/** Total sugar in grams, `null` if sugary things are mentioned without a usable amount, 0 if none. */
/**
 * Blood-sugar talk ("fasting sugar was 182", "sugar level", "check her sugar", "शुगर 180")
 * is about a measurement, not about eating sugar.
 */
const BLOOD_SUGAR_TALK_RE = new RegExp(
  [
    String.raw`\b(?:blood|fasting|random|pp|post[- ]?meal|her|his|my|your|their)\s+(?:sugar|glucose)\b`,
    String.raw`\b(?:sugar|glucose)\s+(?:level|levels|reading|readings|test|tests|count|control|check|chart|log|machine|meter|strips?)\b`,
    String.raw`\b(?:check|checked|checking|test|tested|measure|measured|monitor|monitoring)\s+(?:her |his |my |the )?(?:sugar|glucose)\b`,
    // (?![\d.]) stops backtracking: without it "sugar 100 g" would match as "sugar 10".
    String.raw`\b(?:sugar|glucose)\s+(?:(?:is|was|came|of|at|around|about|today|now|=|:)\s+)*\d+(?:\.\d+)?(?![\d.])(?!\s*(?:g|gm|gms|grams?|kg|spoons?|tsp|teaspoons?|tbsp|cups?)\b)`,
    String.raw`(?:शुगर|शक्कर)\s*(?:लेवल|जाँच|जांच|\d+)`,
  ].join("|"),
  "g",
);

export function estimateSugar(text: string): { grams: number | null; mentioned: boolean } {
  const cleaned = normalize(text).replace(SUGAR_NEGATION_RE, " ").replace(BLOOD_SUGAR_TALK_RE, " ");
  const mentioned = findTerms(cleaned, [...SWEETENERS, ...SWEET_FOODS, ...SWEET_DRINKS]).length > 0;
  if (!mentioned) return { grams: 0, mentioned: false };
  let total = 0;
  let counted = 0;
  for (const q of parseQuantities(cleaned)) {
    const kind = sugarKind(q.item);
    if (!kind) continue;
    const g = sugarGrams(q, kind);
    if (g === null) return { grams: null, mentioned: true };
    total += g;
    counted += 1;
  }
  return counted > 0 ? { grams: Math.round(total), mentioned: true } : { grams: null, mentioned: true };
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

function sugarRule(text: string, p: SafetyProfile, conds: Set<string>): SafetyFlag[] {
  if (!conds.has("diabetes")) return [];
  const { grams, mentioned } = estimateSugar(text);
  if (!mentioned) return [];
  const L = p.language;
  if (grams === null) {
    return [{
      ruleId: "diabetes-sugar",
      severity: "ASK_DOCTOR",
      message: t(L,
        `${p.name} has diabetes. Sweets and sugary food or drinks can raise blood sugar quickly. Ask the doctor how much is safe.`,
        `${p.name} को डायबिटीज़ है। मिठाई और मीठी चीज़ें ब्लड शुगर जल्दी बढ़ा सकती हैं। कितना सुरक्षित है, डॉक्टर से पूछें।`),
    }];
  }
  const tsp = Math.max(1, Math.round(grams / 4));
  if (grams <= 5) {
    return [{
      ruleId: "diabetes-sugar",
      severity: "INFO",
      message: t(L,
        `About ${grams} g of sugar is a small amount, but it still counts towards ${p.name}'s daily sugar.`,
        `लगभग ${grams} ग्राम चीनी कम है, लेकिन यह भी ${p.name} की दिन भर की शुगर में गिनी जाती है।`),
    }];
  }
  if (grams <= 25) {
    return [{
      ruleId: "diabetes-sugar",
      severity: "WARN",
      message: t(L,
        `About ${grams} g of sugar (around ${tsp} teaspoons) can raise blood sugar for someone with diabetes. Keep it small and check sugar levels.`,
        `लगभग ${grams} ग्राम चीनी (करीब ${tsp} चम्मच) डायबिटीज़ में ब्लड शुगर बढ़ा सकती है। कम मात्रा रखें और शुगर जाँचें।`),
    }];
  }
  return [{
    ruleId: "diabetes-sugar",
    severity: "ASK_DOCTOR",
    message: t(L,
      `About ${grams} g of sugar (around ${tsp} teaspoons) is a lot for someone with diabetes and can raise blood sugar sharply.`,
      `लगभग ${grams} ग्राम चीनी (करीब ${tsp} चम्मच) डायबिटीज़ में बहुत ज़्यादा है और ब्लड शुगर तेज़ी से बढ़ा सकती है।`),
  }];
}

function saltRule(text: string, p: SafetyProfile, conds: Set<string>): SafetyFlag[] {
  if (!conds.has("hypertension")) return [];
  const s = normalize(text);
  const foods = findTerms(s, SALTY_FOODS);
  if (foods.length === 0) return [];
  const saltGrams = parseQuantities(s)
    .filter((q) => /salt|namak|नमक/.test(q.item))
    .reduce((sum, q) => sum + (q.grams ?? (q.unit === "tsp" ? 5 * q.amount : 0)), 0);
  const L = p.language;
  const message =
    saltGrams >= 5
      ? t(L,
          `${saltGrams} g of salt is at or above the whole day's limit (about 5 g) for someone with high blood pressure.`,
          `${saltGrams} ग्राम नमक हाई बीपी वालों के लिए पूरे दिन की सीमा (लगभग 5 ग्राम) के बराबर या ज़्यादा है।`)
      : t(L,
          `${p.name} has high blood pressure. Salty foods like pickles, papad and chips can raise blood pressure. Keep them small and occasional.`,
          `${p.name} को हाई बीपी है। अचार, पापड़ और चिप्स जैसी नमकीन चीज़ें बीपी बढ़ा सकती हैं। कम और कभी-कभी ही लें।`);
  return [{ ruleId: "hypertension-salt", severity: "WARN", message }];
}

function alcoholRule(text: string, p: SafetyProfile, conds: Set<string>, active: Set<string>, mentioned: Set<string>): SafetyFlag[] {
  if (findTerms(normalize(text), ALCOHOL_TERMS).length === 0) return [];
  const L = p.language;
  const flags: SafetyFlag[] = [];
  if (active.has("metformin")) {
    flags.push({
      ruleId: "metformin-alcohol",
      severity: "ASK_DOCTOR",
      message: t(L,
        "Alcohol with metformin can cause low blood sugar and, rarely, a serious condition called lactic acidosis.",
        "मेटफॉर्मिन के साथ शराब से शुगर बहुत कम हो सकती है और कभी-कभी लैक्टिक एसिडोसिस नाम की गंभीर समस्या हो सकती है।"),
    });
  } else if (conds.has("diabetes")) {
    flags.push({
      ruleId: "diabetes-alcohol",
      severity: "WARN",
      message: t(L,
        "Alcohol can make blood sugar go too low in people with diabetes, especially on an empty stomach.",
        "डायबिटीज़ में शराब से शुगर बहुत कम हो सकती है, खासकर खाली पेट।"),
    });
  }
  if (active.has("paracetamol") || mentioned.has("paracetamol")) {
    flags.push({
      ruleId: "paracetamol-alcohol",
      severity: "WARN",
      message: t(L,
        "Alcohol together with paracetamol can harm the liver.",
        "पैरासिटामोल के साथ शराब लिवर को नुकसान पहुँचा सकती है।"),
    });
  }
  if (flags.length === 0 && active.size > 0) {
    flags.push({
      ruleId: "alcohol-general",
      severity: "INFO",
      message: t(L, "Alcohol can interact with many medicines.", "शराब कई दवाओं के साथ असर बदल सकती है।"),
    });
  }
  return flags;
}

function grapefruitRule(text: string, p: SafetyProfile, active: Set<string>, mentioned: Set<string>): SafetyFlag[] {
  if (findTerms(normalize(text), GRAPEFRUIT_TERMS).length === 0) return [];
  const hits = [...new Set([...active, ...mentioned])].filter((i) => GRAPEFRUIT_SENSITIVE.has(i));
  if (hits.length === 0) return [];
  return [{
    ruleId: "grapefruit",
    severity: "WARN",
    message: t(p.language,
      `Grapefruit can increase the effect of ${hits.join(" and ")} and cause side effects like dizziness.`,
      `चकोतरा (ग्रेपफ्रूट) ${hits.join(" और ")} का असर बढ़ा सकता है और चक्कर जैसी परेशानी हो सकती है।`),
  }];
}

function duplicateRule(p: SafetyProfile, mentions: DrugMention[]): SafetyFlag[] {
  const flags: SafetyFlag[] = [];
  const L = p.language;
  // Mentioned product vs. a *different* saved product with the same ingredient.
  for (const m of mentions) {
    for (const med of p.medications) {
      const ownName = `${med.name} ${med.genericName ?? ""}`.toLowerCase();
      if (hasTerm(normalize(ownName), m.term)) continue; // asking about their own medicine
      const shared = m.ingredients.filter((i) => ingredientsOfMed(med).includes(i));
      if (shared.length > 0) {
        flags.push({
          ruleId: "duplicate-ingredient",
          severity: "ASK_DOCTOR",
          message: t(L,
            `${cap(m.term)} contains ${shared.join(" and ")}, the same medicine as ${p.name}'s ${med.name}. Taking both can mean a double dose.`,
            `${cap(m.term)} में ${shared.join(" और ")} है, जो ${p.name} की ${med.name} में भी है। दोनों लेने से डबल डोज़ हो सकती है।`),
        });
      }
    }
  }
  // Two different products in the same question sharing an ingredient ("Crocin and Dolo").
  for (let i = 0; i < mentions.length; i++) {
    for (let j = i + 1; j < mentions.length; j++) {
      const shared = mentions[i].ingredients.filter((x) => mentions[j].ingredients.includes(x));
      if (shared.length > 0) {
        flags.push({
          ruleId: "duplicate-ingredient",
          severity: "ASK_DOCTOR",
          message: t(L,
            `${cap(mentions[i].term)} and ${cap(mentions[j].term)} both contain ${shared.join(" and ")}. Taking both can mean a double dose.`,
            `${cap(mentions[i].term)} और ${cap(mentions[j].term)} दोनों में ${shared.join(" और ")} है। दोनों लेने से डबल डोज़ हो सकती है।`),
        });
      }
    }
  }
  return flags;
}

function allergyRule(text: string, p: SafetyProfile, ingredients: Set<string>): SafetyFlag[] {
  const flags: SafetyFlag[] = [];
  const s = normalize(text);
  for (const raw of p.allergies) {
    const allergy = raw.toLowerCase().trim();
    if (!allergy) continue;
    const classMembers = ALLERGY_CLASSES[allergy] ?? [allergy];
    const drugHit = [...ingredients].find((i) => classMembers.includes(i) || i === allergy);
    const foodHit = hasTerm(s, allergy);
    if (drugHit || foodHit) {
      const what = drugHit && drugHit !== allergy ? `${cap(drugHit)} belongs to the ${allergy} group` : `This contains ${allergy}`;
      flags.push({
        ruleId: "allergy",
        severity: "ASK_DOCTOR",
        message: t(p.language,
          `${p.name} is allergic to ${allergy}. ${what}.`,
          `${p.name} को ${allergy} से एलर्जी है। ${drugHit && drugHit !== allergy ? `${cap(drugHit)} उसी ${allergy} समूह की दवा है।` : `इसमें ${allergy} है।`}`),
      });
    }
  }
  return flags;
}

function nsaidRules(p: SafetyProfile, conds: Set<string>, active: Set<string>, mentioned: Set<string>): SafetyFlag[] {
  const nsaids = [...mentioned].filter((i) => NSAIDS.has(i));
  if (nsaids.length === 0) return [];
  const L = p.language;
  const name = nsaids.join(", ");
  const flags: SafetyFlag[] = [];
  if (conds.has("kidney")) {
    flags.push({
      ruleId: "nsaid-kidney",
      severity: "ASK_DOCTOR",
      message: t(L, `Painkillers like ${name} can harm the kidneys.`, `${name} जैसी दर्द की दवाएँ किडनी को नुकसान पहुँचा सकती हैं।`),
    });
  }
  if (conds.has("hypertension")) {
    flags.push({
      ruleId: "nsaid-hypertension",
      severity: "WARN",
      message: t(L, `Painkillers like ${name} can raise blood pressure.`, `${name} जैसी दर्द की दवाएँ बीपी बढ़ा सकती हैं।`),
    });
  }
  const thinners = [...active].filter((i) => BLOOD_THINNERS.has(i) && !nsaids.includes(i));
  if (thinners.length > 0) {
    flags.push({
      ruleId: "nsaid-bleeding",
      severity: "ASK_DOCTOR",
      message: t(L,
        `${cap(name)} together with ${thinners.join(", ")} increases the risk of bleeding.`,
        `${cap(name)} को ${thinners.join(", ")} के साथ लेने से खून बहने का खतरा बढ़ता है।`),
    });
  }
  return flags;
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** All rules for a free-text question ("Can I eat 100 g of sugar?", "Can I take Crocin?"). */
export function evaluateQuestion(text: string, p: SafetyProfile): SafetyFlag[] {
  const conds = canonicalConditions(p.conditions);
  const active = new Set(p.medications.flatMap(ingredientsOfMed));
  const mentions = mentionedDrugs(text);
  const mentionedIngredients = new Set(mentions.flatMap((m) => m.ingredients));
  return mergeFlags(
    sugarRule(text, p, conds),
    saltRule(text, p, conds),
    alcoholRule(text, p, conds, active, mentionedIngredients),
    grapefruitRule(text, p, active, mentionedIngredients),
    duplicateRule(p, mentions),
    allergyRule(text, p, mentionedIngredients),
    nsaidRules(p, conds, active, mentionedIngredients),
  );
}

/**
 * Checks medicines being added against the saved list, allergies and conditions.
 * Used at intake, after the caregiver approves (flags become precautions; nothing is blocked).
 */
export function checkNewMedications(
  newMeds: { name: string; genericName: string | null }[],
  p: SafetyProfile,
): SafetyFlag[] {
  const conds = canonicalConditions(p.conditions);
  const existing = new Set(p.medications.flatMap(ingredientsOfMed));
  const flags: SafetyFlag[] = [];
  const L = p.language;
  const seen = new Map<string, string>(); // ingredient -> first new med name

  for (const med of newMeds) {
    const ingredients = ingredientsOfMed(med);
    for (const ing of ingredients) {
      const sameSaved = p.medications.find(
        (m) => ingredientsOfMed(m).includes(ing) && m.name.toLowerCase() !== med.name.toLowerCase(),
      );
      const sameNew = seen.get(ing);
      const other = sameSaved?.name ?? (sameNew && sameNew !== med.name ? sameNew : null);
      if (other) {
        flags.push({
          ruleId: "duplicate-ingredient",
          severity: "ASK_DOCTOR",
          message: t(L,
            `${med.name} and ${other} both contain ${ing}. Taking both can mean a double dose.`,
            `${med.name} और ${other} दोनों में ${ing} है। दोनों लेने से डबल डोज़ हो सकती है।`),
        });
      }
      if (!seen.has(ing)) seen.set(ing, med.name);
    }
    flags.push(...allergyRule(`${med.name} ${med.genericName ?? ""}`, p, new Set(ingredients)));
    flags.push(...nsaidRules(p, conds, existing, new Set(ingredients)));
  }
  return mergeFlags(flags);
}
