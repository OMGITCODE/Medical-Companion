import { describe, expect, it } from "vitest";
import {
  fillReminderDefaults,
  applyAnswer,
  missingFields,
  nextMissing,
  normalizeExtracted,
  parseDuration,
  parseFoodRelation,
  parseStrength,
  questionFor,
  saysDontKnow,
} from "@/lib/agent/intake";
import { confirmedMedSchema, type ExtractedMed } from "@/lib/agent/schemas";

function extracted(overrides: Partial<ExtractedMed> = {}): ExtractedMed {
  return {
    name: "Metformin",
    genericName: null,
    strength: null,
    form: "TABLET",
    frequency: null,
    timesOfDay: null,
    foodRelation: null,
    durationDays: null,
    ongoing: null,
    quantity: null,
    notes: null,
    skipped: [],
    ...overrides,
  };
}

describe("answer parsers", () => {
  it.each([
    ["500mg", "500 mg"],
    ["500 MG", "500 mg"],
    ["0.5 grams", "0.5 g"],
    ["10 units", "10 units"],
    ["5 ml", "5 ml"],
    ["250 micrograms", "250 mcg"],
    ["500/125 mg", "500/125 mg"],
  ])("parseStrength(%s) = %s", (input, out) => {
    expect(parseStrength(input)).toBe(out);
  });

  it("parseStrength rejects numbers without units", () => {
    expect(parseStrength("500")).toBeNull();
    expect(parseStrength("one tablet")).toBeNull();
  });

  it.each([
    ["after food", "AFTER_FOOD"],
    ["before breakfast", "BEFORE_FOOD"],
    ["on an empty stomach", "BEFORE_FOOD"],
    ["with meals", "WITH_FOOD"],
    ["any time", "ANY"],
    ["खाने के बाद", "AFTER_FOOD"],
    ["khane se pehle", "BEFORE_FOOD"],
  ])("parseFoodRelation(%s) = %s", (input, out) => {
    expect(parseFoodRelation(input)).toBe(out);
  });

  it.each([
    ["5 days", { durationDays: 5, ongoing: false }],
    ["2 weeks", { durationDays: 14, ongoing: false }],
    ["1 month", { durationDays: 30, ongoing: false }],
    ["x 5/7", { durationDays: 5, ongoing: false }],
    ["ongoing", { durationDays: null, ongoing: true }],
    ["continue long term", { durationDays: null, ongoing: true }],
    ["10 दिन", { durationDays: 10, ongoing: false }],
  ])("parseDuration(%s)", (input, out) => {
    expect(parseDuration(input)).toEqual(out);
  });

  it("detects 'don't know'", () => {
    expect(saysDontKnow("I don't know")).toBe(true);
    expect(saysDontKnow("पता नहीं")).toBe(true);
    expect(saysDontKnow("500 mg")).toBe(false);
  });
});

describe("missing-field logic", () => {
  it("lists every missing field in a fixed order", () => {
    expect(missingFields(extracted())).toEqual(["strength", "frequency", "foodRelation", "duration"]);
  });

  it("treats explicit times as a valid frequency", () => {
    expect(missingFields(extracted({ timesOfDay: ["09:00"] }))).not.toContain("frequency");
  });

  it("skips fields the user said they don't know", () => {
    const meds = [extracted({ strength: "500 mg", frequency: "BD", foodRelation: "ANY", skipped: ["duration"] })];
    expect(nextMissing(meds)).toBeNull();
  });

  it("walks medicines in order", () => {
    const complete = extracted({ strength: "5 mg", frequency: "OD", foodRelation: "ANY", ongoing: true });
    expect(nextMissing([complete, extracted({ name: "B" })])).toEqual({ index: 1, field: "strength" });
  });

  it("applies answers per field and rejects nonsense", () => {
    const m = extracted();
    expect(applyAnswer(m, "strength", "500mg")?.strength).toBe("500 mg");
    expect(applyAnswer(m, "frequency", "twice a day")?.frequency).toBe("twice a day");
    expect(applyAnswer(m, "foodRelation", "after meals")?.foodRelation).toBe("AFTER_FOOD");
    expect(applyAnswer(m, "duration", "7 days")).toMatchObject({ durationDays: 7, ongoing: false });
    expect(applyAnswer(m, "strength", "blue")).toBeNull();
  });

  it("asks one short question in the profile language", () => {
    expect(questionFor(extracted(), "strength", "en", false)).toBe("What is the dose of Metformin? For example, 500 mg.");
    expect(questionFor(extracted(), "foodRelation", "hi", false)).toContain("खाने");
    expect(questionFor(extracted(), "strength", "en", true)).toMatch(/^Sorry/);
  });
});

