import "server-only";
import { ChatOpenAI } from "@langchain/openai";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { findViolations } from "@/lib/safety/guardrail";

type Medicine = { name: string; strength: string; frequency: string; timesOfDay: string[]; foodRelation: string; indication: string | null };
type Record = { name?: string; conditions: string[]; allergies: string[]; medications: Medicine[] };

const FOOD: { [k: string]: string } = { BEFORE_FOOD: "before food", AFTER_FOOD: "after food", WITH_FOOD: "with food" };
const realAllergies = (a: string[]) => a.filter((x) => !/^(none|no|nil|na|nothing)$/i.test(x.trim()));

/** The caller's record as plain text for the model. Nothing else is shared with it. */
export function recordText(r: Record): string {
  const meds = r.medications.length
    ? r.medications.map((m) => `- ${m.name}, ${m.strength}, ${m.frequency}` +
        (m.timesOfDay.length ? `, at ${m.timesOfDay.join(" and ")}` : "") +
        (FOOD[m.foodRelation] ? `, ${FOOD[m.foodRelation]}` : "") +
        (m.indication ? `, for ${m.indication}` : "")).join("\n")
    : "- none";
  const allergies = realAllergies(r.allergies);
  return [
    `Name: ${r.name ?? "the caller"}`,
    `Conditions: ${r.conditions.join(", ") || "none recorded"}`,
    `Allergies: ${allergies.join(", ") || "none recorded"}`,
    `Current medicines (times are 24-hour, the person's local time):\n${meds}`,
  ].join("\n");
}

const PROMPT = `You are the Medicine Companion phone assistant, speaking to a verified patient or caregiver.
Answer the caller's question in at most 3 short, spoken-style sentences. Plain words, no lists, no symbols, no formatting.
Use ONLY the record and the food check below. Say times in a natural spoken way (08:00 -> 8 AM, 21:00 -> 9 PM).
- Medicine questions: answer from the medicine list (names, doses, times, food timing). If a medicine is not in the record, say so.
- Food questions: if a food check is given, give its verdict and reason in your own words. Never suggest anything the person is allergic to.
  If they ask what they can eat instead, suggest two or three common foods that fit their conditions and allergies.
- Never tell them to start, stop, skip, increase or decrease a medicine or dose. Never diagnose.
- For chest pain, trouble breathing or an overdose, tell them to contact emergency services now.
- If the record does not contain the answer, say so in one sentence.`;

/**
 * A good spoken answer from the caller's own record. Returns null when OpenAI is not configured, fails,
 * or the answer trips the safety filter, so the caller falls back to the fixed answer.
 */
export async function phoneAnswer(question: string, record: Record, foodCheck: string | null): Promise<string | null> {
  if (!process.env.OPENAI_API_KEY) return null;
  try {
    const model = new ChatOpenAI({ model: process.env.OPENAI_TEXT_MODEL ?? "gpt-4o-mini", temperature: 0.2, timeout: 10_000, maxRetries: 1 });
    const system = `${PROMPT}\n\nRecord:\n${recordText(record)}` + (foodCheck ? `\n\nFood check (fixed rules, correct and final):\n${foodCheck}` : "");
    const res = await model.invoke([new SystemMessage(system), new HumanMessage(question.slice(0, 500))]);
    const text = (typeof res.content === "string" ? res.content : res.text).trim();
    if (!text || findViolations(text, [], record.conditions).length > 0) return null;
    return text;
  } catch (err) {
    console.error("[voice-agent] phone answer failed", err);
    return null;
  }
}
