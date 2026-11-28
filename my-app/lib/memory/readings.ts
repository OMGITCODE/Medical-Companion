/**
 * Deterministic vital-sign parser (never the LLM: these numbers matter).
 *   "her fasting sugar was 182 this morning"  -> BLOOD_SUGAR 182 mg/dL, FASTING
 *   "BP 150/95", "pressure 140 over 90"        -> BLOOD_PRESSURE 150/95
 *   "sugar 7.8 mmol"                            -> 140 mg/dL
 *   "pulse 88", "SpO2 94%", "weight 62 kg", "temp 101 F", "शुगर 180 आई"
 * Out-of-range numbers are ignored rather than guessed.
 */

export type ReadingKindT = "BLOOD_SUGAR" | "BLOOD_PRESSURE" | "PULSE" | "SPO2" | "WEIGHT" | "TEMPERATURE";
export type ReadingContextT = "FASTING" | "AFTER_MEAL" | "BEDTIME" | "RANDOM";

export type ParsedReading = {
  kind: ReadingKindT;
  value: number;
  value2: number | null;
  unit: string;
  context: ReadingContextT | null;
  /** Days before today it was measured (0 = today, 1 = yesterday). */
  daysAgo: number;
};

export const READING_LABEL: Record<ReadingKindT, { en: string; hi: string }> = {
  BLOOD_SUGAR: { en: "Blood sugar", hi: "शुगर" },
  BLOOD_PRESSURE: { en: "Blood pressure", hi: "बीपी" },
  PULSE: { en: "Pulse", hi: "नब्ज़" },
  SPO2: { en: "Oxygen (SpO2)", hi: "ऑक्सीजन (SpO2)" },
  WEIGHT: { en: "Weight", hi: "वज़न" },
  TEMPERATURE: { en: "Temperature", hi: "तापमान" },
};

const NUM = String.raw`(\d{1,3}(?:\.\d{1,2})?)`;
/** Words allowed between a keyword and its number ("sugar level was around 180"). */
const GAP = String.raw`(?:\s*(?:level|reading|count|value|is|was|were|came|comes|came out|showed|shows|of|at|around|about|approx|approximately|today|this morning|this evening|now|after (?:lunch|dinner|breakfast|food|meals?|eating)|before (?:breakfast|food|meals?|bed)|fasting|random|pp|=|:|-|आया|आई|थी|था|है)?\s*){0,4}`;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function sugarContext(text: string): ReadingContextT | null {
  if (/fasting|empty stomach|before (breakfast|food|meal|eating)|\bfbs\b|\bfbg\b|खाली पेट|फास्टिंग/.test(text)) return "FASTING";
  if (/after (food|meal|lunch|dinner|breakfast|eating)|post[- ]?(meal|lunch|prandial)|\bpp\b|\bppbs\b|\bpp2bs\b|खाने के बाद/.test(text)) return "AFTER_MEAL";
  if (/bedtime|before bed|before sleep|at night|सोने से पहले/.test(text)) return "BEDTIME";
  if (/random|\brbs\b/.test(text)) return "RANDOM";
  return null;
}

function daysAgo(text: string): number {
  if (/day before yesterday|परसों/.test(text)) return 2;
  if (/yesterday|last night|कल/.test(text)) return 1;
  return 0;
}

function parseSugar(t: string): ParsedReading | null {
  const re = new RegExp(
    // A food amount ("sugar 100 g", "sugar 2 spoons") is not a blood-sugar reading.
    String.raw`(?:blood sugar|blood glucose|sugar|glucose|\bfbs\b|\bppbs\b|\brbs\b|\bfbg\b|fasting|शुगर|शक्कर)${GAP}${NUM}(?![\d.])(?!\s*(?:g|gm|gms|grams?|kg|spoons?|tsp|teaspoons?|tbsp|cups?|ग्राम|चम्मच)\b)\s*(mg\s*/?\s*dl|mmol(?:\s*/\s*l)?)?`,
  );
  const m = t.match(re) ?? t.match(new RegExp(String.raw`${NUM}\s*(mg\s*/\s*dl|mmol\s*/\s*l)`));
  if (!m) return null;
  let value = Number(m[1]);
  const unit = m[2] ?? "";
  if (unit.startsWith("mmol") || (!unit && value > 1.5 && value < 33 && /mmol/.test(t))) value = value * 18;
  else if (!unit && value < 20) return null; // "sugar 2 times a day" etc.
  if (value < 20 || value > 700) return null;
  return { kind: "BLOOD_SUGAR", value: Math.round(value), value2: null, unit: "mg/dL", context: sugarContext(t), daysAgo: daysAgo(t) };
}

