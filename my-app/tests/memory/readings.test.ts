import { describe, expect, it } from "vitest";
import { formatReading, looksLikeMeasurement, parseReadings, parseReadingsInContext } from "@/lib/memory/readings";
import { evaluateReading } from "@/lib/safety/vitals";

const one = (text: string) => {
  const r = parseReadings(text);
  return r.map((x) => [x.kind, x.value, x.value2, x.context, x.daysAgo]);
};

describe("parseReadings", () => {
  it.each([
    ["her fasting sugar was 182 this morning", [["BLOOD_SUGAR", 182, null, "FASTING", 0]]],
    ["glucose level is around 210 mg/dl", [["BLOOD_SUGAR", 210, null, null, 0]]],
    ["sugar 7.8 mmol", [["BLOOD_SUGAR", 140, null, null, 0]]],
    ["sugar after lunch 165", [["BLOOD_SUGAR", 165, null, "AFTER_MEAL", 0]]],
    ["शुगर 180 आई", [["BLOOD_SUGAR", 180, null, null, 0]]],
    ["pressure 140 over 90 mmHg", [["BLOOD_PRESSURE", 140, 90, null, 0]]],
    ["bp 120/80 yesterday", [["BLOOD_PRESSURE", 120, 80, null, 1]]],
    ["pulse 88", [["PULSE", 88, null, null, 0]]],
    ["SpO2 94%", [["SPO2", 94, null, null, 0]]],
    ["weight 62 kg", [["WEIGHT", 62, null, null, 0]]],
    ["she weighs 150 lbs", [["WEIGHT", 68, null, null, 0]]],
    ["temp 101 F", [["TEMPERATURE", 101, null, null, 0]]],
    ["fever 38.5", [["TEMPERATURE", 101.3, null, null, 0]]],
  ])("%s", (text, expected) => {
    expect(one(text)).toEqual(expected);
  });

  it("reads several kinds from one message without mixing them up", () => {
    expect(one("BP 150/95, sugar 140 after lunch, pulse 76")).toEqual([
      ["BLOOD_PRESSURE", 150, 95, null, 0],
      ["BLOOD_SUGAR", 140, null, "AFTER_MEAL", 0],
      ["PULSE", 76, null, null, 0],
    ]);
  });

  it.each([
    "Can I eat 100 g of sugar?",
    "Can she have sugar 100g?",
    "is sugar 250 grams too much?",
    "sugar 250 g",
    "2 spoons of sugar in tea",
    "take metformin 2 times a day",
    "sugar 3 spoons",
    "bp 90/120", // diastolic higher than systolic
    "spo2 140",
    "Hello! How are you?",
  ])("ignores %j", (text) => {
    expect(parseReadings(text)).toEqual([]);
  });
});

describe("systolic-only blood pressure", () => {
  it("reads a single BP number as the top number", () => {
    expect(one("bp 150")).toEqual([["BLOOD_PRESSURE", 150, null, null, 0]]);
    expect(one("her pressure was 165 today")).toEqual([["BLOOD_PRESSURE", 165, null, null, 0]]);
  });
  it("still prefers the full pair", () => {
    expect(one("bp 150/95")).toEqual([["BLOOD_PRESSURE", 150, 95, null, 0]]);
  });
  it("formats and range-checks on the top number only", () => {
    const [r] = parseReadings("bp 150");
    expect(formatReading(r)).toBe("Blood pressure 150 (top number) mmHg");
    expect(evaluateReading(r, "en", false).map((f) => f.ruleId)).toEqual(["vitals-bp-high"]);
    const [ok] = parseReadings("bp 120");
    expect(evaluateReading(ok, "en", false)).toEqual([]); // no false "low" from a missing lower number
    const [crisis] = parseReadings("bp 185");
    expect(evaluateReading(crisis, "en", false)[0].severity).toBe("ASK_DOCTOR");
  });
});

