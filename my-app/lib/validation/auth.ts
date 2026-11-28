import { z } from "zod";
import { normalizePhone } from "@/lib/validation/phone";

export const loginSchema = z.object({
  email: z.email("Enter a valid email").trim().toLowerCase(),
  password: z.string().min(1, "Password is required").max(200),
});

export const phoneSchema = z
  .string("Mobile number is required")
  .trim()
  .min(1, "Mobile number is required")
  .max(25)
  .transform((value, ctx) => {
    const e164 = normalizePhone(value);
    if (!e164) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a valid mobile number, e.g. 98765 43210 or +1 415 555 0100",
      });
      return z.NEVER;
    }
    return e164;
  });

export const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email: z.email("Enter a valid email").trim().toLowerCase(),
  phone: phoneSchema,
  telephonePin: z.string().regex(/^\d{6}$/, "Enter a six digit telephone PIN").optional(),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type SignupInput = z.infer<typeof signupSchema>;