function parseBp(t: string): ParsedReading | null {
  const pair = String.raw`(\d{2,3})\s*(?:/|over|by|-)\s*(\d{2,3})`;
  const m =
    t.match(new RegExp(String.raw`(?:\bbp\b|blood pressure|pressure|बीपी|ब्लड प्रेशर)${GAP}${pair}`)) ??
    t.match(new RegExp(String.raw`${pair}\s*(?:mm\s*hg|mmhg)`));
  if (m) {
    const sys = Number(m[1]);
    const dia = Number(m[2]);
    if (sys < 60 || sys > 260 || dia < 30 || dia > 160 || dia >= sys) return null;
    return { kind: "BLOOD_PRESSURE", value: sys, value2: dia, unit: "mmHg", context: null, daysAgo: daysAgo(t) };
  }
  // Only the top (systolic) number: "bp 150", "pressure was 160". Stored with value2 = null.
  const single = t.match(
    new RegExp(String.raw`(?:\bbp\b|blood pressure|pressure|बीपी|ब्लड प्रेशर)${GAP}(\d{2,3})(?![\d.])(?!\s*(?:/|over|by)\s*\d)`),
  );
  if (!single) return null;
  const sys = Number(single[1]);
  if (sys < 70 || sys > 260) return null;
  return { kind: "BLOOD_PRESSURE", value: sys, value2: null, unit: "mmHg", context: null, daysAgo: daysAgo(t) };
}

function parseSimple(
  t: string,
  kind: ReadingKindT,
  keywords: string,
  unitRe: string,
  range: [number, number],
  unit: string,
): ParsedReading | null {
  const m = t.match(new RegExp(String.raw`(?:${keywords})${GAP}${NUM}\s*(?:${unitRe})?`));
  if (!m) return null;
  const v = Number(m[1]);
  if (v < range[0] || v > range[1]) return null;
  return { kind, value: round1(v), value2: null, unit, context: null, daysAgo: daysAgo(t) };
}

function parseWeight(t: string): ParsedReading | null {
  const m = t.match(new RegExp(String.raw`(?:weight|weighs|weighed|वज़न|वजन)${GAP}${NUM}\s*(kg|kgs|kilos?|lb|lbs|pounds|किलो)?`));
  if (!m) return null;
  let v = Number(m[1]);
  if (m[2] && /^(lb|lbs|pounds)$/.test(m[2])) v = v * 0.4536;
  if (v < 20 || v > 250) return null;
  return { kind: "WEIGHT", value: round1(v), value2: null, unit: "kg", context: null, daysAgo: daysAgo(t) };
}

function parseTemperature(t: string): ParsedReading | null {
  const m = t.match(new RegExp(String.raw`(?:temperature|\btemp\b|fever|बुखार|तापमान)${GAP}${NUM}\s*(°?\s*[fc]\b|degrees?)?`));
  if (!m) return null;
  let v = Number(m[1]);
  const unit = (m[2] ?? "").replace(/[°\s]/g, "");
  if (unit === "c" || (!unit && v >= 34 && v <= 43)) v = v * 1.8 + 32; // store °F
  if (v < 93 || v > 110) return null;
  return { kind: "TEMPERATURE", value: round1(v), value2: null, unit: "°F", context: null, daysAgo: daysAgo(t) };
}

/** All readings stated in a message (at most one per kind). */
export function parseReadings(input: string): ParsedReading[] {
  const t = ` ${input.toLowerCase().replace(/[,;]/g, " ").replace(/\s+/g, " ")} `;
  const out: ParsedReading[] = [];
  const bp = parseBp(t);
  if (bp) out.push(bp);
  // Remove the BP pair so "bp 140/90 sugar 180" can't read 140 as sugar.
  const rest = bp ? t.replace(/(\d{2,3})\s*(?:\/|over|by)\s*(\d{2,3})/, " ") : t;
  const sugar = parseSugar(rest);
  if (sugar) out.push(sugar);
  const pulse = parseSimple(rest, "PULSE", String.raw`pulse|heart rate|\bhr\b|नब्ज़|नाड़ी|धड़कन`, "bpm|beats", [25, 230], "bpm");
  if (pulse) out.push(pulse);
  const spo2 = parseSimple(rest, "SPO2", String.raw`spo2|sp02|oxygen|\bo2\b|saturation|ऑक्सीजन`, "%|percent", [50, 100], "%");
  if (spo2) out.push(spo2);
  const weight = parseWeight(rest);
  if (weight) out.push(weight);
  const temp = parseTemperature(rest);
  if (temp) out.push(temp);
  return out;
}