describe("parseReadingsInContext (short replies)", () => {
  const ctx = (text: string, context: string[]) =>
    parseReadingsInContext(text, context).map((x) => [x.kind, x.value, x.value2, x.context]);

  it("reads a bare number against the assistant's question", () => {
    expect(ctx("150", ["What is your current blood pressure reading?", "So I have currently a blood pressure"])).toEqual([
      ["BLOOD_PRESSURE", 150, null, null],
    ]);
    expect(ctx("150/95", ["What was her BP?"])).toEqual([["BLOOD_PRESSURE", 150, 95, null]]);
    expect(ctx("around 220 fasting", ["What was the sugar reading?"])).toEqual([["BLOOD_SUGAR", 220, null, "FASTING"]]);
    expect(ctx("94%", ["What does the oxygen meter show?"])).toEqual([["SPO2", 94, null, null]]);
    expect(ctx("101", ["Does she have a fever? What is the temperature?"])).toEqual([["TEMPERATURE", 101, null, null]]);
  });

  it("falls back to the user's previous message", () => {
    expect(ctx("182", ["Could you tell me the number?", "her sugar is high today"])).toEqual([
      ["BLOOD_SUGAR", 182, null, null],
    ]);
  });

  it("uses the last-mentioned kind in a message", () => {
    expect(ctx("140", ["Her sugar sounds fine. What is her blood pressure?"])).toEqual([["BLOOD_PRESSURE", 140, null, null]]);
  });

  it("does not guess for long sentences or unrelated context", () => {
    expect(ctx("150", ["How are you feeling today?"])).toEqual([]);
    expect(ctx("she walked 30 minutes and then had lunch at 2", ["What is her blood pressure?"])).toEqual([]);
    expect(ctx("hello", ["What is her blood pressure?"])).toEqual([]);
  });

  it("a direct reading in the message wins over context", () => {
    expect(ctx("sugar 140", ["What is her blood pressure?"])).toEqual([["BLOOD_SUGAR", 140, null, null]]);
  });
});

describe("looksLikeMeasurement", () => {
  it("saves reports, including ones that end in a question", () => {
    expect(looksLikeMeasurement("fasting sugar 140")).toBe(true);
    expect(looksLikeMeasurement("Her sugar is 250 now, what to do?")).toBe(true);
    expect(looksLikeMeasurement("BP was 150/90 this morning. Is that bad?")).toBe(true);
  });
  it("skips hypothetical questions", () => {
    expect(looksLikeMeasurement("Is 180 sugar high?")).toBe(false);
    expect(looksLikeMeasurement("What should BP 140/90 mean?")).toBe(false);
  });
});

describe("formatReading", () => {
  it("formats in English and Hindi", () => {
    const [r] = parseReadings("fasting sugar 140");
    expect(formatReading(r)).toBe("Blood sugar 140 mg/dL (fasting)");
    expect(formatReading(r, "hi")).toBe("शुगर 140 mg/dL (खाली पेट)");
    const [bp] = parseReadings("bp 150/95");
    expect(formatReading(bp)).toBe("Blood pressure 150/95 mmHg");
  });
});

describe("vital-sign ranges", () => {
  const sev = (text: string, diabetes = true) =>
    parseReadings(text).flatMap((r) => evaluateReading(r, "en", diabetes)).map((f) => f.severity);

  it.each([
    ["sugar 45", ["ASK_DOCTOR"]],
    ["sugar 65", ["ASK_DOCTOR"]],
    ["fasting sugar 110", ["INFO"]],
    ["fasting sugar 150", ["WARN"]],
    ["sugar after lunch 170", ["INFO"]],
    ["sugar after lunch 210", ["WARN"]],
    ["sugar 300", ["ASK_DOCTOR"]],
    ["sugar 450", ["ASK_DOCTOR"]],
    ["bp 118/76", []],
    ["bp 145/88", ["WARN"]],
    ["bp 185/100", ["ASK_DOCTOR"]],
    ["bp 85/55", ["WARN"]],
    ["spo2 95", []],
    ["spo2 90", ["ASK_DOCTOR"]],
    ["pulse 130", ["WARN"]],
    ["temp 99", []],
    ["temp 101", ["WARN"]],
    ["temp 103.5", ["ASK_DOCTOR"]],
    ["weight 60 kg", []],
  ])("%s -> %j", (text, expected) => {
    expect(sev(text)).toEqual(expected);
  });

  it("doesn't add an 'in range' note for people without diabetes", () => {
    expect(sev("fasting sugar 95", false)).toEqual([]);
  });

  it("urgent BP advice mentions emergency signs", () => {
    const [r] = parseReadings("bp 190/125");
    expect(evaluateReading(r, "en", false)[0].message).toMatch(/emergency/);
    expect(evaluateReading(r, "hi", false)[0].message).toMatch(/इमरजेंसी/);
  });
});
