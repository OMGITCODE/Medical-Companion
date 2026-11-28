import { z } from "zod";
import { isValidTimeZone } from "@/lib/schedule/time";

export const COMMON_TIME_ZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
] as const;

export const SUPPORTED_LANGUAGES = ["en", "hi"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
export const LANGUAGE_LABELS: Record<Language, string> = {
  en: "English",
  hi: "हिन्दी (Hindi)",
};

const tag = z.string().trim().toLowerCase().min(1).max(60);
const tagList = z
  .array(tag)
  .max(30)
  .transform((items) => Array.from(new Set(items)));

/**
 * No zod defaults on purpose: Prisma applies column defaults on create, and
 * PATCH must never silently reset a field the client didn't send.
 */
const profileFields = {
  name: z.string().trim().min(1, "Name is required").max(80),
  age: z.number().int().min(0).max(130).nullable(),
  gender: z.string().trim().max(30).nullable(),
  conditions: tagList,
  allergies: tagList,
  language: z.enum(SUPPORTED_LANGUAGES),
  timezone: z.string().trim().refine(isValidTimeZone, "Unknown time zone"),
  voiceId: z.string().trim().max(100).nullable(),
  // ElevenLabs accepts 0.7–1.2.
  voiceSpeed: z.number().min(0.7).max(1.2),
  readRepliesAloud: z.boolean(),
  elderMode: z.boolean(),
};

export const profileCreateSchema = z
  .object(profileFields)
  .partial()
  .required({ name: true })
  .strict();

export const profileUpdateSchema = z.object(profileFields).partial().strict();

export type ProfileCreateInput = z.infer<typeof profileCreateSchema>;
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
