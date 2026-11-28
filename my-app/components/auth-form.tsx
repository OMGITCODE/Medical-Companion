"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useKeepValuesSubmit } from "@/hooks/use-keep-values-submit";
import type { FormState } from "@/lib/validation/form";

type Mode = "login" | "signup";

const COPY: Record<Mode, { title: string; description: string; submit: string; pending: string }> = {
  login: {
    title: "Welcome back",
    description: "Sign in to manage medicines for your family.",
    submit: "Sign in",
    pending: "Signing in…",
  },
  signup: {
    title: "Create your caregiver account",
    description: "You can add profiles for each person you care for.",
    submit: "Create account",
    pending: "Creating account…",
  },
};

export function AuthForm({
  mode,
  action,
}: {
  mode: Mode;
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const onSubmit = useKeepValuesSubmit(formAction);
  const copy = COPY[mode];
  const fe = state.fieldErrors ?? {};

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-2xl">{copy.title}</CardTitle>
        <CardDescription className="text-base">{copy.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
          {state.error ? (
            <Alert variant="destructive">
              <AlertDescription>{state.error}</AlertDescription>
            </Alert>
          ) : null}
          {mode === "signup" ? (
            <FormField id="name" label="Your name" error={fe.name}>
              <Input id="name" name="name" autoComplete="name" className="h-12 text-base" required />
            </FormField>
          ) : null}
          <FormField id="email" label="Email" error={fe.email}>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              className="h-12 text-base"
              required
            />
          </FormField>
          {mode === "signup" ? (
            <FormField
              id="phone"
              label="Mobile number"
              hint="10-digit number, or with country code like +1 415 555 0100."
              error={fe.phone}
            >
              <Input
                id="phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="98765 43210"
                className="h-12 text-base"
                required
              />
            </FormField>
          ) : null}
          {mode === "signup" && (
            <details>
              <summary>Already registered by telephone?</summary>
              <FormField id="telephonePin" label="Telephone PIN" error={fe.telephonePin}>
                <Input id="telephonePin" name="telephonePin" type="password" inputMode="numeric" maxLength={6} autoComplete="off" />
              </FormField>
            </details>
          )}
          <FormField
            id="password"
            label="Password"
            hint={mode === "signup" ? "At least 8 characters." : undefined}
            error={fe.password}
          >
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              className="h-12 text-base"
              required
            />
          </FormField>
          <Button type="submit" size="xl" disabled={pending}>
            {pending ? copy.pending : copy.submit}
          </Button>
          <p className="text-center text-base text-muted-foreground">
            {mode === "login" ? (
              <>
                New here?{" "}
                <Link href="/signup" className="font-medium text-foreground underline">
                  Create an account
                </Link>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <Link href="/login" className="font-medium text-foreground underline">
                  Sign in
                </Link>
              </>
            )}
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