/** Which reading the conversation is about, from the most specific keyword found. */
const KIND_KEYWORDS: [ReadingKindT, RegExp, string][] = [
  ["BLOOD_PRESSURE", /\bbp\b|blood pressure|\bpressure\b|बीपी|ब्लड प्रेशर/, "bp"],
  ["BLOOD_SUGAR", /\bsugar\b|glucose|\bfbs\b|\bppbs\b|शुगर/, "sugar"],
  ["SPO2", /spo2|oxygen|saturation|ऑक्सीजन/, "spo2"],
  ["PULSE", /\bpulse\b|heart rate|नब्ज़|धड़कन/, "pulse"],
  ["WEIGHT", /\bweigh|वज़न|वजन/, "weight"],
  ["TEMPERATURE", /temperature|\btemp\b|fever|बुखार/, "temperature"],
];

function kindIn(text: string): { kind: ReadingKindT; keyword: string; at: number } | null {
  const t = text.toLowerCase();
  let best: { kind: ReadingKindT; keyword: string; at: number } | null = null;
  for (const [kind, re, keyword] of KIND_KEYWORDS) {
    const m = re.exec(t);
    // The LAST mention wins ("…sugar was fine. What is her blood pressure?" -> BP).
    if (m) {
      const all = [...t.matchAll(new RegExp(re.source, "g"))];
      const at = all[all.length - 1].index ?? m.index;
      if (!best || at > best.at) best = { kind, keyword, at };
    }
  }
  return best;
}

/**
 * Readings in the latest message, using the conversation for short replies:
 *   assistant: "What is her current blood pressure reading?"  user: "150"   -> BP 150
 *   user: "her sugar is high"  assistant: "What was the reading?"  user: "220 fasting" -> sugar 220
 * `context` = recent earlier messages, newest first (the assistant's last question first).
 */
export function parseReadingsInContext(text: string, context: string[]): ParsedReading[] {
  const direct = parseReadings(text);
  if (direct.length > 0) return direct;
  const words = text.trim().split(/\s+/).filter(Boolean);
  // Only short, number-led replies are read in context ("150", "150/95", "around 182 fasting").
  if (!/\d/.test(text) || words.length > 6) return [];
  for (const c of context) {
    const hit = kindIn(c);
    if (hit) return parseReadings(`${hit.keyword} ${text}`).filter((r) => r.kind === hit.kind);
  }
  return [];
}

/**
 * Should these readings be saved? A hypothetical question ("Is 180 sugar high?") should not be
 * logged as a measurement; a report ("her sugar was 180 today, is that high?") should.
 */
export function looksLikeMeasurement(input: string): boolean {
  const t = input.toLowerCase();
  const question = /\?\s*$/.test(t.trim()) || /^\s*(is|are|should|what|can|could|will|would|how|does|do)\b/.test(t) || /क्या/.test(t);
  if (!question) return true;
  return /\b(was|were|came|measured|checked|tested|showed|reading|today|this morning|this evening|tonight|now|yesterday|last night|just|her|his|my|our)\b|आया|आई|था|थी|आज|अभी/.test(t);
}

export function formatReading(r: { kind: ReadingKindT; value: number; value2: number | null; unit: string; context: ReadingContextT | null }, lang = "en"): string {
  const label = READING_LABEL[r.kind][lang === "hi" ? "hi" : "en"];
  const v =
    r.kind === "BLOOD_PRESSURE"
      ? r.value2 === null
        ? `${r.value}${lang === "hi" ? " (ऊपर वाला)" : " (top number)"}`
        : `${r.value}/${r.value2}`
      : String(r.value);
  const ctx =
    r.context && r.context !== "RANDOM"
      ? lang === "hi"
        ? { FASTING: " (खाली पेट)", AFTER_MEAL: " (खाने के बाद)", BEDTIME: " (सोने से पहले)" }[r.context]
        : { FASTING: " (fasting)", AFTER_MEAL: " (after meal)", BEDTIME: " (bedtime)" }[r.context]
      : "";
  return `${label} ${v} ${r.unit}${ctx}`;
}
