"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useKeepValuesSubmit } from "@/hooks/use-keep-values-submit";
import type { FormState } from "@/lib/validation/form";
import {
  COMMON_TIME_ZONES,
  LANGUAGE_LABELS,
  SUPPORTED_LANGUAGES,
  type Language,
} from "@/lib/validation/profile";

const COMMON_CONDITIONS = [
  "diabetes",
  "hypertension",
  "heart disease",
  "kidney disease",
  "asthma",
  "thyroid",
  "high cholesterol",
];

export type ProfileFormDefaults = {
  name: string;
  age: number | null;
  gender: string | null;
  conditions: string[];
  allergies: string[];
  language: string;
  timezone: string;
  voiceId: string | null;
  voiceSpeed: number;
  readRepliesAloud: boolean;
  elderMode: boolean;
};

export const EMPTY_PROFILE: ProfileFormDefaults = {
  name: "",
  age: null,
  gender: null,
  conditions: [],
  allergies: [],
  language: "en",
  timezone: "Asia/Kolkata",
  voiceId: null,
  voiceSpeed: 0.9,
  readRepliesAloud: true,
  elderMode: true,
};

function splitList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function ProfileForm({
  action,
  defaults,
  submitLabel,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  defaults: ProfileFormDefaults;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const onSubmit = useKeepValuesSubmit(formAction);
  const [conditions, setConditions] = useState(defaults.conditions.join(", "));
  const [speed, setSpeed] = useState(defaults.voiceSpeed);
  const fe = state.fieldErrors ?? {};

  useEffect(() => {
    if (state.ok) toast.success("Saved");
  }, [state]);

  const selected = new Set(splitList(conditions));
  function toggleCondition(c: string) {
    const next = new Set(selected);
    if (next.has(c)) next.delete(c);
    else next.add(c);
    setConditions(Array.from(next).join(", "));
  }

  const language: Language = (SUPPORTED_LANGUAGES as readonly string[]).includes(defaults.language)
    ? (defaults.language as Language)
    : "en";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-8" noValidate>
      {state.error ? (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      ) : null}

      <section className="grid gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <FormField id="name" label="Name" hint="For example: Mom, Dad, Nani" error={fe.name}>
            <Input
              id="name"
              name="name"
              defaultValue={defaults.name}
              className="h-12 text-base"
              required
            />
          </FormField>
        </div>
        <FormField id="age" label="Age" error={fe.age}>
          <Input
            id="age"
            name="age"
            type="number"
            inputMode="numeric"
            min={0}
            max={130}
            defaultValue={defaults.age ?? ""}
            className="h-12 text-base"
          />
        </FormField>
        <FormField id="gender" label="Gender" error={fe.gender}>
          <Select name="gender" defaultValue={defaults.gender ?? undefined}>
            <SelectTrigger id="gender" className="h-12 w-full text-base">
              <SelectValue placeholder="Prefer not to say" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="female">Female</SelectItem>
              <SelectItem value="male">Male</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      </section>

      <section className="flex flex-col gap-5">
        <FormField
          id="conditions"
          label="Health conditions"
          hint="Tap to add, or type them separated by commas."
          error={fe.conditions}
        >
          <div className="flex flex-wrap gap-2">
            {COMMON_CONDITIONS.map((c) => (
              <Button
                key={c}
                type="button"
                size="lg"
                variant={selected.has(c) ? "default" : "outline"}
                aria-pressed={selected.has(c)}
                onClick={() => toggleCondition(c)}
                className="h-11 text-base capitalize"
              >
                {c}
              </Button>
            ))}
          </div>
          <Input
            id="conditions"
            name="conditions"
            value={conditions}
            onChange={(e) => setConditions(e.target.value)}
            className="h-12 text-base"
          />
        </FormField>
        <FormField
          id="allergies"
          label="Allergies"
          hint="Medicines or foods, separated by commas. For example: penicillin, sulfa"
          error={fe.allergies}
        >
          <Input
            id="allergies"
            name="allergies"
            defaultValue={defaults.allergies.join(", ")}
            className="h-12 text-base"
          />
        </FormField>
      </section>

      <section className="grid gap-5 sm:grid-cols-2">
        <FormField id="language" label="Language" error={fe.language}>
          <Select name="language" defaultValue={language}>
            <SelectTrigger id="language" className="h-12 w-full text-base">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUPPORTED_LANGUAGES.map((l) => (
                <SelectItem key={l} value={l}>
                  {LANGUAGE_LABELS[l]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField
          id="timezone"
          label="Time zone"
          hint="Reminder times follow this person's local clock."
          error={fe.timezone}
        >
          <Select name="timezone" defaultValue={defaults.timezone}>
            <SelectTrigger id="timezone" className="h-12 w-full text-base">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from(new Set<string>([defaults.timezone, ...COMMON_TIME_ZONES])).map((tz) => (
                <SelectItem key={tz} value={tz}>
                  {tz.replace(/_/g, " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField
          id="voiceId"
          label="Voice ID (ElevenLabs)"
          hint="Leave blank to use the default voice."
          error={fe.voiceId}
        >
          <Input
            id="voiceId"
            name="voiceId"
            defaultValue={defaults.voiceId ?? ""}
            className="h-12 text-base"
          />
        </FormField>
        <div className="sm:col-span-2">
          <FormField id="voiceSpeed" label={`Voice speed: ${speed.toFixed(2)}×`} error={fe.voiceSpeed}>
            <input
              id="voiceSpeed"
              name="voiceSpeed"
              type="range"
              min={0.7}
              max={1.2}
              step={0.05}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="h-12 w-full accent-primary"
            />
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Slower</span>
              <span>Faster</span>
            </div>
          </FormField>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <ToggleRow
          id="readRepliesAloud"
          label="Read replies aloud"
          description="The assistant speaks its answers."
          defaultChecked={defaults.readRepliesAloud}
        />
        <ToggleRow
          id="elderMode"
          label="Elder mode"
          description="Bigger text, high contrast and large buttons."
          defaultChecked={defaults.elderMode}
        />
      </section>

      <Button type="submit" size="xl" disabled={pending} className="self-start">
        {pending ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}

function ToggleRow({
  id,
  label,
  description,
  defaultChecked,
}: {
  id: string;
  label: string;
  description: string;
  defaultChecked: boolean;
}) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 rounded-lg border p-4">
      <div className="flex flex-col gap-1">
        <Label htmlFor={id} className="text-base">
          {label}
        </Label>
        <span className="text-sm text-muted-foreground">{description}</span>
      </div>
      <Switch id={id} name={id} defaultChecked={defaultChecked} />
    </div>
  );
}
