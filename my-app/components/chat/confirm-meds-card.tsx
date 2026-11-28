"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ConfirmedMed, ExtractedMed, IntakeField } from "@/lib/agent/schemas";
import { cn } from "@/lib/utils";

const FOOD_OPTIONS: { value: ConfirmedMed["foodRelation"]; label: string }[] = [
  { value: "BEFORE_FOOD", label: "Before food" },
  { value: "AFTER_FOOD", label: "After food" },
  { value: "WITH_FOOD", label: "With food" },
  { value: "ANY", label: "Any time" },
];

type Row = {
  name: string;
  indication: string;
  strength: string;
  frequency: string;
  foodRelation: ConfirmedMed["foodRelation"] | "";
  durationDays: string;
  ongoing: boolean;
  pills: string;
  src: ExtractedMed;
};

function toRow(m: ExtractedMed): Row {
  return {
    name: m.name,
    indication: "",
    strength: m.strength ?? "",
    frequency: m.timesOfDay?.length ? m.timesOfDay.join(", ") : (m.frequency ?? ""),
    foodRelation: m.foodRelation ?? "",
    durationDays: m.durationDays ? String(m.durationDays) : "",
    ongoing: m.ongoing === true,
    pills: m.quantity !== null ? String(m.quantity) : "",
    src: m,
  };
}

function rowProblems(r: Row): Partial<Record<keyof Row, string>> {
  const p: Partial<Record<keyof Row, string>> = {};
  if (!r.name.trim()) p.name = "Required";
  if (!r.strength.trim()) p.strength = "Required";
  if (!r.frequency.trim()) p.frequency = "Required";
  if (!r.foodRelation) p.foodRelation = "Required";
  if (!r.ongoing && !(Number(r.durationDays) >= 1)) p.durationDays = "Days or ongoing";
  if (r.pills && !(Number.isInteger(Number(r.pills)) && Number(r.pills) >= 0)) p.pills = "Whole number";
  return p;
}

function toConfirmed(r: Row): ConfirmedMed {
  const explicitTimes = /^\s*\d{1,2}:\d{2}(\s*,\s*\d{1,2}:\d{2})*\s*$/.test(r.frequency)
    ? r.frequency.split(",").map((t) => t.trim().padStart(5, "0"))
    : null;
  return {
    name: r.name.trim(),
    genericName: r.src.genericName,
    indication: r.indication.trim() || undefined,
    strength: r.strength.trim(),
    form: r.src.form ?? "TABLET",
    frequency: explicitTimes ? `at ${explicitTimes.join(", ")}` : r.frequency.trim(),
    timesOfDay: explicitTimes,
    foodRelation: (r.foodRelation || "ANY") as ConfirmedMed["foodRelation"],
    durationDays: r.ongoing ? null : Number(r.durationDays),
    ongoing: r.ongoing,
    pillsRemaining: r.pills ? Number(r.pills) : null,
    notes: r.src.notes,
  };
}

const FIELD_FOR: Record<IntakeField, keyof Row> = {
  strength: "strength",
  frequency: "frequency",
  foodRelation: "foodRelation",
  duration: "durationDays",
};

/**
 * Human-in-the-loop card: the caregiver checks / edits what was read from the prescription.
 * Only these buttons continue the conversation (never chat or voice).
 */
export function ConfirmMedsCard({
  meds,
  missing,
  busy,
  onApprove,
  onCancel,
}: {
  meds: ExtractedMed[];
  missing: IntakeField[][];
  busy: boolean;
  onApprove: (meds: ConfirmedMed[]) => void;
  onCancel: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() => meds.map(toRow));
  const [tried, setTried] = useState(false);
  const problems = rows.map(rowProblems);
  const valid = problems.every((p) => Object.keys(p).length === 0);

  const set = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const flagged = (i: number, field: keyof Row) =>
    (tried && problems[i][field]) || missing[i]?.some((f) => FIELD_FOR[f] === field && !rows[i][field]);

  const cell = "h-11 text-base";
  return (
    <Card className="border-2 border-primary/40">
      <CardHeader>
        <CardTitle className="text-xl">Please check these medicines</CardTitle>
        <CardDescription className="text-base">
          Edit anything that is wrong, then tap Approve. Nothing is saved until you approve.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {rows.map((r, i) => (
          <div key={i} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-3">
            <Labeled label="Medicine" error={tried ? problems[i].name : undefined}>
              <Input className={cell} value={r.name} onChange={(e) => set(i, { name: e.target.value })} />
            </Labeled>
            <Labeled label="Prescribed for (if known)">
              <Input className={cell} value={r.indication} maxLength={120}
                onChange={(e) => set(i, { indication: e.target.value })} />
            </Labeled>
            <Labeled label="Dose" error={tried ? problems[i].strength : undefined}>
              <Input
                className={cn(cell, flagged(i, "strength") && "border-destructive bg-destructive/5")}
                placeholder="e.g. 500 mg"
                value={r.strength}
                onChange={(e) => set(i, { strength: e.target.value })}
              />
            </Labeled>
            <Labeled label="How often" error={tried ? problems[i].frequency : undefined}>
              <Input
                className={cn(cell, flagged(i, "frequency") && "border-destructive bg-destructive/5")}
                placeholder="1-0-1, twice daily, or 08:00, 20:00"
                value={r.frequency}
                onChange={(e) => set(i, { frequency: e.target.value })}
              />
            </Labeled>
            <Labeled label="Food" error={tried ? problems[i].foodRelation : undefined}>
              <select
                className={cn(
                  "h-11 w-full rounded-md border bg-background px-3 text-base",
                  flagged(i, "foodRelation") && "border-destructive bg-destructive/5",
                )}
                value={r.foodRelation}
                onChange={(e) => set(i, { foodRelation: e.target.value as Row["foodRelation"] })}
              >
                <option value="">Choose…</option>
                {FOOD_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Labeled>
            <Labeled label="For how many days" error={tried ? problems[i].durationDays : undefined}>
              <div className="flex items-center gap-3">
                <Input
                  className={cn(cell, "w-24", flagged(i, "durationDays") && !r.ongoing && "border-destructive bg-destructive/5")}
                  inputMode="numeric"
                  disabled={r.ongoing}
                  value={r.ongoing ? "" : r.durationDays}
                  onChange={(e) => set(i, { durationDays: e.target.value.replace(/\D/g, "") })}
                />
                <label className="flex min-h-11 items-center gap-2 text-base">
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={r.ongoing}
                    onChange={(e) => set(i, { ongoing: e.target.checked })}
                  />
                  Ongoing
                </label>
              </div>
            </Labeled>
            <Labeled label="Pills on hand (optional)" error={tried ? problems[i].pills : undefined}>
              <Input
                className={cell}
                inputMode="numeric"
                value={r.pills}
                onChange={(e) => set(i, { pills: e.target.value.replace(/\D/g, "") })}
              />
            </Labeled>
          </div>
        ))}
        <div className="flex flex-wrap gap-3">
          <Button
            size="xl"
            disabled={busy}
            onClick={() => {
              setTried(true);
              if (valid) onApprove(rows.map(toConfirmed));
            }}
          >
            <Check aria-hidden />
            Approve
          </Button>
          <Button size="xl" variant="outline" disabled={busy} onClick={onCancel}>
            <X aria-hidden />
            Cancel
          </Button>
        </div>
        {tried && !valid ? (
          <p role="alert" className="text-base font-medium text-destructive">
            Please fill in the highlighted fields.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Labeled({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      {children}
      {error ? <span className="text-sm text-destructive">{error}</span> : null}
    </label>
  );
}
