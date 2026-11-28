import { describe, expect, it } from "vitest";
import {
  checkNewMedications,
  estimateSugar,
  evaluateQuestion,
  hasAnyTerm,
  ingredientsOfMed,
  maxSeverity,
  mentionedDrugs,
  mergeFlags,
  unknownDrugCandidates,
  type SafetyProfile,
} from "@/lib/safety/rules";
import { ALCOHOL_TERMS } from "@/lib/safety/lexicon";

const MOM: SafetyProfile = {
  name: "Mom",
  conditions: ["diabetes", "hypertension"],
  allergies: ["penicillin"],
  language: "en",
  medications: [
    { name: "Metformin", genericName: "metformin hydrochloride" },
    { name: "Amlodipine", genericName: "amlodipine besylate" },
  ],
};
const HEALTHY: SafetyProfile = { name: "Dad", conditions: [], allergies: [], language: "en", medications: [] };

const ids = (flags: { ruleId: string }[]) => flags.map((f) => f.ruleId);
const sev = (text: string, p: SafetyProfile = MOM) => maxSeverity(evaluateQuestion(text, p));

describe("sugar estimate", () => {
  it.each([
    ["Can I eat 100 g of sugar?", 100],
    ["1 teaspoon sugar in tea", 4],
    ["two rasgullas", 40],
    ["a slice of cake", 25],
    ["330 ml cola", 33],
    ["2 glasses of juice", 50],
    ["half a plate of halwa", 15],
  ])("%s -> %i g", (text, grams) => {
    expect(estimateSugar(text)).toEqual({ grams, mentioned: true });
  });

  it("is null when an amount can't be worked out", () => {
    expect(estimateSugar("Can I eat sweets?")).toEqual({ grams: null, mentioned: true });
  });

  it.each([
    "Her fasting sugar was 182 this morning",
    "sugar level 140 after lunch",
    "I checked her sugar, it is 160",
    "blood glucose 210",
    "शुगर 180 आई",
    "What should her sugar be?",
  ])("blood-sugar talk is not eating sugar: %s", (text) => {
    expect(estimateSugar(text).mentioned).toBe(false);
  });

  it("still catches eating sugar next to blood-sugar talk", () => {
    expect(estimateSugar("Her sugar was 140, can she eat 2 laddoos?")).toEqual({ grams: 40, mentioned: true });
    expect(estimateSugar("Can I eat sugar 100 g?").mentioned).toBe(true);
  });

  it("ignores sugar-free and diet items", () => {
    expect(estimateSugar("Can I have sugar-free biscuits and diet coke?").mentioned).toBe(false);
    expect(estimateSugar("tea without sugar").mentioned).toBe(false);
  });
});

describe("diabetes + sugar (severity scales with amount)", () => {
  it("ASK_DOCTOR for a lot of sugar, with the amount in the message", () => {
    const [f] = evaluateQuestion("Can I eat 100 g of sugar?", MOM);
    expect(f).toMatchObject({ ruleId: "diabetes-sugar", severity: "ASK_DOCTOR" });
    expect(f.message).toContain("100 g");
    expect(f.message).toContain("25 teaspoons");
  });

  it("WARN for a moderate amount", () => {
    expect(sev("Can she have one gulab jamun?")).toBe("WARN");
  });

  it("INFO for a teaspoon in tea", () => {
    expect(sev("1 teaspoon sugar in my tea?")).toBe("INFO");
  });

  it("ASK_DOCTOR when sweets are asked about without an amount", () => {
    expect(sev("Can I eat sweets?")).toBe("ASK_DOCTOR");
    expect(sev("क्या मैं मिठाई खा सकती हूँ?")).toBe("ASK_DOCTOR");
  });

  it("does not fire without diabetes", () => {
    expect(evaluateQuestion("Can I eat 100 g of sugar?", HEALTHY)).toEqual([]);
  });

  it("recognises diabetes written as a synonym", () => {
    expect(sev("2 laddoos?", { ...HEALTHY, conditions: ["Type 2 Diabetes"] })).toBe("ASK_DOCTOR");
  });

  it("answers in Hindi for Hindi profiles", () => {
    const [f] = evaluateQuestion("100 g sugar", { ...MOM, language: "hi" });
    expect(f.message).toContain("ग्राम");
  });
});

