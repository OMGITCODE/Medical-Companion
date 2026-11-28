import { z } from "zod";
import { confirmationDecisionSchema } from "@/lib/agent/schemas";

/** ~5 MB image after base64 (4/3 overhead). */
const MAX_IMAGE_DATA_URL_CHARS = 7_000_000;

export const chatRequestSchema = z
  .object({
    message: z.string().trim().max(4000).default(""),
    threadId: z.uuid().optional(),
    inputMode: z.enum(["text", "voice"]).default("text"),
    image: z
      .string()
      .max(MAX_IMAGE_DATA_URL_CHARS, "Image is too large (max 5 MB).")
      .regex(/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/, "Image must be a PNG, JPEG or WebP data URL.")
      .optional(),
    stream: z.boolean().default(true),
  })
  .refine((b) => b.message.length > 0 || b.image !== undefined, {
    message: "Send a message or an image.",
    path: ["message"],
  });

export const resumeRequestSchema = z.object({
  threadId: z.uuid(),
  decision: confirmationDecisionSchema,
  stream: z.boolean().default(true),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type ResumeRequest = z.infer<typeof resumeRequestSchema>;
