import type { FoodRelationT, PrecautionDraft, ScheduleEntry } from "@/lib/agent/schemas";
import type { InputMode } from "@/lib/agent/state";

const FOOD_EN: Record<FoodRelationT, string> = {
  BEFORE_FOOD: "before food",
  AFTER_FOOD: "after food",
  WITH_FOOD: "with food",
  ANY: "any time",
};
const FOOD_HI: Record<FoodRelationT, string> = {
  BEFORE_FOOD: "खाने से पहले",
  AFTER_FOOD: "खाने के बाद",
  WITH_FOOD: "खाने के साथ",
  ANY: "कभी भी",
};

/** Deterministic confirmation after saving (no LLM, so it can't misstate the schedule). */
export function scheduleSummary(
  profileName: string,
  schedule: ScheduleEntry[],
  precautions: PrecautionDraft[],
  language: string,
  inputMode: InputMode,
): string {
  const hi = language === "hi";
  const food = hi ? FOOD_HI : FOOD_EN;
  const slots = schedule
    .filter((s) => !s.asNeeded)
    .flatMap((s) => s.timesOfDay.map((t) => ({ t, s })))
    .sort((a, b) => a.t.localeCompare(b.t));
  const asNeeded = schedule.filter((s) => s.asNeeded);

  if (inputMode === "voice") {
    const first = slots[0];
    const base = hi
      ? `मैंने ${profileName} की ${schedule.length} दवाइयाँ सेव कर दी हैं।`
      : `I've saved ${schedule.length} ${schedule.length === 1 ? "medicine" : "medicines"} for ${profileName}.`;
    if (!first) return base;
    return hi
      ? `${base} पहली खुराक ${first.t} बजे ${first.s.name} है, ${food[first.s.foodRelation]}।`
      : `${base} The first dose is ${first.s.name} at ${first.t}, ${food[first.s.foodRelation]}.`;
  }

  const lines: string[] = [
    hi
      ? `${profileName} के लिए ${schedule.length} दवाइयाँ सेव हो गईं।`
      : `Saved ${schedule.length} ${schedule.length === 1 ? "medicine" : "medicines"} for ${profileName}.`,
  ];
  if (slots.length > 0) {
    lines.push("", hi ? "रोज़ का समय:" : "Daily schedule:");
    for (const { t, s } of slots) lines.push(`- ${t} — ${s.name} ${s.strength} (${food[s.foodRelation]})`);
  }
  if (asNeeded.length > 0) {
    lines.push("", hi ? "ज़रूरत पड़ने पर:" : "Only when needed:");
    for (const s of asNeeded) lines.push(`- ${s.name} ${s.strength}`);
  }
  const important = precautions.filter((p) => p.severity !== "INFO");
  const shown = (important.length > 0 ? important : precautions).slice(0, 4);
  if (shown.length > 0) {
    lines.push("", hi ? "सावधानियाँ:" : "Precautions:");
    for (const p of shown) lines.push(`- ${p.text}`);
  }
  return lines.join("\n");
}

export function fallbackPrecautions(schedule: ScheduleEntry[], language: string): PrecautionDraft[] {
  const hi = language === "hi";
  const food = hi ? FOOD_HI : FOOD_EN;
  return schedule
    .filter((s) => s.foodRelation !== "ANY")
    .map((s) => ({
      medicineName: s.name,
      text: hi ? `${s.name} ${food[s.foodRelation]} लें।` : `Take ${s.name} ${food[s.foodRelation]}.`,
      severity: "INFO" as const,
    }));
}

export const FRIENDLY = {
  llmDown: {
    en: "Sorry, I'm having trouble thinking right now. Please try again in a moment.",
    hi: "माफ़ कीजिए, अभी मुझे दिक्कत हो रही है। कृपया थोड़ी देर बाद फिर कोशिश करें।",
  },
  noMeds: {
    en: "I couldn't find any medicines in that. Please type the medicine names and doses, or upload a clearer photo of the prescription.",
    hi: "मुझे इसमें कोई दवा नहीं मिली। कृपया दवा का नाम और डोज़ लिखें, या पर्चे की साफ़ फोटो भेजें।",
  },
  cancelled: {
    en: "Okay, I haven't saved anything.",
    hi: "ठीक है, मैंने कुछ भी सेव नहीं किया।",
  },
  saveFailed: {
    en: "Sorry, I couldn't save the medicines. Nothing was changed. Please try again.",
    hi: "माफ़ कीजिए, दवाइयाँ सेव नहीं हो पाईं। कुछ नहीं बदला। कृपया फिर कोशिश करें।",
  },
  profileMissing: {
    en: "I couldn't find this profile.",
    hi: "यह प्रोफ़ाइल नहीं मिली।",
  },
} as const;

export function friendly(key: keyof typeof FRIENDLY, language: string): string {
  return language === "hi" ? FRIENDLY[key].hi : FRIENDLY[key].en;
}
