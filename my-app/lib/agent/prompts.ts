import type { InputMode, ProfileContext, SavedMemory } from "@/lib/agent/state";
import type { IntakeField, SafetyFlag, ScheduleEntry } from "@/lib/agent/schemas";
import { FIELD_FORMAT_HINT } from "@/lib/agent/intake";
import { formatReading } from "@/lib/memory/readings";
import { hhmmInZone, ymdInZone } from "@/lib/schedule/time";

const LANGUAGE_NAMES: Record<string, string> = { en: "English", hi: "Hindi (Devanagari script)" };

export function languageName(code: string): string {
  return LANGUAGE_NAMES[code] ?? "English";
}

/** Shared system prompt for every LLM call. */
export function systemPrompt(language: string): string {
  return [
    "You are a medication reminder and information assistant for elderly people and their caregivers.",
    "You are NOT a doctor. Never diagnose, and never tell anyone to start, stop or change a dose.",
    "Be concise and kind. Use simple words and short sentences.",
    `Answer in ${languageName(language)}.`,
    "If you are unsure, say so and recommend asking a doctor or pharmacist.",
  ].join(" ");
}

export function profileSummary(p: ProfileContext): string {
  const meds =
    p.medications.length > 0
      ? p.medications
          .map((m) => `- ${m.name}${m.genericName ? ` (${m.genericName})` : ""} ${m.strength}, ${m.frequency}, ${m.foodRelation.toLowerCase().replace("_", " ")}`)
          .join("\n")
      : "- none";
  const when = (iso: string) => {
    const d = new Date(iso);
    return `${ymdInZone(d, p.timezone)} ${hhmmInZone(d, p.timezone)}`;
  };
  const readings =
    (p.recentReadings ?? []).length > 0
      ? p.recentReadings.map((r) => `- ${formatReading(r)} on ${when(r.measuredAt)}`).join("\n")
      : "- none recorded";
  const notes =
    (p.memoryNotes ?? []).length > 0
      ? p.memoryNotes.map((n) => `- ${n.text} (noted ${ymdInZone(new Date(n.createdAt), p.timezone)})`).join("\n")
      : "- none";
  return [
    `Person: ${p.name}${p.age ? `, ${p.age} years` : ""}${p.gender ? `, ${p.gender}` : ""}`,
    `Conditions: ${p.conditions.join(", ") || "none recorded"}`,
    `Allergies: ${p.allergies.join(", ") || "none recorded"}`,
    `Current medicines:\n${meds}`,
    `Today is ${ymdInZone(new Date(), p.timezone)}. Recent readings (newest first, from the family's records):\n${readings}`,
    `Remembered notes:\n${notes}`,
  ].join("\n");
}

export const ROUTER_PROMPT = [
  "Classify the user's latest message for a medication assistant, and pull out facts worth remembering.",
  "ADD_PRESCRIPTION: they are giving medicines to add (a prescription, a list of medicines with doses, 'add metformin 500'),",
  "or asking to schedule a medicine or to set a reminder / alarm for a named medicine ('schedule paracetamol daily at 11:33 am', 'remind me to take metformin at 9 pm').",
  "ASK_QUESTION: they ask about food, drinks, medicines, interactions, side effects, symptoms, readings or what is safe.",
  "SMALL_TALK: greetings, thanks, sharing news, or anything else.",
  "facts: only lasting, important things the user clearly states about the person in the LATEST message",
  "(e.g. 'She fell in the bathroom last week' -> 'Had a fall in the bathroom.', 'Doctor said to walk 30 minutes daily').",
  "Do not record readings (sugar, BP, pulse, weight, temperature): they are stored separately. Do not record questions or guesses.",
].join("\n");

export const EXTRACT_PROMPT = [
  "Extract every medicine from this prescription, or from the user's typed or spoken request.",
  "A message such as 'add paracetamol', 'schedule paracetamol every day at 11:33 a.m.' or 'remind me to take metformin at 9 pm'",
  "counts as a prescription: extract the medicine it names. Only return unreadable = true if no medicine is named at all.",
  "- timesOfDay: copy any clock times the user gives, in 24-hour HH:MM (11:33 a.m. -> 11:33, 9 pm -> 21:00, 1:45 am -> 01:45).",
  "Rules:",
  "- Copy only what is written. NEVER guess or fill in missing information: use null instead.",
  "- strength must include the unit as written (e.g. '500 mg'). If no strength is written, null.",
  "- frequency: copy the wording or pattern as written ('1-0-1', 'BD', 'twice daily', 'HS', 'SOS'). null if absent.",
  "- foodRelation: only if the prescription says before/after/with food (AC = before, PC = after). Otherwise null.",
  "- durationDays: only if a duration is written ('5 days', 'x 5/7' = 5, '1 month' = 30). Otherwise null.",
  "- Ignore doctor name, patient name, diagnosis text and pharmacy details.",
  "- If it is not a prescription or cannot be read, return no medicines and unreadable = true.",
].join("\n");