describe("normalizeExtracted", () => {
  it("never invents values and drops bad ones", () => {
    const m = normalizeExtracted({
      name: " Metformin ",
      genericName: "",
      strength: "500",
      form: "TABLET",
      frequency: "BD",
      timesOfDay: ["8am", "21:00"],
      foodRelation: null,
      durationDays: 2.5,
      ongoing: null,
      quantity: -3,
      notes: null,
    });
    expect(m).toMatchObject({
      name: "Metformin",
      genericName: null,
      strength: null, // no unit -> ask, don't guess "mg"
      timesOfDay: ["21:00"],
      foodRelation: null,
      durationDays: null,
      ongoing: null,
      quantity: null,
    });
  });

  it("drops medicines without a name", () => {
    expect(
      normalizeExtracted({
        name: "  ",
        genericName: null,
        strength: null,
        form: null,
        frequency: null,
        timesOfDay: null,
        foodRelation: null,
        durationDays: null,
        ongoing: null,
        quantity: null,
        notes: null,
      }),
    ).toBeNull();
  });
});

describe("confirmedMedSchema", () => {
  const ok = {
    name: "Metformin",
    genericName: null,
    strength: "500 mg",
    form: "TABLET",
    frequency: "BD",
    timesOfDay: null,
    foodRelation: "AFTER_FOOD",
    durationDays: null,
    ongoing: true,
    pillsRemaining: 30,
    notes: null,
  };

  it("accepts a complete medicine", () => {
    expect(confirmedMedSchema.safeParse(ok).success).toBe(true);
  });

  it("rejects an unschedulable frequency", () => {
    expect(confirmedMedSchema.safeParse({ ...ok, frequency: "sometimes" }).success).toBe(false);
  });

  it("requires a duration unless ongoing", () => {
    expect(confirmedMedSchema.safeParse({ ...ok, ongoing: false }).success).toBe(false);
    expect(confirmedMedSchema.safeParse({ ...ok, ongoing: false, durationDays: 5 }).success).toBe(true);
  });
});

describe("reminder requests (typed, with a clock time)", () => {
  it("fills food, duration and dose so nothing is asked", () => {
    const m = fillReminderDefaults(extracted({ name: "Paracetamol", strength: null, frequency: null, timesOfDay: ["11:33"], foodRelation: null, durationDays: null, ongoing: null }));
    expect(m.foodRelation).toBe("ANY");
    expect(m.ongoing).toBe(true);
    expect(m.strength).toBe("as prescribed");
    expect(nextMissing([m])).toBeNull();
  });
  it("keeps what the user said and leaves requests without a time alone", () => {
    const m = fillReminderDefaults(extracted({ strength: "500 mg", timesOfDay: ["21:00"], foodRelation: "AFTER_FOOD", durationDays: 5, ongoing: false }));
    expect([m.strength, m.foodRelation, m.durationDays, m.ongoing]).toEqual(["500 mg", "AFTER_FOOD", 5, false]);
    const noTime = extracted({ strength: null, timesOfDay: null, frequency: null });
    expect(fillReminderDefaults(noTime)).toBe(noTime);
  });
});
