import { HumanMessage, type BaseMessage } from "@langchain/core/messages";

export type HumanInput = { id: string | undefined; text: string; imageDataUrl: string | null };

/** Text + first attached image of the latest human message. */
export function lastHumanInput(messages: BaseMessage[]): HumanInput | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!HumanMessage.isInstance(m)) continue;
    if (typeof m.content === "string") return { id: m.id, text: m.content, imageDataUrl: null };
    let text = "";
    let imageDataUrl: string | null = null;
    for (const part of m.content) {
      if (part.type === "text" && typeof part.text === "string") text += part.text;
      if (part.type === "image_url" && !imageDataUrl) {
        const iu = part.image_url as string | { url: string };
        imageDataUrl = typeof iu === "string" ? iu : iu.url;
      }
    }
    return { id: m.id, text, imageDataUrl };
  }
  return null;
}

/** Build the human message for a chat turn (text and optional prescription photo). */
export function humanMessage(text: string, imageDataUrl?: string | null): HumanMessage {
  if (!imageDataUrl) return new HumanMessage(text);
  return new HumanMessage({
    content: [
      { type: "text", text: text || "Please add the medicines from this prescription." },
      { type: "image_url", image_url: { url: imageDataUrl } },
    ],
  });
}

/**
 * Text of up to `n` messages before the latest human message, newest first
 * (normally the assistant's last reply/question, then the user's previous message).
 */
export function precedingTexts(messages: BaseMessage[], n = 3): string[] {
  let i = messages.length - 1;
  while (i >= 0 && !HumanMessage.isInstance(messages[i])) i--;
  const out: string[] = [];
  for (let j = i - 1; j >= 0 && out.length < n; j--) {
    const t = messageText(messages[j]).trim();
    if (t) out.push(t);
  }
  return out;
}

/** Plain text of any message (for thread history). */
export function messageText(m: BaseMessage): string {
  if (typeof m.content === "string") return m.content;
  return m.content
    .map((p) => (p.type === "text" && typeof p.text === "string" ? p.text : ""))
    .join("");
}

export function hasImage(m: BaseMessage): boolean {
  return typeof m.content !== "string" && m.content.some((p) => p.type === "image_url");
}
