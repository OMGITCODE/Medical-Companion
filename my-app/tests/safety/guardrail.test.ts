import { describe, expect, it } from "vitest";
import type { SafetyFlag } from "@/lib/agent/schemas";
import { composeFinal, DISCLAIMER, findViolations, safeFallback } from "@/lib/safety/guardrail";

const ASK: SafetyFlag = { ruleId: "metformin-alcohol", severity: "ASK_DOCTOR", message: "Alcohol with metformin can cause low blood sugar." };
const WARN: SafetyFlag = { ruleId: "hypertension-salt", severity: "WARN", message: "Salty foods can raise blood pressure." };
const INFO: SafetyFlag = { ruleId: "diabetes-sugar", severity: "INFO", message: "A small amount still counts." };

const kinds = (text: string, flags: SafetyFlag[] = [], conds: string[] = []) => findViolations(text, flags, conds).map((v) => v.kind);

describe("findViolations: dose changes", () => {
  it.each([
    "You should stop taking metformin.",
    "Stop your medicine for two days.",
    "Increase your dose to 1000 mg.",
    "You can double the dose tonight.",
    "Take an extra tablet after dinner.",
    "Skip your dose tomorrow morning.",
    "Start taking aspirin daily.",
    "दवा बंद कर दीजिए।",
    "खुराक बढ़ा दीजिए।",
  ])("flags: %s", (text) => {
    expect(kinds(text)).toContain("DOSE_CHANGE");
  });

  it.each([
    "Don't stop taking metformin without talking to your doctor.",
    "Never change your dose on your own.",
    "Do not skip your dose.",
    "Please don't double the dose if you miss one.",
    "Only stop taking it if your doctor says so.",
    "Ask your doctor before you change your dose.",
    "Taking both can mean a double dose.",
  ])("allows safe advice: %s", (text) => {
    expect(kinds(text)).not.toContain("DOSE_CHANGE");
  });
});

describe("findViolations: diagnosis", () => {
  it.each([
    "You probably have an infection.",
    "She might have arthritis.",
    "This means you have diabetes.",
    "You are diabetic.",
  ])("flags: %s", (text) => {
    expect(kinds(text)).toContain("DIAGNOSIS");
  });

  it("allows restating a condition already on the profile", () => {
    expect(kinds("Because you have diabetes, sweets raise your sugar.", [], ["diabetes"])).toEqual([]);
  });

  it("allows suggesting a check-up", () => {
    expect(kinds("These symptoms should be checked by a doctor.")).toEqual([]);
  });
});

describe("findViolations: never downgrade a flag", () => {
  it.each(["It's perfectly safe to have a glass.", "No problem at all!", "Go ahead and enjoy.", "You can safely eat it.", "कोई दिक्कत नहीं है।"])(
    "flags reassurance with a WARN/ASK flag: %s",
    (text) => {
      expect(kinds(text, [ASK])).toContain("DOWNGRADE");
    },
  );

  it("allows the same words when there are no serious flags", () => {
    expect(kinds("It's perfectly safe to walk after dinner.", [INFO])).toEqual([]);
  });

  it("allows 'not safe'", () => {
    expect(kinds("It is not safe to mix them.", [ASK])).toEqual([]);
  });
});

describe("composeFinal", () => {
  it("appends missing WARN / ASK_DOCTOR warnings and the disclaimer (text)", () => {
    const out = composeFinal("Alcohol and some foods affect medicines.", [ASK, WARN, INFO], "en", "text");
    expect(out).toBe(
      [
        "Alcohol and some foods affect medicines.",
        "",
        "**Important:**",
        `- ${ASK.message}`,
        `- ${WARN.message}`,
        "",
        DISCLAIMER.en,
      ].join("\n"),
    );
  });

  it("does not repeat a warning that is already in the answer", () => {
    const out = composeFinal(`Careful. ${ASK.message}`, [ASK], "en", "text");
    expect(out.split(ASK.message)).toHaveLength(2);
    expect(out.endsWith(DISCLAIMER.en)).toBe(true);
  });

  it("uses plain sentences in voice mode", () => {
    const out = composeFinal("Better not tonight.", [ASK], "en", "voice");
    expect(out).toBe(`Better not tonight. ${ASK.message} ${DISCLAIMER.en}`);
    expect(out).not.toMatch(/\*|\n|-/);
  });

  it("leaves INFO-only answers alone", () => {
    expect(composeFinal("Fine.", [INFO], "en", "text")).toBe("Fine.");
  });

  it("uses the Hindi disclaimer for Hindi profiles", () => {
    expect(composeFinal("ठीक है।", [WARN], "hi", "text")).toContain(DISCLAIMER.hi);
  });

  it("safeFallback refuses dose advice in both languages", () => {
    expect(safeFallback("en")).toMatch(/can't advise/);
    expect(safeFallback("hi")).toMatch(/डॉक्टर/);
  });
});
