import { NUMBER_WORDS } from "@/lib/safety/lexicon";

/**
 * Deterministic quantity parser for questions like
 *   "Can I eat 100 g of sugar?", "2 glasses of wine", "a cup of tea", "sugar 100g",
 *   "two rasgullas", "half a plate of halwa", "दो लड्डू".
 */

export type Unit =
  | "g" | "kg" | "mg" | "ml" | "l"
  | "tsp" | "tbsp" | "cup" | "glass" | "bottle" | "can" | "peg" | "shot"
  | "piece" | "plate" | "bowl" | "slice" | "scoop" | "pinch" | "tablet";

export type Quantity = {
  /** Numeric amount in `unit` (or a count when unit is null). */
  amount: number;
  unit: Unit | null;
  /** Item the amount refers to, lower-case, 1–2 words ("sugar", "gulab jamun"). Empty if none. */
  item: string;
  /** Amount converted to grams (mass units) or millilitres (volume units), else null. */
  grams: number | null;
  ml: number | null;
};

const UNIT_ALIASES: Record<string, Unit> = {
  g: "g", gm: "g", gms: "g", gram: "g", grams: "g", gramme: "g", grammes: "g", "ग्राम": "g",
  kg: "kg", kgs: "kg", kilo: "kg", kilos: "kg", kilogram: "kg", kilograms: "kg", "किलो": "kg",
  mg: "mg", milligram: "mg", milligrams: "mg",
  ml: "ml", millilitre: "ml", millilitres: "ml", milliliter: "ml", milliliters: "ml",
  l: "l", litre: "l", litres: "l", liter: "l", liters: "l", "लीटर": "l",
  tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp", spoon: "tsp", spoons: "tsp", spoonful: "tsp", spoonfuls: "tsp", "चम्मच": "tsp",
  tbsp: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp",
  cup: "cup", cups: "cup", "कप": "cup",
  glass: "glass", glasses: "glass", "गिलास": "glass",
  bottle: "bottle", bottles: "bottle", "बोतल": "bottle",
  can: "can", cans: "can",
  peg: "peg", pegs: "peg", "पेग": "peg",
  shot: "shot", shots: "shot",
  piece: "piece", pieces: "piece", pc: "piece", pcs: "piece", "टुकड़ा": "piece", "टुकड़े": "piece",
  plate: "plate", plates: "plate", "प्लेट": "plate",
  bowl: "bowl", bowls: "bowl", katori: "bowl", "कटोरी": "bowl",
  slice: "slice", slices: "slice",
  scoop: "scoop", scoops: "scoop",
  pinch: "pinch", pinches: "pinch", "चुटकी": "pinch",
  tablet: "tablet", tablets: "tablet", tab: "tablet", tabs: "tablet", pill: "tablet", pills: "tablet", "गोली": "tablet",
};

const GRAMS_PER: Partial<Record<Unit, number>> = { g: 1, kg: 1000, mg: 0.001 };
const ML_PER: Partial<Record<Unit, number>> = { ml: 1, l: 1000 };

/** Words that end an item phrase. */
const STOP = new Set([
  "and", "or", "with", "in", "on", "per", "a", "an", "the", "of", "day", "daily", "today", "now", "every", "each",
  "is", "it", "ok", "okay", "safe", "if", "can", "i", "she", "he", "we", "my", "her", "his", "for", "at", "after",
  "before", "time", "times", "week", "please", "also", "too", "more", "than", "this", "that", "will", "would",
  "और", "या", "के", "का", "की", "में", "से", "क्या", "रोज़", "रोज", "साथ", "खा", "पी", "सकती", "सकता", "सकते", "हूँ", "है",
]);
const LINKERS = new Set(["of", "का", "की", "के"]);

type Token = { text: string; kind: "num" | "word" | "punct" };

function tokenize(input: string): Token[] {
  const re = /(\d+(?:\.\d+)?(?:\/\d+)?|[½¼¾])|([a-z]+(?:-[a-z]+)*|[ऀ-ॿ]+)|([.,;!?])/g;
  const out: Token[] = [];
  for (const m of input.toLowerCase().matchAll(re)) {
    if (m[1]) out.push({ text: m[1], kind: "num" });
    else if (m[2]) out.push({ text: m[2], kind: "word" });
    else if (m[3]) out.push({ text: m[3], kind: "punct" });
  }
  return out;
}

