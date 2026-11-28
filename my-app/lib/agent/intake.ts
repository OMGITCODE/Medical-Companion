import type {
  ExtractedMed,
  FoodRelationT,
  IntakeField,
  LlmExtractedMed,
  MedicationFormT,
} from "@/lib/agent/schemas";
import { INTAKE_FIELDS } from "@/lib/agent/schemas";
import { parseFrequency } from "@/lib/schedule/frequency";
import { HHMM_RE } from "@/lib/schedule/time";

// ---------------------------------------------------------------------------
// Deterministic parsers for user answers (LLM is only a fallback normaliser).
// ---------------------------------------------------------------------------

const UNIT_ALIASES: Record<string, string> = {
  mg: "mg",
  milligram: "mg",
  milligrams: "mg",
  mcg: "mcg",
  µg: "mcg",
  microgram: "mcg",
  micrograms: "mcg",
  g: "g",
  gm: "g",
  gram: "g",
  grams: "g",
  ml: "ml",
  millilitre: "ml",
  milliliter: "ml",
  iu: "IU",
  unit: "units",
  units: "units",
  "%": "%",
};

/** "500mg" / "500 MG" / "0.5 grams" / "10 units" -> "500 mg" etc. null if no number+unit. */
export function parseStrength(input: string | null | undefined): string | null {
  if (!input) return null;
  const m = input
    .toLowerCase()
    .match(/(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)\s*(mg|mcg|µg|micrograms?|milligrams?|grams?|gm|g|ml|millilit(?:re|er)s?|iu|units?|%)(?![a-z])/);
  if (!m) return null;
  const unitKey = m[2].replace(/s$/, "").replace(/millilit(?:re|er)/, "ml");
  const unit = UNIT_ALIASES[m[2]] ?? UNIT_ALIASES[unitKey] ?? m[2];
  return `${m[1].replace(/\s+/g, "")} ${unit}`;
}