describe("hypertension + salt", () => {
  it("WARN for pickles, papad, chips", () => {
    for (const q of ["Can I eat pickle?", "papad with lunch?", "a packet of chips", "क्या अचार खा सकती हूँ?"]) {
      expect(evaluateQuestion(q, MOM)).toEqual([expect.objectContaining({ ruleId: "hypertension-salt", severity: "WARN" })]);
    }
  });

  it("mentions the daily limit for a measured amount of salt", () => {
    const [f] = evaluateQuestion("Is 6 g of salt ok?", MOM);
    expect(f.message).toContain("5 g");
  });

  it("does not fire without hypertension", () => {
    expect(evaluateQuestion("Can I eat pickle?", HEALTHY)).toEqual([]);
  });
});

describe("alcohol", () => {
  it("metformin + alcohol -> ASK_DOCTOR", () => {
    const flags = evaluateQuestion("Can I have 2 glasses of wine?", MOM);
    expect(flags[0]).toMatchObject({ ruleId: "metformin-alcohol", severity: "ASK_DOCTOR" });
  });

  it("recognises brand names of metformin", () => {
    const p = { ...HEALTHY, medications: [{ name: "Glycomet", genericName: null }] };
    expect(ids(evaluateQuestion("a beer tonight?", p))).toContain("metformin-alcohol");
  });

  it("diabetes without metformin -> WARN", () => {
    expect(evaluateQuestion("one peg of whisky?", { ...HEALTHY, conditions: ["diabetes"] })).toEqual([
      expect.objectContaining({ ruleId: "diabetes-alcohol", severity: "WARN" }),
    ]);
  });

  it("paracetamol + alcohol -> WARN", () => {
    expect(ids(evaluateQuestion("Can I drink beer after taking Crocin?", HEALTHY))).toContain("paracetamol-alcohol");
  });

  it("matches whole words only (ginger is not gin)", () => {
    expect(evaluateQuestion("Can I have ginger tea?", MOM)).toEqual([]);
    expect(hasAnyTerm("ginger tea", ALCOHOL_TERMS)).toBe(false);
    expect(hasAnyTerm("gin and tonic", ALCOHOL_TERMS)).toBe(true);
  });
});

describe("duplicate active ingredient", () => {
  const onCrocin: SafetyProfile = { ...HEALTHY, medications: [{ name: "Crocin", genericName: null }] };

  it("flags paracetamol twice (generic vs brand)", () => {
    const [f] = evaluateQuestion("Can I take paracetamol with this?", onCrocin);
    expect(f).toMatchObject({ ruleId: "duplicate-ingredient", severity: "ASK_DOCTOR" });
    expect(f.message).toContain("Crocin");
  });

  it("flags two brands of the same medicine in one question", () => {
    expect(evaluateQuestion("Can I take Dolo and Calpol together?", HEALTHY)).toEqual([
      expect.objectContaining({ ruleId: "duplicate-ingredient", severity: "ASK_DOCTOR" }),
    ]);
  });

  it("flags combination products (Combiflam contains paracetamol)", () => {
    expect(ids(evaluateQuestion("Is Combiflam ok?", onCrocin))).toContain("duplicate-ingredient");
  });

  it("does not flag a question about their own medicine", () => {
    expect(evaluateQuestion("Should metformin be taken after food?", MOM)).toEqual([]);
  });
});

describe("allergies", () => {
  it("flags a drug in the allergy's class", () => {
    const [f] = evaluateQuestion("Can she take amoxicillin?", MOM);
    expect(f).toMatchObject({ ruleId: "allergy", severity: "ASK_DOCTOR" });
    expect(f.message).toContain("penicillin");
  });

  it("flags brand names via their ingredients", () => {
    expect(ids(evaluateQuestion("The doctor gave Augmentin", MOM))).toContain("allergy");
  });

  it("flags food allergies by name", () => {
    expect(ids(evaluateQuestion("Can I eat peanuts?", { ...HEALTHY, allergies: ["peanut"] }))).toContain("allergy");
  });
});

