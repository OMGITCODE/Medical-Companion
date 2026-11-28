"use server";

import { AuthError } from "next-auth";
import { signIn, signOut } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { createUser } from "@/lib/services/users";
import { loginSchema, signupSchema } from "@/lib/validation/auth";
import { formString, zodFieldErrors, type FormState } from "@/lib/validation/form";

async function signInOrError(email: string, password: string): Promise<FormState> {
  try {
    // Throws a NEXT_REDIRECT on success, which must propagate.
    await signIn("credentials", { email, password, redirectTo: "/dashboard" });
    return {};
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: "That email and password don't match. Please try again." };
    }
    throw err;
  }
}

export async function loginAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse({
    email: formString(fd, "email"),
    password: formString(fd, "password"),
  });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error) };
  return signInOrError(parsed.data.email, parsed.data.password);
}

export async function signupAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = signupSchema.safeParse({
    name: formString(fd, "name"),
    email: formString(fd, "email"),
    phone: formString(fd, "phone"),
    telephonePin: formString(fd, "telephonePin") || undefined,
    password: formString(fd, "password"),
  });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error) };
  try {
    await createUser(parsed.data);
  } catch (err) {
    if (err instanceof ApiError && err.code === "EMAIL_TAKEN") return { fieldErrors: { email: err.message } };
    if (err instanceof ApiError && err.code === "PHONE_TAKEN") return { fieldErrors: { phone: err.message } };
    throw err;
  }
  return signInOrError(parsed.data.email, parsed.data.password);
}

export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
