/**
 * Deterministic frequency parser. Turns prescription wording into base clock times.
 * Defaults (spec): morning 08:00, afternoon 14:00, night 21:00.
 */

export const SLOT_TIMES = {
  morning: "08:00",
  midday: "12:00",
  afternoon: "14:00",
  evening: "19:00",
  night: "21:00",
} as const;

const QID_TIMES = ["08:00", "12:00", "16:00", "21:00"];

export type ParsedFrequency = {
  /** Short human label, e.g. "twice daily (1-0-1)". */
  label: string;
  /** Base clock times before any food offset. Empty when asNeeded. */
  times: string[];
  asNeeded: boolean;
};

const ONCE = { label: "once daily", times: [SLOT_TIMES.morning], asNeeded: false };
const ONCE_NIGHT = { label: "once daily at night", times: [SLOT_TIMES.night], asNeeded: false };
const TWICE = { label: "twice daily", times: [SLOT_TIMES.morning, SLOT_TIMES.night], asNeeded: false };
const THRICE = {
  label: "three times daily",
  times: [SLOT_TIMES.morning, SLOT_TIMES.afternoon, SLOT_TIMES.night],
  asNeeded: false,
};
const FOUR = { label: "four times daily", times: QID_TIMES, asNeeded: false };
const AS_NEEDED = { label: "only when needed", times: [], asNeeded: true };

function fraction(token: string): number | null {
  const t = token.trim();
  if (t === "½" || t === "1/2") return 0.5;
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  return null;
}

/** "1-0-1", "1-1-1", "0-0-1", "½-0-½", "1-1-1-1" (also with "+" or spaces). */
function parsePattern(text: string): ParsedFrequency | null {
  const m = text.match(/(?:^|\s)((?:[\d½]|1\/2)(?:\s*[-+]\s*(?:[\d½]|1\/2)){2,3})(?:\s|$)/);
  if (!m) return null;
  const counts = m[1].split(/[-+]/).map(fraction);
  if (counts.some((c) => c === null || c > 10)) return null;
  const slots =
    counts.length === 3
      ? [SLOT_TIMES.morning, SLOT_TIMES.afternoon, SLOT_TIMES.night]
      : QID_TIMES;
  const times = slots.filter((_, i) => (counts[i] ?? 0) > 0);
  if (times.length === 0) return null;
  const pattern = m[1].replace(/\s+/g, "");
  const base =
    times.length === 1 ? "once daily" : times.length === 2 ? "twice daily" : times.length === 3 ? "three times daily" : "four times daily";
  return { label: `${base} (${pattern})`, times, asNeeded: false };
}

function parseEveryNHours(text: string): ParsedFrequency | null {
  const m =
    text.match(/every\s+(\d{1,2})\s*(?:hours?|hrs?|h)\b/) ??
    text.match(/\bq\s*(\d{1,2})\s*h\b/) ??
    text.match(/(\d{1,2})\s*घंटे/);
  if (!m) return null;
  const n = Number(m[1]);
  if (n < 4 || n > 24) return null;
  if (n === 24) return { ...ONCE, label: "once daily (every 24 hours)" };
  const times: string[] = [];
  for (let mins = 8 * 60; mins < 8 * 60 + 24 * 60; mins += n * 60) {
    const wrapped = mins % 1440;
    times.push(`${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`);
  }
  return { label: `every ${n} hours`, times, asNeeded: false };
}

/** Words like "morning and night" -> slots. */
function parseSlotWords(text: string): ParsedFrequency | null {
  const found: string[] = [];
  if (/\b(morning|breakfast)\b|सुबह/.test(text)) found.push(SLOT_TIMES.morning);
  if (/\b(noon|midday|lunch)\b|दोपहर/.test(text)) found.push(SLOT_TIMES.afternoon);
  if (/\b(afternoon)\b/.test(text) && !found.includes(SLOT_TIMES.afternoon)) found.push(SLOT_TIMES.afternoon);
  if (/\b(evening)\b|शाम/.test(text)) found.push(SLOT_TIMES.evening);
  if (/\b(night|bedtime|bed time|dinner)\b|रात/.test(text)) found.push(SLOT_TIMES.night);
  if (found.length === 0) return null;
  const times = Array.from(new Set(found));
  const count = ["once", "twice", "three times", "four times"][times.length - 1] ?? `${times.length} times`;
  return { label: `${count} daily`, times, asNeeded: false };
}

export function parseFrequency(input: string | null | undefined): ParsedFrequency | null {
  if (!input) return null;
  const text = ` ${input.toLowerCase().replace(/[.,;()]/g, " ").replace(/\s+/g, " ").trim()} `;

  if (/\b(sos|prn|as needed|as required|when needed|when required|if needed|if required)\b|जरूरत/.test(text)) {
    return AS_NEEDED;
  }

  const pattern = parsePattern(text);
  if (pattern) return pattern;

  const everyN = parseEveryNHours(text);
  if (everyN) return everyN;

  if (/\b(qid|qds)\b|four times|4 times|चार बार/.test(text)) return FOUR;
  if (/\b(tds|tid)\b|thrice|three times|3 times|तीन बार/.test(text)) return THRICE;
  if (/\b(bd|bid)\b|twice|two times|2 times|दो बार/.test(text)) return TWICE;
  if (/\b(hs)\b|at bedtime|before bed|at night|every night|nightly|once at night|रात को/.test(text)) {
    return ONCE_NIGHT;
  }
  if (/\b(od|qd)\b|once daily|once a day|once in a day|one time|1 time|daily|every day|एक बार|रोज़|रोज/.test(text)) {
    // "once daily in the morning/night" -> use the slot word if present.
    const slot = parseSlotWords(text);
    if (slot && slot.times.length === 1) {
      return { label: slot.times[0] === SLOT_TIMES.night ? ONCE_NIGHT.label : ONCE.label, times: slot.times, asNeeded: false };
    }
    return ONCE;
  }

  return parseSlotWords(text);
}