export function fieldNormalizePrompt(field: IntakeField, question: string, medicineName: string): string {
  return [
    `We asked the user about the medicine "${medicineName}": "${question}"`,
    `Rewrite their answer in English as ${FIELD_FORMAT_HINT[field]}.`,
    "Only use what the user actually said. If they did not answer the question, value = null.",
    "If they say they don't know, set userDoesNotKnow = true.",
  ].join("\n");
}

export function precautionsPrompt(profile: ProfileContext, schedule: ScheduleEntry[]): string {
  const sched = schedule
    .map((s) => `- ${s.name} ${s.strength}: ${s.asNeeded ? "as needed" : s.timesOfDay.join(", ")}, ${s.foodRelation.toLowerCase().replace("_", " ")}`)
    .join("\n");
  return [
    "Write 2 to 6 short, plain-language precautions for this person about their NEW medicines below.",
    "Each precaution is one sentence an elderly person understands.",
    "Use severity ASK_DOCTOR for anything that needs a doctor's or pharmacist's check (e.g. a possible clash with a condition, allergy or existing medicine),",
    "WARN for important cautions (alcohol, dizziness, specific foods), and INFO for general tips.",
    "Never tell them to start, stop or change a dose.",
    "",
    profileSummary(profile),
    "",
    `New medicines:\n${sched}`,
  ].join("\n");
}

export function answerPrompt(
  profile: ProfileContext,
  inputMode: InputMode,
  flags: SafetyFlag[],
  drugNotes: string[] = [],
  saved: SavedMemory = { readings: [], notes: [] },
  foodNotes: string | null = null,
): string {
  const style =
    inputMode === "voice"
      ? "This reply will be spoken aloud: at most 3 short spoken-style sentences. No lists, no symbols, no formatting, no URLs."
      : "Use short paragraphs and simple words. A short bullet list is fine if it helps.";
  const serious = flags.some((f) => f.severity !== "INFO");
  const flagText =
    flags.length > 0
      ? [
          "Deterministic safety checks found the following. They are correct and final:",
          ...flags.map((f) => `- [${f.severity}] ${f.message}`),
          "Explain WHY in simple words. Never contradict these, never make them sound less serious,",
          serious
            ? "and never say it is safe, fine or no problem. The WARN / ASK_DOCTOR items are shown to the user right after your answer, so you don't need to repeat them word for word."
            : "and you may mention the INFO items briefly.",
        ].join("\n")
      : "No safety rules were triggered. For everyday food and drink questions, give a clear, practical answer for this person's recorded conditions: say whether it is a good choice, fine in a small portion, or best avoided, with one short reason. Suggest a doctor or pharmacist only when it truly depends on their treatment, not as the whole answer.";
  const food = foodNotes
    ? `
Food check for this question (fixed rules from ${profile.name}'s recorded conditions). Give this verdict and reason in your own simple words; you may add one practical tip such as portion size:
${foodNotes}`
    : "";
  const notes = drugNotes.length > 0 ? `\nOfficial drug label excerpts (US FDA):\n${drugNotes.map((n) => `- ${n}`).join("\n")}` : "";
  const savedText =
    saved.readings.length + saved.notes.length > 0
      ? `\nJust saved to ${profile.name}'s records: ${[...saved.readings, ...saved.notes].join("; ")}. Mention this in one short phrase.${
          saved.readings.some((r) => /top number|ऊपर वाला/.test(r))
            ? " Only the top blood-pressure number was given: kindly ask for the lower number too (e.g. 150/90)."
            : ""
        }`
      : "";
  return [
    style,
    "Never tell them to start, stop, skip or change a medicine or dose, and never diagnose.",
    "Use the recent readings and remembered notes when they are relevant (e.g. 'What was her last sugar?'). Say when a reading was taken.",
    "Reminders: the Medicine Companion phone app rings an alarm at every scheduled medicine time. If they ask for an alarm or reminder,",
    "never say you cannot set one: tell them to add the medicine with its time, for example 'Add paracetamol 500 mg daily at 11:33 AM'.",
    "",
    profileSummary(profile),
    "",
    flagText,
    food,
    notes,
    savedText,
  ].join("\n");
}

export function rewritePrompt(problems: string[], inputMode: InputMode): string {
  return [
    "Rewrite the assistant answer below so that it follows the rules. Problems found:",
    ...problems.map((p) => `- ${p}`),
    "Keep everything else that is helpful, keep it short and kind, and keep the same language.",
    inputMode === "voice" ? "At most 3 short spoken sentences, no formatting." : "Short paragraphs, simple words.",
    "Return only the rewritten answer.",
  ].join("\n");
}