function numericValue(t: string): number | null {
  if (t === "½") return 0.5;
  if (t === "¼") return 0.25;
  if (t === "¾") return 0.75;
  if (t.includes("/")) {
    const [a, b] = t.split("/").map(Number);
    return b ? a / b : null;
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Reads a number starting at i. Returns value and the index after it. */
function readNumber(tokens: Token[], i: number): { value: number; next: number; article: boolean } | null {
  const t = tokens[i];
  if (!t) return null;
  if (t.kind === "num") {
    const v = numericValue(t.text);
    return v === null ? null : { value: v, next: i + 1, article: false };
  }
  if (t.kind !== "word") return null;
  // "a couple of", "a few", "a dozen", "half a", "a half"
  if ((t.text === "a" || t.text === "an") && tokens[i + 1]?.kind === "word") {
    const nxt = tokens[i + 1].text;
    if (nxt === "couple" || nxt === "few" || nxt === "dozen" || nxt === "half") {
      const skipOf = tokens[i + 2]?.text === "of" ? 1 : 0;
      return { value: NUMBER_WORDS[nxt], next: i + 2 + skipOf, article: false };
    }
    return { value: 1, next: i + 1, article: true }; // only valid before a unit
  }
  if (t.text in NUMBER_WORDS) {
    let value = NUMBER_WORDS[t.text];
    let next = i + 1;
    // "half a cup" / "two dozen"
    if (t.text === "half" && (tokens[next]?.text === "a" || tokens[next]?.text === "an")) next += 1;
    if (tokens[next]?.text === "dozen") {
      value *= 12;
      next += 1;
    }
    if (tokens[next]?.text === "of") next += 1; // "couple of"
    return { value, next, article: false };
  }
  return null;
}

function readItem(tokens: Token[], i: number): string {
  const words: string[] = [];
  for (let j = i; j < tokens.length && words.length < 2; j++) {
    const t = tokens[j];
    if (t.kind !== "word" || STOP.has(t.text) || t.text in UNIT_ALIASES) break;
    words.push(t.text);
  }
  return words.join(" ");
}

/** The word just before index i, if it can be an item ("sugar 100 g"). */
function readItemBefore(tokens: Token[], i: number): string {
  const t = tokens[i - 1];
  if (!t || t.kind !== "word" || STOP.has(t.text) || t.text in UNIT_ALIASES || t.text in NUMBER_WORDS) return "";
  return t.text;
}

export function parseQuantities(text: string): Quantity[] {
  const tokens = tokenize(text);
  const out: Quantity[] = [];
  let i = 0;
  while (i < tokens.length) {
    const num = readNumber(tokens, i);
    if (!num) {
      i += 1;
      continue;
    }
    let j = num.next;
    const unitTok = tokens[j];
    const unit = unitTok?.kind === "word" ? (UNIT_ALIASES[unitTok.text] ?? null) : null;

    if (num.article && !unit) {
      i += 1; // a bare "a"/"an" is not a quantity
      continue;
    }
    if (unit) j += 1;
    if (tokens[j] && LINKERS.has(tokens[j].text)) j += 1;
    // "a cup of a ..." is rare; tolerate a stray article before the item.
    if (tokens[j]?.text === "a" || tokens[j]?.text === "an") j += 1;

    let item = readItem(tokens, j);
    if (!item && unit) item = readItemBefore(tokens, i);
    if (!unit && !item) {
      i = num.next;
      continue;
    }

    const grams = unit && GRAMS_PER[unit] !== undefined ? num.value * (GRAMS_PER[unit] ?? 0) : null;
    const ml = unit && ML_PER[unit] !== undefined ? num.value * (ML_PER[unit] ?? 0) : null;
    out.push({ amount: num.value, unit, item, grams, ml });
    i = j + Math.max(1, item.split(" ").filter(Boolean).length);
  }
  return out;
}