describe("grapefruit", () => {
  it("WARN with amlodipine (and juice also counts as sugar for diabetes)", () => {
    const flags = evaluateQuestion("Is grapefruit juice ok?", MOM);
    expect(flags).toContainEqual(expect.objectContaining({ ruleId: "grapefruit", severity: "WARN" }));
    expect(ids(flags)).toContain("diabetes-sugar");
  });

  it("WARN with a statin, eating the fruit", () => {
    const p = { ...HEALTHY, medications: [{ name: "Atorva", genericName: null }] };
    expect(evaluateQuestion("Can I eat a grapefruit?", p)).toEqual([
      expect.objectContaining({ ruleId: "grapefruit", severity: "WARN" }),
    ]);
  });

  it("nothing without an affected drug", () => {
    expect(evaluateQuestion("Is grapefruit juice ok?", HEALTHY)).toEqual([]);
  });
});

describe("painkillers (NSAIDs)", () => {
  it("WARN with high blood pressure", () => {
    expect(ids(evaluateQuestion("Can I take ibuprofen for knee pain?", MOM))).toContain("nsaid-hypertension");
  });

  it("ASK_DOCTOR with kidney disease", () => {
    expect(sev("brufen?", { ...HEALTHY, conditions: ["CKD"] })).toBe("ASK_DOCTOR");
  });

  it("ASK_DOCTOR with a blood thinner", () => {
    const p = { ...HEALTHY, medications: [{ name: "Warfarin", genericName: null }] };
    expect(ids(evaluateQuestion("Can I take diclofenac?", p))).toContain("nsaid-bleeding");
  });
});

describe("combined questions", () => {
  it("collects every flag, most severe first", () => {
    const flags = evaluateQuestion("Can I have 2 laddoos, some pickle and a beer?", MOM);
    expect(ids(flags)).toEqual(expect.arrayContaining(["diabetes-sugar", "hypertension-salt", "metformin-alcohol"]));
    expect(flags[0].severity).toBe("ASK_DOCTOR");
    expect(flags.at(-1)?.severity).toBe("WARN");
  });

  it("returns nothing for harmless questions", () => {
    expect(evaluateQuestion("Hello! How are you?", MOM)).toEqual([]);
    expect(evaluateQuestion("Can I go for a walk after dinner?", MOM)).toEqual([]);
  });
});

describe("helpers", () => {
  it("reads drug mentions, longest name first", () => {
    expect(mentionedDrugs("Telma-AM and Dolo").map((m) => m.term)).toEqual(["telma-am", "dolo"]);
  });

  it("maps saved medicines to ingredients", () => {
    expect(ingredientsOfMed({ name: "Glycomet SR", genericName: null })).toEqual(["metformin"]);
    expect(ingredientsOfMed({ name: "Unknownix", genericName: "Foo Bar" })).toEqual(["foo bar"]);
  });

  it("suggests unknown drug words for OpenFDA", () => {
    expect(unknownDrugCandidates("Can I take Zyrtec with my tablets?")).toEqual(["zyrtec"]);
    expect(unknownDrugCandidates("Can I take paracetamol?")).toEqual([]);
  });

  it("mergeFlags keeps the most severe copy", () => {
    const a = { ruleId: "x", severity: "WARN" as const, message: "m" };
    const b = { ruleId: "x", severity: "ASK_DOCTOR" as const, message: "m" };
    expect(mergeFlags([a], [b])).toEqual([b]);
  });
});

describe("checkNewMedications (intake)", () => {
  it("flags a new brand that duplicates a saved medicine", () => {
    const flags = checkNewMedications([{ name: "Glycomet", genericName: null }], MOM);
    expect(flags[0]).toMatchObject({ ruleId: "duplicate-ingredient", severity: "ASK_DOCTOR" });
    expect(flags[0].message).toContain("Metformin");
  });

  it("flags duplicates within the new prescription", () => {
    const flags = checkNewMedications(
      [
        { name: "Crocin", genericName: null },
        { name: "Dolo 650", genericName: null },
      ],
      HEALTHY,
    );
    expect(ids(flags)).toEqual(["duplicate-ingredient"]);
  });

  it("flags allergies and NSAID cautions", () => {
    const flags = checkNewMedications(
      [
        { name: "Augmentin", genericName: null },
        { name: "Brufen", genericName: null },
      ],
      MOM,
    );
    expect(ids(flags)).toEqual(expect.arrayContaining(["allergy", "nsaid-hypertension"]));
  });

  it("does not flag re-adding the same medicine name", () => {
    expect(checkNewMedications([{ name: "Metformin", genericName: null }], MOM)).toEqual([]);
  });
});
