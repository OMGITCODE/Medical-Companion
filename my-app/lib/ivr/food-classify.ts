import "server-only";
import { ChatOpenAI } from "@langchain/openai";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";
import { TRAITS, type Food } from "@/lib/ivr/food";

const schema = z.object({
  foods: z.array(z.object({
    name: z.string().describe("The food or drink as the person said it, in English, lower case."),
    traits: z.array(z.enum(TRAITS)).describe("Nutritional traits of the typical Indian preparation."),
  })).max(3),
});

const PROMPT = `You label foods and drinks with nutritional traits. You never give health advice.
List each specific food or drink the person mentions (max 3) with the traits that clearly apply to its typical Indian preparation.
Traits: added_sugar, sugary_drink, deep_fried, saturated_fat, full_fat_dairy, high_salt, refined_carbs, processed_meat,
whole_fruit, high_sugar_fruit, vegetable, whole_grain, legume, nuts, lean_protein, fish, high_potassium, alcohol, caffeine.
Medicines, supplements and non-foods are not foods: return an empty list for them. If no specific food is named, return an empty list.`;

/**
 * Describes foods the built-in list does not know. Only traits come back; the fixed rules in lib/ivr/food decide
 * the advice. Returns [] when OpenAI is not configured or does not answer in time, so callers fall back to general guidance.
 */
export async function classifyFoods(question: string): Promise<Food[]> {
  if (!process.env.OPENAI_API_KEY) return [];
  try {
    const model = new ChatOpenAI({ model: process.env.OPENAI_TEXT_MODEL ?? "gpt-4o-mini", temperature: 0, timeout: 8_000, maxRetries: 1 });
    const out = await model.withStructuredOutput(schema, { name: "food_traits" })
      .invoke([new SystemMessage(PROMPT), new HumanMessage(question.slice(0, 300))]);
    return out.foods.filter(f => f.name.trim() && f.traits.length).map(f => ({ name: f.name.trim().toLowerCase(), traits: f.traits }));
  } catch (err) {
    console.error("[voice-agent] food classification failed", err);
    return [];
  }
}
