import type { ZodError } from "zod";

/** Shared return type for form Server Actions (used with useActionState). */
export type FormState = {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
};

export function zodFieldErrors(err: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

export function formString(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export function formNullableString(fd: FormData, key: string): string | null {
  const v = formString(fd, key);
  return v === "" ? null : v;
}

/** Comma / newline separated list -> array of non-empty strings. */
export function formList(fd: FormData, key: string): string[] {
  return formString(fd, key)
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Checkbox / Radix Switch posts "on" when checked and nothing when off. */
export function formBool(fd: FormData, key: string): boolean {
  return fd.get(key) === "on";
}