export function parseFoodRelation(input: string | null | undefined): FoodRelationT | null {
  if (!input) return null;
  const t = ` ${input.toLowerCase()} `;
  if (/before (food|meals?|breakfast|lunch|dinner|eating)|empty stomach|\bac\b|khane se pehle|खाने से पहले|खाली पेट/.test(t)) {
    return "BEFORE_FOOD";
  }
  if (/after (food|meals?|breakfast|lunch|dinner|eating)|\bpc\b|khane ke baad|खाने के बाद/.test(t)) {
    return "AFTER_FOOD";
  }
  if (/with (food|meals?|breakfast|lunch|dinner)|during (meals?|food)|khane ke saath|खाने के साथ/.test(t)) {
    return "WITH_FOOD";
  }
  if (/any ?time|doesn'?t matter|no matter|not related|either|कभी भी|कोई फर्क नहीं/.test(t)) return "ANY";
  return null;
}

export type ParsedDuration = { durationDays: number | null; ongoing: boolean };

export function parseDuration(input: string | null | undefined): ParsedDuration | null {
  if (!input) return null;
  const t = input.toLowerCase();
  if (/ongoing|continue|continuous|long[- ]term|lifelong|life long|forever|regular|till further|until further|no end|हमेशा|लगातार/.test(t)) {
    return { durationDays: null, ongoing: true };
  }
  // Indian shorthand: "x 5/7" = 5 days, "x 2/52" = 2 weeks, "x 1/12" = 1 month.
  const slash = t.match(/(\d+)\s*\/\s*(7|52|12)\b/);
  if (slash) {
    const n = Number(slash[1]);
    const mult = slash[2] === "7" ? 1 : slash[2] === "52" ? 7 : 30;
    return { durationDays: n * mult, ongoing: false };
  }
  const m = t.match(/(\d+)\s*(days?|d\b|weeks?|wks?|w\b|months?|mos?|दिन|हफ्ते|हफ़्ते|सप्ताह|महीने|महीना)/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2];
  const days = /^(w|week|wk|हफ्ते|हफ़्ते|सप्ताह)/.test(unit) ? n * 7 : /^(mo|month|महीने|महीना)/.test(unit) ? n * 30 : n;
  if (days < 1 || days > 3650) return null;
  return { durationDays: days, ongoing: false };
}

export function saysDontKnow(input: string): boolean {
  return /don'?t know|do not know|not sure|no idea|skip|unknown|pata nahi|पता नहीं|नहीं पता|मालूम नहीं/i.test(input);
}

// ---------------------------------------------------------------------------
// Completeness
// ---------------------------------------------------------------------------

export function isFieldMissing(med: ExtractedMed, field: IntakeField): boolean {
  switch (field) {
    case "strength":
      return parseStrength(med.strength) === null;
    case "frequency":
      return !((med.timesOfDay?.length ?? 0) > 0 || parseFrequency(med.frequency) !== null);
    case "foodRelation":
      return med.foodRelation === null;
    case "duration":
      return !(med.ongoing === true || (med.durationDays !== null && med.durationDays > 0));
  }
}

export function missingFields(med: ExtractedMed): IntakeField[] {
  return INTAKE_FIELDS.filter((f) => isFieldMissing(med, f));
}

/**
 * A typed request that already gives a clock time ("schedule paracetamol daily at 11:33") is a reminder:
 * fill what wasn't said with neutral defaults instead of asking one question per field. Everything stays
 * editable on the confirmation card, which still needs the caregiver's tap.
 */
export function fillReminderDefaults(med: ExtractedMed): ExtractedMed {
  if (!(med.timesOfDay?.length ?? 0)) return med;
  const out: ExtractedMed = { ...med, skipped: [...med.skipped] };
  if (out.foodRelation === null) out.foodRelation = "ANY";
  if (!(out.ongoing === true || (out.durationDays !== null && out.durationDays > 0))) out.ongoing = true;
  if (parseStrength(out.strength) === null) {
    out.strength = "as prescribed";
    if (!out.skipped.includes("strength")) out.skipped.push("strength");
  }
  return out;
}

/** First (medicine, field) that is missing and the user hasn't skipped. */
export function nextMissing(meds: ExtractedMed[]): { index: number; field: IntakeField } | null {
  for (let i = 0; i < meds.length; i++) {
    for (const field of missingFields(meds[i])) {
      if (!meds[i].skipped.includes(field)) return { index: i, field };
    }
  }
  return null;
}

/** Apply a user's answer to one field. Returns null if the answer couldn't be understood. */
export function applyAnswer(med: ExtractedMed, field: IntakeField, answer: string): ExtractedMed | null {
  switch (field) {
    case "strength": {
      const s = parseStrength(answer);
      return s ? { ...med, strength: s } : null;
    }
    case "frequency": {
      const f = parseFrequency(answer);
      return f ? { ...med, frequency: answer.trim(), timesOfDay: null } : null;
    }
    case "foodRelation": {
      const f = parseFoodRelation(answer);
      return f ? { ...med, foodRelation: f } : null;
    }
    case "duration": {
      const d = parseDuration(answer);
      return d ? { ...med, durationDays: d.durationDays, ongoing: d.ongoing } : null;
    }
  }
}

// ---------------------------------------------------------------------------
// Questions (deterministic, so re-running the node on resume asks the same thing).
// ---------------------------------------------------------------------------

export function questionFor(med: ExtractedMed, field: IntakeField, language: string, retry: boolean): string {
  const n = med.name;
  if (language === "hi") {
    const q: Record<IntakeField, string> = {
      strength: `${n} की कितनी ताकत (डोज़) है? जैसे 500 mg।`,
      frequency: `${n} दिन में कितनी बार लेनी है? जैसे सुबह-रात, या 1-0-1।`,
      foodRelation: `${n} खाने से पहले लेनी है, खाने के बाद, या कभी भी?`,
      duration: `${n} कितने दिन लेनी है? या यह लगातार चलेगी?`,
    };
    return (retry ? "माफ़ कीजिए, मैं समझ नहीं पाया। " : "") + q[field];
  }
  const q: Record<IntakeField, string> = {
    strength: `What is the dose of ${n}? For example, 500 mg.`,
    frequency: `How often should ${n} be taken? For example, morning and night, or 1-0-1.`,
    foodRelation: `Should ${n} be taken before food, after food, or any time?`,
    duration: `For how many days should ${n} be taken? Or is it ongoing?`,
  };
  return (retry ? "Sorry, I didn't catch that. " : "") + q[field];
}

/** Hint for the LLM fallback normaliser: what a valid answer looks like. */
export const FIELD_FORMAT_HINT: Record<IntakeField, string> = {
  strength: "a strength with a unit, e.g. '500 mg' or '5 ml'",
  frequency: "how often, e.g. 'twice daily', 'once daily at night', '1-0-1', 'every 8 hours' or 'as needed'",
  foodRelation: "exactly one of 'before food', 'after food', 'with food', 'any time'",
  duration: "a duration like '5 days', '2 weeks', '1 month', or 'ongoing'",
};

// ---------------------------------------------------------------------------
// LLM extraction -> clean ExtractedMed (drop invented values, normalise units).
// ---------------------------------------------------------------------------

export function normalizeExtracted(raw: LlmExtractedMed): ExtractedMed | null {
  const name = raw.name.trim();
  if (!name) return null;
  const times = (raw.timesOfDay ?? []).map((t) => t.trim()).filter((t) => HHMM_RE.test(t));
  const days = raw.durationDays !== null && Number.isInteger(raw.durationDays) && raw.durationDays > 0 ? raw.durationDays : null;
  const qty = raw.quantity !== null && Number.isInteger(raw.quantity) && raw.quantity >= 0 ? raw.quantity : null;
  return {
    name,
    genericName: raw.genericName?.trim() || null,
    strength: parseStrength(raw.strength) ?? null,
    form: raw.form,
    frequency: raw.frequency?.trim() || null,
    timesOfDay: times.length > 0 ? times : null,
    foodRelation: raw.foodRelation,
    durationDays: days,
    ongoing: raw.ongoing === true ? true : days !== null ? false : null,
    quantity: qty,
    notes: raw.notes?.trim() || null,
    skipped: [],
  };
}

export function defaultForm(med: ExtractedMed): MedicationFormT {
  return med.form ?? "TABLET";
}
