import { ChatOpenAI } from "@langchain/openai";
import { HumanMessage, SystemMessage, type BaseMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import type { ZodType } from "zod";
import { AgentLLMError, type AgentLLM } from "@/lib/agent/deps";
import {
  EXTRACT_PROMPT,
  ROUTER_PROMPT,
  answerPrompt,
  fieldNormalizePrompt,
  precautionsPrompt,
  rewritePrompt,
  systemPrompt,
} from "@/lib/agent/prompts";
import {
  llmExtractionSchema,
  llmFieldAnswerSchema,
  llmIntentSchema,
  llmPrecautionsSchema,
} from "@/lib/agent/schemas";

const LLM_TIMEOUT_MS = 30_000;

function model(kind: "text" | "vision", temperature = 0): ChatOpenAI {
  const name =
    kind === "vision"
      ? (process.env.OPENAI_VISION_MODEL ?? "gpt-4o")
      : (process.env.OPENAI_TEXT_MODEL ?? "gpt-4o-mini");
  return new ChatOpenAI({
    model: name,
    temperature,
    maxRetries: 2, // network / 429 / 5xx retries inside the SDK
    timeout: LLM_TIMEOUT_MS,
  });
}

/** Structured output with retries on JSON / schema-parse failures as well. */
async function structured<T extends Record<string, unknown>>(
  kind: "text" | "vision",
  schema: ZodType<T>,
  name: string,
  messages: BaseMessage[],
  config?: RunnableConfig,
): Promise<T> {
  const runnable = model(kind)
    .withStructuredOutput<T>(schema, { name })
    .withRetry({ stopAfterAttempt: 3 });
  try {
    // Tagged so the stream layer can tell these JSON tokens apart from answer tokens.
    return await runnable.invoke(messages, { ...config, tags: [...(config?.tags ?? []), "structured"] });
  } catch (err) {
    throw new AgentLLMError(`LLM call "${name}" failed`, err);
  }
}

/** Only the last few turns matter for routing; keeps prompts small. */
function recent(messages: BaseMessage[], n = 6): BaseMessage[] {
  return messages.slice(-n);
}

export function createOpenAILLM(): AgentLLM {
  return {
    async classifyIntent({ messages, profile }, config) {
      const out = await structured(
        "text",
        llmIntentSchema,
        "classify_intent",
        [new SystemMessage(`${systemPrompt(profile.language)}\n\n${ROUTER_PROMPT}`), ...recent(messages)],
        config,
      );
      return { intent: out.intent, facts: out.facts.slice(0, 5) };
    },

    async extractPrescription({ text, imageDataUrl, profile }, config) {
      const content: ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[] = [
        { type: "text", text: text || "Here is the prescription." },
      ];
      if (imageDataUrl) content.push({ type: "image_url", image_url: { url: imageDataUrl } });
      return structured(
        imageDataUrl ? "vision" : "text",
        llmExtractionSchema,
        "extract_prescription",
        [new SystemMessage(`${systemPrompt(profile.language)}\n\n${EXTRACT_PROMPT}`), new HumanMessage({ content })],
        config,
      );
    },

    async normalizeFieldAnswer({ field, question, answer, medicineName }, config) {
      return structured(
        "text",
        llmFieldAnswerSchema,
        "normalize_answer",
        [new SystemMessage(fieldNormalizePrompt(field, question, medicineName)), new HumanMessage(answer)],
        config,
      );
    },

    async writePrecautions({ profile, schedule }, config) {
      const out = await structured(
        "text",
        llmPrecautionsSchema,
        "write_precautions",
        [new SystemMessage(systemPrompt(profile.language)), new HumanMessage(precautionsPrompt(profile, schedule))],
        config,
      );
      return out.precautions.slice(0, 8);
    },

    async answer({ messages, profile, inputMode, safetyFlags, drugNotes, savedMemory, foodNotes }, config) {
      try {
        const res = await model("text", 0.2).invoke(
          [
            new SystemMessage(
              `${systemPrompt(profile.language)}\n\n${answerPrompt(profile, inputMode, safetyFlags, drugNotes, savedMemory, foodNotes)}`,
            ),
            ...recent(messages, 10),
          ],
          config,
        );
        return typeof res.content === "string" ? res.content : res.text;
      } catch (err) {
        throw new AgentLLMError("LLM answer failed", err);
      }
    },

    async rewriteAnswer({ answer, problems, profile, inputMode }, config) {
      try {
        const res = await model("text", 0).invoke(
          [
            new SystemMessage(`${systemPrompt(profile.language)}\n\n${rewritePrompt(problems, inputMode)}`),
            new HumanMessage(answer),
          ],
          // Tagged so these tokens are never streamed to the user.
          { ...config, tags: [...(config?.tags ?? []), "structured"] },
        );
        return typeof res.content === "string" ? res.content : res.text;
      } catch (err) {
        throw new AgentLLMError("LLM rewrite failed", err);
      }
    },
  };
}
